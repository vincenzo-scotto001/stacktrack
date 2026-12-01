// Pure helpers for the feed. No React, no Supabase — unit tested.

import { parseDay, todayString } from './format';
import { outcomeOf } from './stats';

const DAY = 86400000;
const weekdayFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short' });
const monthDayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

/** Whole days from `today` to `date` (negative = in the past). */
function daysFrom(date, today) {
  const a = parseDay(date);
  const b = parseDay(today);
  if (!a || !b) return null;
  return Math.round((a - b) / DAY);
}

// Multi-day events (Day 2, Day 3) keep a player in Playing now for a few
// days. Anything older without a result was most likely just never closed.
export const PLAYING_DAYS_BACK = 3;
// Registrations further out than this aren't worth a spot yet.
export const UP_NEXT_DAYS = 14;

/** "Today", "Since yesterday", "Since Fri" · "Tomorrow", "Fri", "Dec 12" */
export function playingWhen(date, today = todayString()) {
  const diff = daysFrom(date, today);
  if (diff == null) return '';
  const d = parseDay(date);
  if (diff === 0) return 'Today';
  if (diff === -1) return 'Since yesterday';
  if (diff < 0) return `Since ${weekdayFmt.format(d)}`;
  if (diff === 1) return 'Tomorrow';
  if (diff < 7) return weekdayFmt.format(d);
  return monthDayFmt.format(d);
}

/**
 * Registrations still waiting for a result, split into who's playing now and
 * who's up next. Playing now: latest start first. Up next: soonest first.
 * @returns {{ now: object[], next: object[], moreNext: number }}
 */
export function splitPlaying(items, today = todayString(), { nextLimit = 5 } = {}) {
  const now = [];
  const next = [];
  (items || []).forEach((item) => {
    const t = item.tournament;
    if (!t || outcomeOf(t, today) !== 'playing') return;
    const diff = daysFrom(t.date, today);
    if (diff == null) return;
    if (diff <= 0 && diff >= -PLAYING_DAYS_BACK) now.push(item);
    else if (diff > 0 && diff <= UP_NEXT_DAYS) next.push(item);
  });
  const newer = (a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  now.sort((a, b) => String(b.tournament.date).localeCompare(String(a.tournament.date)) || newer(a, b));
  next.sort((a, b) => String(a.tournament.date).localeCompare(String(b.tournament.date)) || newer(a, b));
  return { now, next: next.slice(0, nextLimit), moreNext: Math.max(0, next.length - nextLimit) };
}

/**
 * Where a tournament is, as friends should see it: the festival's name for
 * official series events ("Seminole Hard Rock Showdown"), otherwise the venue.
 */
export function placeLabel(t) {
  if (!t) return '';
  return t.series_name || t.location || '';
}
