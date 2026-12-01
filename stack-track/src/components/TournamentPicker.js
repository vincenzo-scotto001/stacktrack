import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { BadgeCheck, ChevronDown, History, Plus, Users } from 'lucide-react';
import { searchCatalog } from '../api/catalog';
import { getMyHistory } from '../api/tournaments';
import { historySuggestions, mergeSuggestions, nameKey, groupSuggestions, optionParts } from '../lib/catalog';
import { pluralize, todayString } from '../lib/format';
import useMediaQuery from '../hooks/useMediaQuery';

const NARROW = '(max-width: 639px)';

function Tag({ s }) {
  if (s.source === 'history') {
    return <span className="tag"><History size={12} aria-hidden="true" /> {s.count > 1 ? `Played ${s.count}×` : 'Played'}</span>;
  }
  if (s.mine) {
    const others = (s.player_count || 1) - 1;
    return <span className="tag"><History size={12} aria-hidden="true" /> {others > 0 ? `You + ${others}` : 'Played'}</span>;
  }
  return <span className="tag"><Users size={12} aria-hidden="true" /> {pluralize(s.player_count || 0, 'player')}</span>;
}

/**
 * Tournament name field that suggests tournaments as you type: your own
 * history instantly, plus the shared catalog (official schedules and
 * tournaments other players log), grouped by series.
 *
 * Desktop: a dropdown that opens when you type (or press ↓), never just
 * because the field got focus. Phones: tapping the field opens a full-height
 * search; focus alone (a dialog opening, say) never does. startOpen opens it
 * on phones as soon as the field appears (Change on a picked tournament).
 * Enter takes the highlighted row, which is the top match while typing.
 *
 * onPick(entry) when a suggestion is chosen; onCreate(name) when the player
 * keeps what they typed as a new tournament. badgeFor(entry) can return a
 * short label ("In your journey") to flag a row.
 */
export default function TournamentPicker({
  id, value, onChange, onPick, onCreate, badgeFor, date, placeholder, autoFocus, required, describedBy, invalid, startOpen,
}) {
  const listId = useId();
  const narrow = useMediaQuery(NARROW);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [history, setHistory] = useState([]);
  const [remote, setRemote] = useState({ term: '', items: [] });
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState({});
  const inputRef = useRef(null);
  const blurTimer = useRef(null);
  // Last pointer position over the list. Browsers send hover events when the
  // list appears under a resting mouse; only real movement should move the
  // highlight, or keyboard users could pick the wrong row.
  const pointer = useRef(null);
  const term = value || '';
  const q = term.trim();
  const today = todayString();
  const sheet = open && narrow;

  useEffect(() => () => clearTimeout(blurTimer.current), []);

  useEffect(() => {
    if (startOpen && narrow) setOpen(true);
    // Only when the field first appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The full-height search owns the screen: stop the page behind it scrolling.
  useEffect(() => {
    if (!sheet) return undefined;
    document.body.classList.add('picker-sheet-open');
    return () => document.body.classList.remove('picker-sheet-open');
  }, [sheet]);

  useEffect(() => {
    if (!open || q.length < 2) {
      setLoading(false);
      return undefined;
    }
    let alive = true;
    setLoading(true);
    const t = setTimeout(() => {
      searchCatalog(q, date).then((items) => {
        if (!alive) return;
        setRemote({ term: q, items });
        setLoading(false);
      });
    }, 180);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, date, open]);

  const items = useMemo(() => {
    const own = historySuggestions(history, q, q.length < 2 ? 6 : 5);
    if (q.length < 2) return own;
    // While a new search is in flight, keep showing earlier results that
    // still contain every typed word, so the list doesn't flicker.
    const words = nameKey(q).split(' ');
    const catalog = remote.items.filter((c) => {
      const hay = `${nameKey(c.name)} ${nameKey(c.venue)}`;
      return remote.term === q || words.every((w) => hay.includes(w));
    });
    return mergeSuggestions(catalog, own);
  }, [history, q, remote]);

  // Visual order = keyboard order: one flat list of options across groups.
  const view = useMemo(() => {
    const groups = groupSuggestions(items, {
      date: date || today,
      today,
      historyTitle: q.length < 2 ? 'Your regulars' : 'You’ve played',
    });
    const opts = [];
    const blocks = groups.map((g) => {
      const add = (s) => {
        opts.push({ kind: 'item', s, group: g });
        return opts.length - 1;
      };
      const buckets = g.buckets.map((b) => ({ label: b.label, rows: b.items.map(add) }));
      let more = null;
      if (g.later.length) {
        if (expanded[g.key]) buckets.push({ label: 'Later', rows: g.later.map(add) });
        else {
          opts.push({ kind: 'more', group: g });
          more = opts.length - 1;
        }
      }
      return { ...g, buckets, more };
    });
    let create = null;
    if (onCreate && q.length >= 2 && !items.some((s) => nameKey(s.name) === nameKey(q))) {
      opts.push({ kind: 'new' });
      create = opts.length - 1;
    }
    return { opts, blocks, create };
  }, [items, date, today, q, expanded, onCreate]);

  const activeIdx = Math.min(active, view.opts.length - 1);
  const searching = loading && !items.length;
  const noMatch = !loading && q.length >= 2 && !items.length;
  const showList = sheet || (open && (view.opts.length > 0 || searching || noMatch));

  const close = ({ blur = false } = {}) => {
    setOpen(false);
    setActive(-1);
    setExpanded({});
    if (blur && inputRef.current) inputRef.current.blur();
  };

  const choose = (opt) => {
    if (!opt) return;
    if (opt.kind === 'more') {
      // The first later event takes this row's place, so the highlight stays put.
      setExpanded((e) => ({ ...e, [opt.group.key]: true }));
      return;
    }
    if (opt.kind === 'new') {
      close();
      onCreate(q);
      return;
    }
    close();
    onPick(opt.s);
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') pointer.current = null;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, view.opts.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, -1));
    } else if (e.key === 'Enter' && showList) {
      // Never submit the form from an open list: take the highlighted row, or just close.
      e.preventDefault();
      if (activeIdx >= 0) choose(view.opts[activeIdx]);
      else close({ blur: sheet });
    } else if (e.key === 'Escape' && showList) {
      // Close the list without closing a surrounding dialog
      e.preventDefault();
      e.stopPropagation();
      close({ blur: sheet });
    } else if (e.key === 'Tab' && !sheet) {
      setOpen(false);
    }
  };

  const optionProps = (i) => ({
    id: `${listId}-${i}`,
    role: 'option',
    'aria-selected': i === activeIdx,
    onMouseDown: (e) => e.preventDefault(),
    onMouseMove: (e) => {
      const p = pointer.current;
      pointer.current = { x: e.clientX, y: e.clientY };
      if (p && (p.x !== e.clientX || p.y !== e.clientY)) setActive(i);
    },
    onClick: () => choose(view.opts[i]),
  });
  const optionClass = (i, extra = '') => `picker-option ${extra} ${i === activeIdx ? 'is-active' : ''}`;

  return (
    <div
      className={`picker ${sheet ? 'is-sheet' : ''}`}
      role={sheet ? 'dialog' : undefined}
      aria-modal={sheet || undefined}
      aria-label={sheet ? 'Find your tournament' : undefined}
    >
      <div className="picker-field">
        <input
          ref={inputRef}
          id={id}
          className="input"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={showList && activeIdx >= 0 ? `${listId}-${activeIdx}` : undefined}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          autoComplete="off"
          spellCheck="false"
          enterKeyHint="search"
          value={term}
          placeholder={placeholder}
          required={required}
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus={autoFocus}
          onChange={(e) => {
            const next = e.target.value;
            onChange(next);
            setOpen(true);
            setActive(next.trim().length >= 2 ? 0 : -1);
            setExpanded({});
            pointer.current = null;
          }}
          onFocus={() => {
            clearTimeout(blurTimer.current);
            getMyHistory().then(setHistory).catch(() => {});
          }}
          onClick={() => {
            if (narrow && !open) setOpen(true);
          }}
          onBlur={() => {
            if (!narrow) blurTimer.current = setTimeout(() => close(), 120);
          }}
          onKeyDown={onKeyDown}
        />
        {sheet && (
          <button type="button" className="btn btn-ghost picker-cancel" onClick={() => close({ blur: true })}>
            Cancel
          </button>
        )}
      </div>

      {showList && (
        <div className="picker-list">
          {noMatch && view.opts.length > 0 && <p className="picker-note">Nothing in the catalog matches yet.</p>}
          {view.opts.length > 0 && (
            <div id={listId} role="listbox" aria-label="Suggested tournaments">
              {view.blocks.map((g) => {
                const headId = `${listId}-g-${g.key}`;
                return (
                  <div key={g.key} role="group" aria-labelledby={headId} className="picker-group">
                    <div className="picker-group-head" id={headId}>
                      <span className="picker-group-title">{g.title}</span>
                      {g.official && (
                        <span className="tag tag-orange"><BadgeCheck size={12} aria-hidden="true" /> Official</span>
                      )}
                    </div>
                    {g.buckets.map((b) => (
                      <React.Fragment key={b.label || 'all'}>
                        {b.label && <div className="picker-bucket" aria-hidden="true">{b.label}</div>}
                        {b.rows.map((i) => {
                          const { s } = view.opts[i];
                          const parts = optionParts(s, today, { showVenue: g.kind !== 'series' });
                          return (
                            <div key={s.key} {...optionProps(i)} className={optionClass(i)}>
                              <span className="picker-main">
                                <span className="picker-name">{parts.title}</span>
                                {parts.meta.length > 0 && (
                                  <span className="picker-meta">
                                    {parts.meta.map((m) => <span key={m}>{m}</span>)}
                                  </span>
                                )}
                              </span>
                              {badgeFor && badgeFor(s)
                                ? <span className="tag tag-orange">{badgeFor(s)}</span>
                                : s.source !== 'official' && <Tag s={s} />}
                            </div>
                          );
                        })}
                      </React.Fragment>
                    ))}
                    {g.more != null && (
                      <div {...optionProps(g.more)} className={optionClass(g.more, 'picker-more')}>
                        <ChevronDown size={16} aria-hidden="true" />
                        Show {pluralize(g.later.length, 'later event')}
                      </div>
                    )}
                  </div>
                );
              })}
              {view.create != null && (
                <div {...optionProps(view.create)} className={optionClass(view.create, 'picker-new')}>
                  <Plus size={16} aria-hidden="true" />
                  <span>Add “{q}” as a new tournament</span>
                </div>
              )}
            </div>
          )}
          {searching && <p className="picker-note">Searching…</p>}
          {noMatch && !view.opts.length && <p className="picker-note">Nothing matches yet. Keep typing.</p>}
          {sheet && q.length < 2 && !view.opts.length && (
            <p className="picker-note">Search by venue, series or event.</p>
          )}
        </div>
      )}
    </div>
  );
}
