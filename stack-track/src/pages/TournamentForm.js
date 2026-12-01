import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertCircle, Trash2, BadgeCheck, History, Users, Pencil, Route as RouteIcon } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import Segmented from '../components/ui/Segmented';
import { PageLoader, ErrorState } from '../components/ui/States';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';
import useAsync from '../hooks/useAsync';
import { listTournaments, createTournament, updateTournament, deleteTournaments } from '../api/tournaments';
import { listJourneys } from '../api/journeys';
import { linkJourneyEvent } from '../api/journeyLinks';
import { openJourneyEvents, matchJourneyEvent, openEventsTitle } from '../lib/journeys';
import { enrich, outcomeOf } from '../lib/stats';
import TournamentPicker from '../components/TournamentPicker';
import { fillFromSuggestion, historySuggestions, relativeDay, formatTime } from '../lib/catalog';
import { money, todayString, toDayString, pluralize } from '../lib/format';
import { resultSummary } from '../lib/milestones';
import useMediaQuery from '../hooks/useMediaQuery';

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

// Where a picked tournament came from, shown on its confirmation card.
function PickSource({ s }) {
  if (s.source === 'official') {
    return <><BadgeCheck size={15} aria-hidden="true" /> Official schedule{s.series_name ? `: ${s.series_name}` : ''}</>;
  }
  if (s.source === 'history') {
    return <><History size={15} aria-hidden="true" /> You’ve played this {s.count > 1 ? `${s.count} times` : 'before'}</>;
  }
  if (s.source === 'journey') {
    return <><RouteIcon size={15} aria-hidden="true" /> In your journey: {s.journey_name}</>;
  }
  const players = s.mine ? 'you’ve played it' : pluralize(s.player_count || 0, 'player');
  return <><Users size={15} aria-hidden="true" /> In the StackTrack catalog · {players}</>;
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
  const { toast, showResult, confirm } = useUI();
  const history = useAsync(() => listTournaments(), []);
  const journeys = useAsync(() => (!editing && caps.journeyLinks ? listJourneys() : Promise.resolve([])), [editing, caps.journeyLinks]);
  const narrow = useMediaQuery('(max-width: 639px)');
  const [values, setValues] = useState(emptyValues);
  const [outcome, setOutcome] = useState(() => defaultOutcome(sessionDay()));
  const [outcomeChosen, setOutcomeChosen] = useState(false);
  const [picked, setPicked] = useState(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  // The journey event this tournament is being logged for, if any: { event, journey }.
  const [journeyEvent, setJourneyEvent] = useState(null);
  // Change on a picked tournament reopens the search (phones) once the field is back.
  const [searchAgain, setSearchAgain] = useState(false);
  const [original, setOriginal] = useState(null);
  const [share, setShare] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  // A field to focus once it has rendered ('outcome' = the outcome control).
  const [focusTarget, setFocusTarget] = useState(null);

  const outcomeRef = useRef(null);

  const list = useMemo(() => history.data || [], [history.data]);

  useEffect(() => {
    if (searchAgain) setSearchAgain(false);
  }, [searchAgain]);

  // Result fields only exist once their outcome is shown, so focus after render.
  useEffect(() => {
    if (!focusTarget) return;
    if (focusTarget === 'outcome') {
      const box = outcomeRef.current;
      (box?.querySelector('[aria-checked="true"]') || box?.querySelector('button'))?.focus();
    } else {
      const el = document.getElementById(focusTarget);
      el?.focus();
      // Back from a picked tournament: typing replaces the old name.
      if (focusTarget === 'tournament_name') el?.select();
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
  const regulars = useMemo(() => historySuggestions(list, '', 4), [list]);
  const openEvents = useMemo(() => openJourneyEvents(journeys.data || [], todayString()), [journeys.data]);
  const ended = outcome === 'busted' || outcome === 'cashed';
  const preview = enrich({ ...values, winnings: outcome === 'cashed' ? values.winnings : 0, outcome });

  const clearError = (k) => setFieldErrors((fe) => {
    if (!fe[k]) return fe;
    const next = { ...fe };
    delete next[k];
    return next;
  });

  // Editing what identifies the tournament drops the catalog link; the
  // database then matches or creates the right entry on save. The buy-in
  // isn't one of them: re-entries and add-ons change it for the same event.
  const LINK_FIELDS = ['tournament_name', 'location'];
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

  // Everything about the tournament is filled; the result is what's left.
  const afterPick = (next) => {
    setDetailsOpen(false);
    clearError('tournament_name');
    const nextOutcome = outcomeChosen ? outcome : defaultOutcome(next.date);
    if (!outcomeChosen) setOutcome(nextOutcome);
    setFocusTarget(nextOutcome === 'busted' || nextOutcome === 'cashed' ? 'place' : 'outcome');
  };

  const pickSuggestion = (sugg) => {
    const next = { ...values, ...fillFromSuggestion(sugg, values) };
    setValues(next);
    setPicked(sugg);
    // Picking an event that's in a live journey logs it for that journey.
    setJourneyEvent(matchJourneyEvent(sugg, openEvents));
    afterPick(next);
  };

  const pickJourneyEvent = (item) => {
    const e = item.event;
    const next = {
      ...values,
      tournament_name: e.tournament_name,
      date: e.date,
      location: e.location || '',
      buy_in: e.buy_in != null ? String(e.buy_in) : values.buy_in,
      action_sold: Number(e.action_sold) ? String(e.action_sold) : values.action_sold,
      catalog_event_id: null,
    };
    setValues(next);
    setPicked({ source: 'journey', key: `j:${e.id}`, name: e.tournament_name, journey_name: item.journey.name });
    setJourneyEvent(item);
    afterPick(next);
  };

  // Kept what they typed as a new tournament: the venue is usually next.
  const createNew = (name) => {
    update('tournament_name', name);
    setJourneyEvent(null);
    setFocusTarget('location');
  };

  // Back to searching, starting from the picked name.
  const changePick = () => {
    setPicked(null);
    setJourneyEvent(null);
    setSearchAgain(true);
    setDetailsOpen(false);
    setValues((v) => ({ ...v, catalog_event_id: null }));
    setFocusTarget('tournament_name');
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
      const others = history.data || [];
      if (editing) {
        const saved = await updateTournament(id, payload, original);
        // Closing out a tournament that was still being played gets the result
        // card; fixing a typo in a finished one is just saved.
        const result = outcomeOf(original) === 'playing' ? resultSummary(saved, others) : null;
        if (result) showResult({ ...result, where: saved.location });
        else toast('Changes saved.');
        navigate('/tournaments');
      } else {
        const created = await createTournament(payload, { postToFeed: share });
        let message = 'Tournament saved.';
        let linkedTo = null;
        if (journeyEvent) {
          try {
            await linkJourneyEvent(journeyEvent.event.id, created);
            linkedTo = journeyEvent.journey.name;
            message = `Saved to your tournaments and ${linkedTo}.`;
          } catch (linkErr) {
            toast(linkErr.message, { type: 'error' });
          }
        }
        const addAnother = { label: 'Add another', onClick: () => navigate('/tournaments/new') };
        const result = resultSummary(created, others);
        if (result) {
          showResult(
            { ...result, where: picked?.series_name || created.location, note: linkedTo && `Added to ${linkedTo}` },
            { actions: [addAnother] },
          );
        } else {
          toast(message, { action: addAnother });
        }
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
        <ErrorState
          error={{ notFound: true, message: 'That tournament doesn’t exist or isn’t yours.' }}
          back={{ to: '/tournaments', label: 'See your tournaments' }}
        />
      </div>
    );
  }

  const err = (k) => fieldErrors[k];
  const choosing = !editing && !picked && !values.tournament_name.trim();
  const showJourney = choosing && openEvents.length > 0;
  const showRegulars = choosing && regulars.length > 0;
  // A picked tournament fills date, venue and buy-in; keep them tucked away
  // unless something there needs fixing.
  const detailsCollapsed = !!picked && !detailsOpen && values.buy_in !== '' && !!values.date
    && !['date', 'location', 'buy_in', 'game_type'].some((k) => fieldErrors[k]);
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
            {showJourney && (
              <div className="field span-2">
                <span className="field-label" id="journey-picks-label">{openEventsTitle(openEvents)}</span>
                <div className="quick-picks" role="group" aria-labelledby="journey-picks-label">
                  {openEvents.map((item) => (
                    <button key={item.event.id} type="button" className="quick-pick quick-pick-journey" onClick={() => pickJourneyEvent(item)}>
                      <span className="quick-pick-name">{item.event.tournament_name}</span>
                      <span className="quick-pick-meta">
                        {[relativeDay(item.event.date, todayString()), item.event.location, money(item.event.buy_in)].filter(Boolean).join(' · ')}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {showRegulars && (
              <div className="field span-2">
                <span className="field-label" id="regulars-label">Your regulars</span>
                <div className="quick-picks" role="group" aria-labelledby="regulars-label">
                  {regulars.map((s) => (
                    <button key={s.key} type="button" className="quick-pick" onClick={() => pickSuggestion(s)}>
                      <span className="quick-pick-name">{s.name}</span>
                      <span className="quick-pick-meta">
                        {[s.venue, money(s.buy_in)].filter(Boolean).join(' · ')}
                        <span className="quick-pick-count">Played {s.count}×</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {picked ? (
              <div className="field span-2">
                <span className="field-label" id="picked-label">Tournament</span>
                <div className="picked-card" role="group" aria-labelledby="picked-label">
                  <div className="picked-card-main">
                    <strong className="picked-card-title">{values.tournament_name}</strong>
                    <span className="picked-card-source">
                      <PickSource s={picked} />
                      {picked.guarantee ? ` · ${money(picked.guarantee)} guaranteed` : ''}
                    </span>
                    {journeyEvent && picked.source !== 'journey' && (
                      <span className="picked-card-source">
                        <RouteIcon size={15} aria-hidden="true" /> Also updates your journey: {journeyEvent.journey.name}
                      </span>
                    )}
                    <span className="picked-card-meta">
                      {[
                        `${relativeDay(values.date, todayString())}${picked.start_time ? `, ${formatTime(picked.start_time)}` : ''}`,
                        values.location,
                        values.buy_in !== '' ? `${money(values.buy_in)} buy-in` : null,
                      ].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                  <button type="button" className="btn btn-ghost picked-card-change" onClick={changePick}>Change</button>
                </div>
                {detailsCollapsed && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm picked-card-edit"
                    onClick={() => {
                      setDetailsOpen(true);
                      setFocusTarget('date');
                    }}
                  >
                    <Pencil size={14} aria-hidden="true" /> Edit date, venue or buy-in
                  </button>
                )}
              </div>
            ) : (
              <div className="field span-2">
                <label htmlFor="tournament_name">{showRegulars || showJourney ? 'Or find it' : 'Name'}</label>
                <TournamentPicker
                  id="tournament_name"
                  value={values.tournament_name}
                  onChange={(name) => update('tournament_name', name)}
                  onPick={pickSuggestion}
                  onCreate={createNew}
                  badgeFor={openEvents.length ? (s) => (matchJourneyEvent(s, openEvents) ? 'In your journey' : null) : undefined}
                  date={values.date}
                  placeholder="Search venue, series or event"
                  required
                  autoFocus={!editing && !narrow}
                  startOpen={searchAgain}
                  invalid={!!err('tournament_name')}
                  describedBy={err('tournament_name') ? 'tournament_name-error' : undefined}
                />
                <FieldError id="tournament_name-error" message={err('tournament_name')} />
              </div>
            )}

            {!detailsCollapsed && (
              <>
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
              </>
            )}
            <div className="field">
              <label htmlFor="action_sold">Action sold <span className="field-optional">(optional)</span></label>
              <div className="input-affix has-right">
                <input id="action_sold" className="input" type="number" inputMode="decimal" min="0" max="100" step="any" value={values.action_sold} onChange={set('action_sold')} placeholder="0" {...errProps('action_sold', 'action_sold-hint')} />
                <span className="affix affix-right">%</span>
              </div>
              <span className="field-hint" id="action_sold-hint">Your stats count only the share you kept.</span>
              <FieldError id="action_sold-error" message={err('action_sold')} />
            </div>
            {caps.tournamentExtras && !detailsCollapsed && (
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

        {editing && (
          <div className="form-danger">
            <button type="button" className="btn btn-ghost btn-danger-text" onClick={remove} disabled={busy}>
              <Trash2 size={16} aria-hidden="true" /> Delete tournament
            </button>
          </div>
        )}

        <div className="form-actions form-actions-sticky">
          <button type="button" className="btn btn-ghost" onClick={() => navigate(-1)} disabled={busy}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : editing ? 'Save changes' : 'Save tournament'}
          </button>
        </div>
      </form>
    </div>
  );
}
