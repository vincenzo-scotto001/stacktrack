// What a just-saved result means, for the card shown after saving.
// Pure: no React, no Supabase — unit tested.
//
// Celebration is proportional. Most saves are routine and only need to feel
// certain; milestones appear only when something actually happened.

import { enrich } from './stats';
import { todayString } from './format';

const yearOf = (t) => String(t.date || '').slice(0, 4);

// Newest first; same day falls back to when it was logged.
function newestFirst(a, b) {
  const d = String(b.date || '').localeCompare(String(a.date || ''));
  if (d) return d;
  return String(b.created_at || '').localeCompare(String(a.created_at || ''));
}

/**
 * Milestones a result reaches against the player's other tournaments.
 * @param {object} saved   the tournament as saved
 * @param {object[]} others the player's other tournaments (the saved one is ignored)
 * @returns {{ id: string, label: string }[]} most notable first
 */
export function milestonesFor(saved, others, today = todayString()) {
  const t = enrich(saved, today);
  if (!t.cashed) return [];
  const before = (others || [])
    .filter((o) => o.id !== saved.id)
    .map((o) => enrich(o, today))
    .filter((o) => o.counted);
  const cashes = before.filter((o) => o.cashed);
  const out = [];

  if (t.place === 1) out.push({ id: 'champion', label: 'Champion' });
  else if (t.place && t.place <= 9) out.push({ id: 'final-table', label: 'Final table' });

  const max = (list) => list.reduce((m, o) => Math.max(m, o.cash), 0);
  const sameYear = cashes.filter((o) => yearOf(o) === yearOf(t));
  if (cashes.length >= 3 && t.cash > max(cashes)) {
    out.push({ id: 'biggest-ever', label: 'Your biggest cash yet' });
  } else if (sameYear.length >= 2 && t.cash > max(sameYear)) {
    out.push({ id: 'biggest-year', label: `Biggest cash of ${yearOf(t)}` });
  }

  if (!cashes.length) {
    out.push({ id: 'first-cash', label: 'Your first cash on StackTrack' });
  } else {
    // Tournaments in a row without a cash, up to this one.
    const earlier = before.filter((o) => String(o.date || '') <= String(t.date || '')).sort(newestFirst);
    let drought = 0;
    while (drought < earlier.length && !earlier[drought].cashed) drought += 1;
    if (drought >= 5) out.push({ id: 'drought', label: `First cash in ${drought} tournaments` });
  }
  return out;
}

/**
 * Everything the result card shows after saving a result.
 * Returns null while the tournament is still being played: that save gets
 * a plain confirmation instead.
 */
export function resultSummary(saved, others, today = todayString()) {
  const t = enrich(saved, today);
  if (!t.counted) return null;
  const year = yearOf(t);
  const rest = (others || []).filter((o) => o.id !== saved.id);
  const yearNet = [...rest, saved]
    .map((o) => enrich(o, today))
    .filter((o) => o.counted && yearOf(o) === year)
    .reduce((sum, o) => sum + o.net, 0);
  return {
    outcome: t.cashed ? 'cashed' : 'busted',
    name: t.tournament_name,
    cash: t.cash,
    net: t.net,
    place: t.place,
    entries: Number(t.entries) || null,
    year,
    yearLabel: year === today.slice(0, 4) ? `${year} so far` : `${year} total`,
    yearNet,
    milestones: milestonesFor(saved, rest, today),
  };
}
