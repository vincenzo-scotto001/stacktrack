import React from 'react';
import { X } from 'lucide-react';
import { money, ordinal } from '../../lib/format';

/**
 * Shown after saving a result (see lib/milestones' resultSummary).
 * A cash gets the big number; a bust is a quiet line in red. Milestones
 * only appear when something actually happened.
 */
export default function ResultCard({ result: r, actions = [], onDismiss, onAction, pauseProps }) {
  const cashed = r.outcome === 'cashed';
  const finish = r.place ? `${ordinal(r.place)}${r.entries ? ` of ${r.entries.toLocaleString('en-US')}` : ''}` : '';
  const detail = [finish, r.where].filter(Boolean).join(' · ');
  return (
    <div className={`toast saved-card is-${r.outcome}${r.milestones.length ? ' is-notable' : ''}`} {...pauseProps}>
      <div className="saved-top">
        <span className="saved-label">{cashed ? 'Cashed' : 'Busted'}</span>
        {!cashed && <strong className="saved-amount-sm num">{money(r.net, { sign: true })}</strong>}
        <button type="button" className="icon-btn toast-close" onClick={onDismiss} aria-label="Dismiss">
          <X size={16} />
        </button>
      </div>
      {cashed && <strong className="saved-amount num">{money(r.cash)}</strong>}
      <p className="saved-name">{r.name}</p>
      {detail && <p className="saved-detail">{detail}</p>}
      {r.note && <p className="saved-detail">{r.note}</p>}
      {r.milestones.length > 0 && (
        <ul className="saved-milestones">
          {r.milestones.map((m) => <li key={m.id} className="tag tag-orange">{m.label}</li>)}
        </ul>
      )}
      <div className="saved-foot">
        <span className="saved-year">
          {r.yearLabel}{' '}
          <strong className={`num ${r.yearNet >= 0 ? 'gain' : 'loss'}`}>{money(r.yearNet, { sign: true })}</strong>
        </span>
        {actions.length > 0 && (
          <span className="saved-actions">
            {actions.map((a) => (
              <button key={a.label} type="button" className="toast-action" onClick={() => onAction(a)}>
                {a.label}
              </button>
            ))}
          </span>
        )}
      </div>
    </div>
  );
}
