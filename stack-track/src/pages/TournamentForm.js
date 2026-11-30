import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertCircle, Trash2, BadgeCheck } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import Segmented from '../components/ui/Segmented';
import { PageLoader, ErrorState } from '../components/ui/States';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';
import useAsync from '../hooks/useAsync';
import { listTournaments, createTournament, updateTournament, deleteTournaments } from '../api/tournaments';
import { enrich, outcomeOf } from '../lib/stats';
import TournamentPicker from '../components/TournamentPicker';
import { fillFromSuggestion, scheduleLabel } from '../lib/catalog';
import { money, todayString, toDayString } from '../lib/format';

const GAMES = ['NLH', 'PLO', 'PLO8', 'Mixed', 'Stud', 'Other'];

const OUTCOME_OPTIONS = [
  { id: 'playing', label: 'Still playing' },
  { id: 'busted', label: 'Busted' },
  { id: 'cashed', label: 'Cashed' },
];

// Live sessions run past midnight: before 5am a new entry is for yesterday.
function sessionDay() {
  const d = new Date();
  if (d.getHours() < 5) d.setDate(d.getDate() - 1);
  return toDayString(d);
}

// A tournament today or later is most likely still being played. Past ones
// have no default, so nobody saves a bust or a cash by accident.
function defaultOutcome(date) {
  return date && date >= todayString() ? 'playing' : '';
}

function emptyValues() {
  return {
    tournament_name: '',
    date: sessionDay(),
    location: '',
    game_type: 'NLH',
    buy_in: '',
    action_sold: '',
    entries: '',
    place: '',
    winnings: '',
    notes: '',
    catalog_event_id: null,
  };
}

function fromRow(t) {
  const v = (x) => (x == null ? '' : String(x));
  return {
    tournament_name: t.tournament_name || '',
    date: t.date || todayString(),
    location: t.location || '',
    game_type: t.game_type || 'NLH',
    buy_in: v(t.buy_in),
    action_sold: t.action_sold ? v(t.action_sold) : '',
    entries: v(t.entries),
    place: v(t.place),
    winnings: Number(t.winnings) ? v(t.winnings) : '',
    notes: t.notes || '',
    catalog_event_id: t.catalog_event_id || null,
  };
}

function FieldError({ id, message }) {
  if (!message) return null;
  return (
    <p className="field-error" id={id}>
      <AlertCircle size={14} aria-hidden="true" />
      <span>{message}</span>
    </p>
  );
}

export default function TournamentForm() {
  const { id } = useParams();
  const editing = !!id;
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { caps } = useAuth();
  const { toast, confirm } = useUI();
  const history = useAsync(() => listTournaments(), []);
  const [values, setValues] = useState(emptyValues);
  const [outcome, setOutcome] = useState(() => defaultOutcome(sessionDay()));
  const [outcomeChosen, setOutcomeChosen] = useState(false);
  const [picked, setPicked] = useState(null);
  const [original, setOriginal] = useState(null);
  const [share, setShare] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  // A field to focus once it has rendered ('outcome' = the outcome control).
  const [focusTarget, setFocusTarget] = useState(null);

  const outcomeRef = useRef(null);

  const list = useMemo(() => history.data || [], [history.data]);

  // Result fields only exist once their outcome is shown, so focus after render.
  useEffect(() => {
    if (!focusTarget) return;
    if (focusTarget === 'outcome') {
      const box = outcomeRef.current;
      (box?.querySelector('[aria-checked="true"]') || box?.querySelector('button'))?.focus();
    } else {
      document.getElementById(focusTarget)?.focus();
    }
    setFocusTarget(null);
  }, [focusTarget]);

  useEffect(() => {
    if (!editing || !history.data) return;
    const row = history.data.find((t) => String(t.id) === String(id));
    if (!row) return;
    setOriginal(row);
    setValues(fromRow(row));
    // Home's "Cashed" button lands here ready for the amount.
    const asked = params.get('outcome');
    if (asked === 'cashed' || asked === 'busted') {
      setOutcome(asked);
      setFocusTarget('place');
    } else {
      setOutcome(outcomeOf(row));
    }
    setOutcomeChosen(true);
  }, [editing, id, history.data, params]);

  const venues = useMemo(() => [...new Set(list.map((t) => t.location).filter(Boolean))], [list]);
  const ended = outcome === 'busted' || outcome === 'cashed';
  const preview = enrich({ ...values, winnings: outcome === 'cashed' ? values.winnings : 0, outcome });

  const clearError = (k) => setFieldErrors((fe) => {
    if (!fe[k]) return fe;
    const next = { ...fe };
    delete next[k];
    return next;
  });

  // Editing what identifies the tournament drops the catalog link; the
  // database then matches or creates the right entry on save.
  const LINK_FIELDS = ['tournament_name', 'location', 'buy_in'];
  const update = (k, val) => {
    setValues((v) => ({ ...v, [k]: val, ...(LINK_FIELDS.includes(k) ? { catalog_event_id: null } : {}) }));
    if (LINK_FIELDS.includes(k)) setPicked(null);
    if (k === 'date' && !outcomeChosen) setOutcome(defaultOutcome(val));
    clearError(k);
  };
  const set = (k) => (e) => update(k, e.target.value);

  const chooseOutcome = (next) => {
    setOutcome(next);
    setOutcomeChosen(true);
    clearError('outcome');
    clearError('winnings');
    clearError('place');
  };

  const pickSuggestion = (sugg) => {
    const next = { ...values, ...fillFromSuggestion(sugg, values) };
    setValues(next);
    setPicked(sugg.source === 'history' ? null : sugg);
    clearError('tournament_name');
    const nextOutcome = outcomeChosen ? outcome : defaultOutcome(next.date);
    if (!outcomeChosen) setOutcome(nextOutcome);
    // Everything about the tournament is filled; the result is what's left.
    setFocusTarget(nextOutcome === 'busted' || nextOutcome === 'cashed' ? 'place' : 'outcome');
  };

  const showFieldError = (field, message) => {
    setFieldErrors({ [field]: message });
    setFocusTarget(field);
  };

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    if (!outcome) {
      showFieldError('outcome', 'Choose how it went: still playing, busted or cashed.');
      return;
    }
    // Hidden fields don't count: a bust has no winnings, an open tournament no finish.
    const payload = {
      ...values,
      outcome,
      place: ended ? values.place : '',
      winnings: outcome === 'cashed' ? values.winnings : '',
    };
    setBusy(true);
    try {
      if (editing) {
        await updateTournament(id, payload, original);
        toast('Changes saved.');
        navigate('/tournaments');
      } else {
        await createTournament(payload, { postToFeed: share });
        toast('Tournament saved.', { action: { label: 'Add another', onClick: () => navigate('/tournaments/new') } });
        navigate('/tournaments');
      }
    } catch (err) {
      setBusy(false);
      if (err.field) showFieldError(err.field, err.message);
      else setError(err.message);
    }
  };

  const remove = async () => {
    const ok = await confirm({
      title: 'Delete this tournament?',
      body: 'It will be removed from your stats and friends’ feeds. This can’t be undone.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await deleteTournaments([id]);
      toast('Tournament deleted.');
      navigate('/tournaments');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  if (history.loading && !history.data) return <PageLoader />;
  if (editing && history.data && !original) {
    return (
      <div className="page page-narrow">
        <ErrorState error="That tournament doesn’t exist or isn’t yours." />
      </div>
    );
  }

  const err = (k) => fieldErrors[k];
  const errProps = (k, hint) => ({
    'aria-invalid': err(k) ? true : undefined,
    'aria-describedby': [err(k) ? `${k}-error` : null, hint].filter(Boolean).join(' ') || undefined,
  });

  return (
    <div className="page page-narrow">
      <PageHeader
        title={editing ? 'Edit tournament' : 'Add tournament'}
        back={{ to: '/tournaments', label: 'Tournaments' }}
      />

      <form onSubmit={submit} className="panel form-panel" noValidate>
        {error && (
          <div className="form-error" role="alert">
            <AlertCircle size={16} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <section className="form-section">
          <h2 className="form-section-title">The tournament</h2>
          <div className="form-grid">
            <div className="field span-2">
              <label htmlFor="tournament_name">Name</label>
              <TournamentPicker
                id="tournament_name"
                value={values.tournament_name}
                onChange={(name) => update('tournament_name', name)}
                onPick={pickSuggestion}
                date={values.date}
                placeholder="Start typing: venue, series or event"
                required
                autoFocus={!editing}
                describedBy={[picked ? 'picked-note' : null, err('tournament_name') ? 'tournament_name-error' : null].filter(Boolean).join(' ') || undefined}
              />
              {picked && (
                <p className="picked-note" id="picked-note">
                  <BadgeCheck size={15} aria-hidden="true" />
                  <span className="picked-text">
                    <span>
                      {picked.source === 'official' ? 'From the official schedule' : 'From the StackTrack catalog'}
                      {picked.series_name ? `: ${picked.series_name}` : ''}
                    </span>
                    {scheduleLabel(picked) && <span className="faint">{scheduleLabel(picked)}</span>}
                    {picked.guarantee ? <span className="faint num">{money(picked.guarantee)} guaranteed</span> : null}
                  </span>
                </p>
              )}
              <FieldError id="tournament_name-error" message={err('tournament_name')} />
            </div>
            <div className="field">
              <label htmlFor="date">Date</label>
              <input id="date" className="input" type="date" value={values.date} onChange={set('date')} required {...errProps('date')} />
              <FieldError id="date-error" message={err('date')} />
            </div>
            <div className="field">
              <label htmlFor="location">Venue</label>
              <input id="location" className="input" list="venues" value={values.location} onChange={set('location')} placeholder="Casino or site" />
              <datalist id="venues">{venues.map((n) => <option key={n} value={n} />)}</datalist>
            </div>
            <div className="field">
              <label htmlFor="buy_in">Total buy-in</label>
              <div className="input-affix">
                <span className="affix">$</span>
                <input id="buy_in" className="input" type="number" inputMode="decimal" min="0" step="any" value={values.buy_in} onChange={set('buy_in')} required {...errProps('buy_in', 'buy_in-hint')} />
              </div>
              <span className="field-hint" id="buy_in-hint">Include re-entries and add-ons.</span>
              <FieldError id="buy_in-error" message={err('buy_in')} />
            </div>
            <div className="field">
              <label htmlFor="action_sold">Action sold <span className="field-optional">(optional)</span></label>
              <div className="input-affix has-right">
                <input id="action_sold" className="input" type="number" inputMode="decimal" min="0" max="100" step="any" value={values.action_sold} onChange={set('action_sold')} placeholder="0" {...errProps('action_sold', 'action_sold-hint')} />
                <span className="affix affix-right">%</span>
              </div>
              <span className="field-hint" id="action_sold-hint">Your stats count only the share you kept.</span>
              <FieldError id="action_sold-error" message={err('action_sold')} />
            </div>
            {caps.tournamentExtras && (
              <div className="field">
                <label htmlFor="game_type">Game</label>
                <select id="game_type" className="select" value={values.game_type} onChange={set('game_type')}>
                  {GAMES.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
            )}
          </div>
        </section>

        <section className="form-section">
          <h2 className="form-section-title" id="outcome-label">How did it go?</h2>
          <div ref={outcomeRef} className="outcome-control">
            <Segmented
              options={OUTCOME_OPTIONS}
              value={outcome}
              onChange={chooseOutcome}
              labelledBy="outcome-label"
              describedBy={err('outcome') ? 'outcome-error' : outcome === 'playing' ? 'outcome-note' : undefined}
              invalid={!!err('outcome')}
              size="block"
            />
          </div>
          <FieldError id="outcome-error" message={err('outcome')} />

          {outcome === 'playing' && (
            <p className="form-section-note outcome-note" id="outcome-note">
              It stays out of your totals until you add a result. Home will ask how it went.
            </p>
          )}

          {ended && (
            <div className="form-grid outcome-fields">
              <div className="field">
                <label htmlFor="place">
                  Finish {outcome === 'busted' && <span className="field-optional">(if you know it)</span>}
                </label>
                <input id="place" className="input" type="number" inputMode="numeric" min="1" step="1" value={values.place} onChange={set('place')} placeholder={outcome === 'busted' ? 'e.g. 212' : 'e.g. 14'} {...errProps('place')} />
                <FieldError id="place-error" message={err('place')} />
              </div>
              {caps.tournamentExtras && (
                <div className="field">
                  <label htmlFor="entries">Entries <span className="field-optional">(optional)</span></label>
                  <input id="entries" className="input" type="number" inputMode="numeric" min="1" step="1" value={values.entries} onChange={set('entries')} placeholder="Field size" {...errProps('entries')} />
                  <FieldError id="entries-error" message={err('entries')} />
                </div>
              )}
              {outcome === 'cashed' && (
                <div className={`field ${caps.tournamentExtras ? 'span-2' : ''}`}>
                  <label htmlFor="winnings">Cashed for</label>
                  <div className="input-affix">
                    <span className="affix">$</span>
                    <input id="winnings" className="input" type="number" inputMode="decimal" min="0" step="any" value={values.winnings} onChange={set('winnings')} placeholder="0" {...errProps('winnings')} />
                  </div>
                  <FieldError id="winnings-error" message={err('winnings')} />
                </div>
              )}
            </div>
          )}

          {ended && values.buy_in !== '' && (outcome === 'busted' || values.winnings !== '') && (
            <div className="net-preview">
              <span className="muted">Your net result</span>
              <span className={`num net-preview-value ${preview.net > 0 ? 'gain' : preview.net < 0 ? 'loss' : ''}`}>
                {money(preview.net, { sign: true })}
              </span>
              {preview.sold > 0 && <span className="faint">after {Math.round(preview.sold * 100)}% sold</span>}
            </div>
          )}
        </section>

        {caps.tournamentExtras && (
          <section className="form-section">
            <div className="field">
              <label htmlFor="notes">Notes <span className="field-optional">(optional)</span></label>
              <textarea id="notes" className="textarea" value={values.notes} onChange={set('notes')} placeholder="Key hands, how you felt, who you sold to…" maxLength={2000} />
            </div>
          </section>
        )}

        {!editing && (
          <section className="form-section">
            <label className="switch">
              <span>
                <strong>Share with friends</strong>
                <span className="field-hint block">Posts this to your friends’ feeds.</span>
              </span>
              <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />
            </label>
          </section>
        )}

        <div className="form-actions">
          {editing && (
            <button type="button" className="btn btn-ghost btn-danger-text mr-auto" onClick={remove} disabled={busy}>
              <Trash2 size={16} aria-hidden="true" /> Delete
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={() => navigate(-1)} disabled={busy}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : editing ? 'Save changes' : 'Save tournament'}
          </button>
        </div>
      </form>
    </div>
  );
}
