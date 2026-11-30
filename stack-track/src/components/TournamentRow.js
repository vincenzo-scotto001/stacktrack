import React from 'react';
import { Link } from 'react-router-dom';
import Money from './ui/Money';
import { enrich } from '../lib/stats';
import { formatDay, ordinal, todayString } from '../lib/format';

function finishLabel(t) {
  if (t.place) {
    return `${ordinal(t.place)}${t.entries ? ` of ${Number(t.entries).toLocaleString('en-US')}` : ''}`;
  }
  return t.cashed ? 'Cashed' : 'Busted';
}

/** Money and finish on the right of a row. Still-playing tournaments show no result. */
function ResultEnd({ t }) {
  if (t.outcome === 'playing') {
    if (t.date > todayString()) {
      return (
        <>
          <Money value={t.buyIn} className="faint" />
          <small>Upcoming</small>
        </>
      );
    }
    return <span className="tag tag-orange">No result yet</span>;
  }
  return (
    <>
      <Money value={t.net} sign />
      <small>{finishLabel(t)}</small>
    </>
  );
}

/**
 * One tournament in a list. Links to the edit form when `editable`.
 * When `showResults` is false (a friend hides results) only the schedule shows.
 */
export default function TournamentRow({ t: raw, editable = true, showResults = true, selectable, selected, onToggle }) {
  const t = enrich(raw);
  const body = (
    <>
      {selectable && (
        <input
          type="checkbox"
          className="row-check"
          checked={selected}
          onChange={() => onToggle(t.id)}
          onClick={(e) => e.stopPropagation()}
          aria-label={`Select ${t.tournament_name}`}
        />
      )}
      <div className="list-main">
        <span className="list-title">{t.tournament_name}</span>
        <span className="list-meta">
          <span>{formatDay(t.date, { short: true })}</span>
          {t.location && <span className="truncate">{t.location}</span>}
          {t.sold > 0 && showResults && <span>{Math.round(t.sold * 100)}% sold</span>}
        </span>
      </div>
      {showResults && (
        <div className="list-end">
          <ResultEnd t={t} />
        </div>
      )}
    </>
  );

  if (selectable) {
    return (
      // eslint-disable-next-line jsx-a11y/label-has-associated-control
      <label className={`list-row is-selectable ${selected ? 'is-selected' : ''}`}>{body}</label>
    );
  }
  if (editable) {
    return <Link to={`/tournaments/${t.id}/edit`} className="list-row">{body}</Link>;
  }
  return <div className="list-row">{body}</div>;
}
