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

// ---------------------------------------------------------------------------
// Journey expenses (migration 007)
//
// Blank (null) means "not filled in"; 0 means it cost nothing: a comped
// room, a flight someone else paid for. Both count as $0 in the trip net,
// but the summary shows them differently.

export const EXPENSES = [
  { key: 'expense_travel', label: 'Travel', hint: 'Flights, gas, rideshares' },
  { key: 'expense_hotel', label: 'Hotel', hint: 'Room, taxes and resort fees' },
  { key: 'expense_food', label: 'Food', hint: 'Meals and drinks' },
  { key: 'expense_other', label: 'Other', hint: 'Parking, tips, anything else' },
];

/**
 * What someone typed into an expense field. Blank stays blank (null);
 * "$1,200", "0$" and "450.5" are read as amounts.
 * @returns {{ amount: number|null, error: string|null }}
 */
export function parseExpense(input) {
  const text = String(input ?? '').replace(/[\s$,]/g, '');
  if (text === '') return { amount: null, error: null };
  if (!/^-?\d*\.?\d*$/.test(text) || text === '.' || text === '-') {
    return { amount: null, error: 'Enter an amount like 250, or leave it blank.' };
  }
  const amount = Number(text);
  if (amount < 0) return { amount: null, error: 'A cost can’t be negative. Enter 0 if it was free.' };
  return { amount: Math.round(amount * 100) / 100, error: null };
}

/**
 * A journey's expenses: each one as paid / free (0) / blank, the total
 * (blank counts as $0) and whether any were filled in at all.
 */
export function journeyExpenses(journey) {
  const items = EXPENSES.map(({ key, label }) => {
    const raw = journey ? journey[key] : null;
    const amount = raw == null || raw === '' ? null : Number(raw);
    let state = 'blank';
    if (amount === 0) state = 'free';
    else if (amount != null) state = 'paid';
    return { key, label, amount, state };
  });
  return {
    items,
    total: items.reduce((sum, i) => sum + (i.amount || 0), 0),
    entered: items.some((i) => i.amount != null),
  };
}
