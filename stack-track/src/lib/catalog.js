// Pure helpers for tournament suggestions: your own history, merging with
// catalog results, and schedule labels. Unit tested.

import { formatDay, parseDay, money } from './format';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from b to a (both YYYY-MM-DD). */
const dayDiff = (a, b) => Math.round((parseDay(a) - parseDay(b)) / DAY_MS);

export const nameKey = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
const identity = (name, venue, buyIn) => `${nameKey(name)}|${nameKey(venue)}|${Number(buyIn) || 0}`;

/** "19:00" or "19:00:00" → "7:00 PM" */
export function formatTime(value) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(value || ''));
  if (!m) return '';
  const h = Number(m[1]);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m[2]} ${suffix}`;
}

/** When an entry runs: "Jan 12, 11:00 AM", "Every Monday, 7:00 PM", "Daily, 11:00 AM" or "" */
export function scheduleLabel(s) {
  const time = formatTime(s.start_time);
  let when = '';
  if (s.event_date) when = formatDay(s.event_date, { short: true });
  else if (s.weekday != null && s.weekday !== '') when = `Every ${DAYS[s.weekday]}`;
  else if (s.source === 'official') when = 'Daily';
  if (!when) return time;
  return time ? `${when}, ${time}` : when;
}

/** "Today", "Yesterday", "Tomorrow" or "Wed, Dec 2". */
export function relativeDay(date, today) {
  const diff = dayDiff(date, today);
  if (diff === 0) return 'Today';
  if (diff === -1) return 'Yesterday';
  if (diff === 1) return 'Tomorrow';
  return `${DAYS_SHORT[parseDay(date).getDay()]}, ${formatDay(date, { short: true })}`;
}

/** Like scheduleLabel, but dates read relative to today: "Today, 6:00 PM". */
export function whenLabel(s, today) {
  if (!s.event_date) return scheduleLabel(s);
  const time = formatTime(s.start_time);
  const day = relativeDay(s.event_date, today);
  return time ? `${day}, ${time}` : day;
}

const EVENT_NO = /^(?:event\s*#?\s*|#\s*)(\d+[a-z]?)\b\s*[-–:·.]?\s*(.+)$/i;

/**
 * Lead with the words that tell events apart:
 * "Event #11 $1,700 Main Event Day 1A" → { title: "$1,700 Main Event Day 1A", eventNo: "11" }
 */
export function splitEventName(name) {
  const clean = String(name || '').trim().replace(/\s+/g, ' ');
  const m = EVENT_NO.exec(clean);
  if (!m) return { title: clean, eventNo: null };
  return { title: m[2], eventNo: m[1] };
}

/** What one suggestion row shows: a title and a few meta bits. */
export function optionParts(s, today, { showVenue = true } = {}) {
  const { title, eventNo } = splitEventName(s.name);
  const meta = [];
  if (eventNo) meta.push(`Event #${eventNo}`);
  const when = whenLabel(s, today);
  if (when) meta.push(when);
  if (showVenue && s.venue) meta.push(s.venue);
  if (s.buy_in != null && !/\$\s?\d/.test(title)) meta.push(money(s.buy_in));
  return { title, meta };
}

/**
 * Arrange ranked suggestions for reading: one group per official series
 * (badge shown once), then tournaments other players logged, then your own
 * history. Groups keep the order of their best-ranked entry. Inside a series,
 * events on the form's date come first, then earlier ones (newest first),
 * then the next week; anything further out goes in `later`.
 */
export function groupSuggestions(items, { date, today, historyTitle = 'You’ve played', laterAfterDays = 7 } = {}) {
  const groups = [];
  const byKey = new Map();
  (items || []).forEach((s) => {
    let key = 'community';
    let kind = 'community';
    let title = 'Logged by players';
    if (s.source === 'history') {
      key = 'history';
      kind = 'history';
      title = historyTitle;
    } else if (s.series_id) {
      key = `s:${s.series_id}`;
      kind = 'series';
      title = s.series_name || s.venue || 'Schedule';
    }
    let g = byKey.get(key);
    if (!g) {
      g = { key, kind, title, venue: kind === 'series' ? s.venue || '' : '', official: false, items: [] };
      byKey.set(key, g);
      groups.push(g);
    }
    if (s.source === 'official') g.official = true;
    g.items.push(s);
  });

  const d = date || today;
  const weekday = parseDay(d).getDay();
  const byDate = (a, b) => String(a.event_date).localeCompare(String(b.event_date))
    || String(a.start_time || '').localeCompare(String(b.start_time || ''));
  const rel = relativeDay(d, today);
  const sameLabel = ['Today', 'Yesterday', 'Tomorrow'].includes(rel) ? rel : `On ${rel}`;

  return groups.map((g) => {
    if (g.kind !== 'series') return { ...g, buckets: [{ label: null, items: g.items }], later: [] };
    const same = [];
    const earlier = [];
    const coming = [];
    const weekly = [];
    let later = [];
    g.items.forEach((s) => {
      if (s.event_date) {
        const diff = dayDiff(s.event_date, d);
        if (diff === 0) same.push(s);
        else if (diff < 0) earlier.push(s);
        else if (diff <= laterAfterDays) coming.push(s);
        else later.push(s);
      } else if (s.weekday == null || s.weekday === '' || Number(s.weekday) === weekday) {
        same.push(s);
      } else {
        weekly.push(s);
      }
    });
    same.sort((a, b) => String(a.start_time || '').localeCompare(String(b.start_time || '')));
    earlier.sort((a, b) => byDate(b, a));
    coming.sort(byDate);
    later.sort(byDate);
    let buckets = [
      { label: sameLabel, items: same },
      { label: 'Earlier', items: earlier },
      { label: 'Coming up', items: coming },
      { label: 'Every week', items: weekly },
    ].filter((b) => b.items.length);
    // Nothing near the date: show the later events rather than hide them all.
    if (!buckets.length) {
      buckets = [{ label: 'Later', items: later }];
      later = [];
    }
    return { ...g, buckets, later };
  });
}

/** Distinct tournaments from your own history that match the typed words. */
export function historySuggestions(history, term, limit = 5) {
  const groups = new Map();
  (history || []).forEach((t) => {
    if (!t.tournament_name) return;
    const key = identity(t.tournament_name, t.location, t.buy_in);
    const g = groups.get(key) || {
      key: `h:${key}`,
      source: 'history',
      name: t.tournament_name.trim().replace(/\s+/g, ' '),
      venue: t.location || '',
      buy_in: Number(t.buy_in) || 0,
      game_type: t.game_type || null,
      count: 0,
      last_played: t.date,
    };
    g.count += 1;
    if (t.date > g.last_played) g.last_played = t.date;
    groups.set(key, g);
  });
  const words = nameKey(term).split(' ').filter(Boolean);
  const list = [...groups.values()].filter((g) => {
    const hay = `${nameKey(g.name)} ${nameKey(g.venue)}`;
    return words.every((w) => hay.includes(w));
  });
  const starts = (g) => (words.length && nameKey(g.name).startsWith(words[0]) ? 1 : 0);
  list.sort((a, b) => starts(b) - starts(a) || b.count - a.count || String(b.last_played).localeCompare(String(a.last_played)));
  return list.slice(0, limit);
}

/** Catalog results first (already ranked), then history entries the catalog didn't cover. */
export function mergeSuggestions(catalog, history, limit = 12) {
  const seen = new Set((catalog || []).map((c) => identity(c.name, c.venue, c.buy_in)));
  const extra = (history || []).filter((h) => !seen.has(identity(h.name, h.venue, h.buy_in)));
  return [...(catalog || []), ...extra].slice(0, limit);
}

/** Form values to fill in when a suggestion is picked. */
export function fillFromSuggestion(s, current) {
  return {
    tournament_name: s.name,
    location: s.venue || '',
    buy_in: s.buy_in != null ? String(s.buy_in) : current.buy_in,
    game_type: s.game_type || current.game_type,
    date: s.event_date || current.date,
    catalog_event_id: s.source === 'history' ? null : s.id,
  };
}
