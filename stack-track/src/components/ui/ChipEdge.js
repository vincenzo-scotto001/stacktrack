import React from 'react';

/**
 * The checkered edge of a chip stack, from the StackTrack logo.
 * Used as a progress meter: one square per event.
 *   segments: array of 'cash' | 'played' | 'upcoming' | 'waiting'
 *   ('waiting' = played today or earlier, no result yet)
 */
export default function ChipEdge({ segments, label }) {
  return (
    <div className="chip-edge" role="img" aria-label={label}>
      {segments.map((s, i) => (
        // eslint-disable-next-line react/no-array-index-key
        <span key={i} className={`chip-edge-seg is-${s}`} />
      ))}
    </div>
  );
}

/** Screen-reader summary of a results strip: "8 cashes, 11 busts, 1 waiting for a result". */
export function formLabel(segments) {
  const n = (k) => segments.filter((s) => s === k).length;
  const parts = [`${n('cash')} ${n('cash') === 1 ? 'cash' : 'cashes'}`, `${n('played')} ${n('played') === 1 ? 'bust' : 'busts'}`];
  if (n('waiting')) parts.push(`${n('waiting')} waiting for a result`);
  return `Last ${segments.length} tournaments: ${parts.join(', ')}`;
}

/** Legend under a results strip. Shows "Waiting" only when the strip has one. */
export function ChipEdgeLegend({ segments }) {
  return (
    <div className="hero-edge-legend">
      <span>Last {segments.length} tournaments</span>
      <span>
        <i className="lg-cash" /> Cash <i className="lg-played" /> No cash
        {segments.includes('waiting') && <><i className="lg-waiting" /> Waiting</>}
      </span>
    </div>
  );
}
