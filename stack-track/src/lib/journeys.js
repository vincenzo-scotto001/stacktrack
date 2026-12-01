// Pure helpers for journeys and the tournaments logged from them. Unit tested.

import { nameKey } from './catalog';
import { parseDay, toDayString } from './format';

const shift = (day, n) => {
  const d = parseDay(day);
  d.setDate(d.getDate() + n);
  return toDayString(d);
};
const DAY_MS = 24 * 60 * 60 * 1000;
const dayDiff = (a, b) => Math.round((parseDay(a) - parseDay(b)) / DAY_MS);

/**
 * Journey events you're likely logging now: not played, not linked to a
 * tournament yet, dated from a few days ago to tomorrow. Today first, then
 * the most recent days, then tomorrow. Each item is { event, journey }.
 */
export function openJourneyEvents(journeys, today, { back = 3, ahead = 1, limit = 3 } = {}) {
  const from = shift(today, -back);
  const to = shift(today, ahead);
  const items = [];
  (journeys || []).forEach((journey) => {
    (journey.events || []).forEach((event) => {
      if (event.is_completed || event.tournament_id || !event.date) return;
      if (event.date < from || event.date > to) return;
      items.push({ event, journey });
    });
  });
  // today 0, yesterday 1, tomorrow 2, two days ago 3, three days ago 5
  const rank = ({ event }) => {
    const d = dayDiff(event.date, today);
    if (d === 0) return 0;
    return d < 0 ? -d * 2 - 1 : d * 2;
  };
  return items.sort((a, b) => rank(a) - rank(b)).slice(0, limit);
}

/**
 * The open journey event a picked suggestion stands for, if any. Catalog
 * events match on name and date; your own history (no date) on name and venue.
 */
export function matchJourneyEvent(s, open) {
  if (!s || !open || !open.length) return null;
  const name = nameKey(s.name);
  if (s.event_date) {
    return open.find(({ event }) => event.date === s.event_date && nameKey(event.tournament_name) === name) || null;
  }
  return open.find(({ event }) => nameKey(event.tournament_name) === name
    && (!s.venue || !event.location || nameKey(event.location) === nameKey(s.venue))) || null;
}

/** "Next in Seminole Hard Rock Showdown", or "From your journeys" when they span several. */
export function openEventsTitle(open) {
  if (!open || !open.length) return '';
  const names = [...new Set(open.map(({ journey }) => journey.name))];
  return names.length === 1 ? `Next in ${names[0]}` : 'From your journeys';
}
