import {
  enrich,
  summarize,
  cumulativeSeries,
  periodSeries,
  breakdown,
  buyInBucket,
  filterByRange,
  hasResult,
  outcomeOf,
  recentForm,
} from './stats';
import { money, ordinal, parseDay, toDayString, compactMoney, percent } from './format';
import {
  parseCsv, importTournamentsFromCsv, tournamentsToCsv, importScheduleFromCsv, parseTime, parseAmount, parseWeekday, parseOutcome,
} from './csv';
import { playingWhen, splitPlaying, placeLabel } from './feed';
import { milestonesFor, resultSummary } from './milestones';
import { CHIPS } from '../components/ui/Avatar';
import { parseExpense, journeyExpenses } from './journeys';

const T = (o) => ({ id: Math.random().toString(36).slice(2), tournament_name: 'Event', location: 'Venue', action_sold: 0, winnings: 0, place: null, ...o });

describe('enrich / net result', () => {
  test('no action sold', () => {
    const t = enrich(T({ buy_in: 100, winnings: 450 }));
    expect(t.net).toBe(350);
    expect(t.cashed).toBe(true);
  });

  test('action sold scales both cost and payout', () => {
    const t = enrich(T({ buy_in: 1000, winnings: 5000, action_sold: 40 }));
    expect(t.cost).toBe(600);
    expect(t.payout).toBe(3000);
    expect(t.net).toBe(2400);
  });

  test('bust with action sold only costs your share', () => {
    expect(enrich(T({ buy_in: 1000, action_sold: 50 })).net).toBe(-500);
  });

  test('hasResult', () => {
    expect(hasResult({ winnings: 0, place: null, outcome: 'playing' })).toBe(false);
    expect(hasResult({ winnings: 0, place: null, date: '2026-11-30' }, '2026-11-29')).toBe(false);
    expect(hasResult({ winnings: 10 })).toBe(true);
    expect(hasResult({ place: 120 })).toBe(true);
  });
});

describe('outcomes', () => {
  const today = '2026-11-29';

  test('money wins, explicit outcomes are kept', () => {
    expect(outcomeOf({ winnings: 500, outcome: 'busted' }, today)).toBe('cashed');
    expect(outcomeOf({ winnings: 0, outcome: 'playing', date: '2026-01-01' }, today)).toBe('playing');
    expect(outcomeOf({ winnings: 0, outcome: 'busted', date: '2026-12-01' }, today)).toBe('busted');
    expect(outcomeOf({ winnings: 0, outcome: 'cashed' }, today)).toBe('busted');
    expect(outcomeOf({ outcome: 'playing', place: 40 }, today)).toBe('busted');
  });

  test('rows saved before outcomes existed', () => {
    expect(outcomeOf({ date: '2026-11-28' }, today)).toBe('busted');
    expect(outcomeOf({ date: today }, today)).toBe('playing');
    expect(outcomeOf({ date: '2026-12-03' }, today)).toBe('playing');
    expect(outcomeOf({ date: '2026-12-03', place: 9 }, today)).toBe('busted');
  });

  test('journey events use is_completed', () => {
    expect(outcomeOf({ date: today, is_completed: true }, today)).toBe('busted');
    expect(outcomeOf({ date: '2026-01-01', is_completed: false }, today)).toBe('playing');
  });

  const list = [
    T({ date: '2026-11-20', buy_in: 100, winnings: 400, place: 3, outcome: 'cashed' }),
    T({ date: '2026-11-21', buy_in: 200, outcome: 'busted' }),
    T({ date: '2026-11-28', buy_in: 1100, outcome: 'playing' }),
    T({ date: '2026-11-30', buy_in: 250, outcome: 'playing' }),
  ];

  test('totals leave out tournaments still being played', () => {
    const s = summarize(list, today);
    expect(s.count).toBe(2);
    expect(s.net).toBe(100);
    expect(s.itm).toBe(50);
    expect(s.waiting).toBe(1);
    expect(s.upcoming).toBe(1);
    expect(summarize([list[2]], today)).toMatchObject({ count: 0, net: 0, waiting: 1, upcoming: 0 });
  });

  test('charts and breakdowns leave them out too', () => {
    const series = cumulativeSeries(list, today);
    expect(series).toHaveLength(3);
    expect(series[series.length - 1].cum).toBe(100);
    const rows = breakdown(list, (t) => t.location, { today });
    expect(rows[0]).toMatchObject({ count: 2, cashes: 1, itm: 50 });
  });

  test('recent form marks waiting results and skips upcoming ones', () => {
    expect(recentForm(list, 20, today)).toEqual(['cash', 'played', 'waiting']);
    expect(recentForm(list, 2, today)).toEqual(['played', 'waiting']);
  });
});

describe('summarize', () => {
  const list = [
    T({ date: '2026-01-05', buy_in: 100 }),
    T({ date: '2026-01-06', buy_in: 100, winnings: 400, place: 3 }),
    T({ date: '2026-01-07', buy_in: 100, winnings: 150, place: 12 }),
    T({ date: '2026-01-08', buy_in: 100 }),
    T({ date: '2026-01-09', buy_in: 100 }),
    T({ date: '2026-01-10', buy_in: 100, winnings: 1000, place: 1 }),
  ];
  const s = summarize(list);

  test('totals', () => {
    expect(s.count).toBe(6);
    expect(s.cost).toBe(600);
    expect(s.payout).toBe(1550);
    expect(s.net).toBe(950);
    expect(s.roi).toBeCloseTo(158.33, 1);
  });

  test('cashes, wins, top nine', () => {
    expect(s.cashes).toBe(3);
    expect(s.itm).toBe(50);
    expect(s.wins).toBe(1);
    expect(s.topNine).toBe(2);
    expect(s.biggestCash.cash).toBe(1000);
  });

  test('streaks and drawdown', () => {
    expect(s.longestCashStreak).toBe(2);
    expect(s.longestDryStreak).toBe(2);
    expect(s.currentStreak).toEqual({ type: 'cash', length: 1 });
    // cum: -100, 200, 250, 150, 50, 950 → peak 250 → trough 50 → drawdown 200
    expect(s.maxDrawdown).toBe(200);
  });

  test('empty list is safe', () => {
    const e = summarize([]);
    expect(e.count).toBe(0);
    expect(e.roi).toBe(0);
    expect(e.biggestCash).toBeNull();
  });

  test('sorts by date regardless of input order', () => {
    const series = cumulativeSeries([...list].reverse());
    expect(series[0].cum).toBe(0);
    expect(series[1].cum).toBe(-100);
    expect(series[series.length - 1].cum).toBe(950);
  });
});

describe('grouping', () => {
  const list = [
    T({ date: '2026-01-31', buy_in: 50, location: 'A' }),
    T({ date: '2026-02-01', buy_in: 2000, winnings: 6000, location: 'B' }),
    T({ date: '2026-02-15', buy_in: 300, location: 'A' }),
  ];

  test('monthly periods in order', () => {
    const months = periodSeries(list, 'month');
    expect(months.map((m) => m.key)).toEqual(['2026-01', '2026-02']);
    expect(months[1].net).toBe(3700);
    expect(months[1].count).toBe(2);
  });

  test('weekly periods start on Monday', () => {
    const weeks = periodSeries([T({ date: '2026-03-08', buy_in: 1 })], 'week'); // Sunday
    expect(weeks[0].key).toBe('2026-03-02');
  });

  test('breakdown by location', () => {
    const rows = breakdown(list, (t) => t.location);
    const a = rows.find((r) => r.key === 'A');
    expect(a.count).toBe(2);
    expect(a.net).toBe(-350);
  });

  test('buy-in buckets', () => {
    expect(buyInBucket({ buy_in: 99 }).label).toBe('Under $100');
    expect(buyInBucket({ buy_in: 100 }).label).toBe('$100–$299');
    expect(buyInBucket({ buy_in: 10000 }).label).toBe('$5k and up');
  });

  test('filter by preset and explicit range', () => {
    const now = new Date(2026, 2, 2); // 30 days back = Feb 1
    expect(filterByRange(list, '30d', now)).toHaveLength(2);
    expect(filterByRange(list, 'all', now)).toHaveLength(3);
    expect(filterByRange(list, { from: '2026-02-01', to: '2026-02-01' })).toHaveLength(1);
  });
});

describe('format', () => {
  test('money', () => {
    expect(money(1234.5)).toBe('$1,235');
    expect(money(-50)).toBe('−$50');
    expect(money(50, { sign: true })).toBe('+$50');
    expect(money(-50, { sign: true })).toBe('−$50');
    expect(money(0, { sign: true })).toBe('$0');
  });

  test('compact money and percent', () => {
    expect(compactMoney(1500)).toBe('$1.5k');
    expect(compactMoney(-2_400_000)).toBe('−$2.4M');
    expect(percent(12.345)).toBe('12.3%');
    expect(percent(-3, { sign: true })).toBe('−3.0%');
  });

  test('ordinal', () => {
    expect(ordinal(1)).toBe('1st');
    expect(ordinal(2)).toBe('2nd');
    expect(ordinal(3)).toBe('3rd');
    expect(ordinal(11)).toBe('11th');
    expect(ordinal(112)).toBe('112th');
    expect(ordinal(1023)).toBe('1023rd');
  });

  test('day strings are local calendar days', () => {
    const d = parseDay('2026-03-04');
    expect(d.getDate()).toBe(4);
    expect(d.getMonth()).toBe(2);
    expect(toDayString(d)).toBe('2026-03-04');
  });
});

describe('csv', () => {
  test('parses quotes, commas and CRLF', () => {
    const rows = parseCsv('a,b\r\n"x, y","say ""hi"""\r\n');
    expect(rows).toEqual([['a', 'b'], ['x, y', 'say "hi"']]);
  });

  test('round trip export → import', () => {
    const csv = tournamentsToCsv([
      { tournament_name: 'Main, Event', date: '2026-07-03', location: 'Horseshoe', buy_in: 10000, action_sold: 25, place: 87, winnings: 52000 },
    ]);
    const { rows, errors } = importTournamentsFromCsv(csv);
    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({ tournament_name: 'Main, Event', date: '2026-07-03', buy_in: 10000, action_sold: 25, place: 87, winnings: 52000 });
  });

  test('accepts loose headers and money formatting', () => {
    const { rows, errors } = importTournamentsFromCsv('Event,Date,Venue,Buy in,Payout\nDaily $150,3/14/2026,Borgata,"$1,100","$2,450.50"');
    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({ tournament_name: 'Daily $150', date: '2026-03-14', location: 'Borgata', buy_in: 1100, winnings: 2450.5 });
  });

  test('reports missing required columns', () => {
    const { rows, errors } = importTournamentsFromCsv('Name,Venue\nA,B');
    expect(rows).toHaveLength(0);
    expect(errors[0]).toMatch(/Date, Buy-in/);
  });

  test('results round trip and are worked out when the column is missing', () => {
    const csv = tournamentsToCsv([
      { tournament_name: 'Bust', date: '2026-02-01', buy_in: 100, place: null, winnings: 0, outcome: 'busted' },
      { tournament_name: 'Later', date: '2099-02-01', buy_in: 100, place: null, winnings: 0, outcome: 'playing' },
    ]);
    expect(csv.split('\n')[0]).toMatch(/,Result,/);
    expect(importTournamentsFromCsv(csv).rows.map((r) => r.outcome)).toEqual(['busted', 'playing']);
    const loose = importTournamentsFromCsv('Name,Date,Buy-in,Winnings,Status\nA,2026-01-01,100,0,\nB,2099-01-01,100,0,\nC,2026-01-02,100,250,\nD,2026-01-03,100,0,still playing');
    expect(loose.rows.map((r) => r.outcome)).toEqual(['busted', 'playing', 'cashed', 'playing']);
    expect(parseOutcome('ITM')).toBe('cashed');
    expect(parseOutcome('No cash')).toBe('busted');
    expect(parseOutcome('maybe')).toBeNull();
  });

  test('reports bad rows without dropping good ones', () => {
    const { rows, errors } = importTournamentsFromCsv('Name,Date,Buy-in\nGood,2026-01-01,100\nBad,someday,100');
    expect(rows).toHaveLength(1);
    expect(errors[0]).toMatch(/Row 3/);
  });
});

describe('schedule import', () => {
  test('parses times in common formats', () => {
    expect(parseTime('11:00 AM')).toBe('11:00');
    expect(parseTime('7:10 pm')).toBe('19:10');
    expect(parseTime('12pm')).toBe('12:00');
    expect(parseTime('12:30 a.m.')).toBe('00:30');
    expect(parseTime('19:00')).toBe('19:00');
    expect(parseTime('')).toBeNull();
    expect(parseTime('noonish')).toBeUndefined();
    expect(parseTime('13 pm')).toBeUndefined();
  });

  test('parses guarantees and buy-ins', () => {
    expect(parseAmount('$500K GTD')).toBe(500000);
    expect(parseAmount('$1.5M')).toBe(1500000);
    expect(parseAmount('$1,100')).toBe(1100);
    expect(parseAmount('—')).toBeNull();
    expect(Number.isNaN(parseAmount('lots'))).toBe(true);
  });

  test('parses weekdays', () => {
    expect(parseWeekday('Mon')).toBe(1);
    expect(parseWeekday('Saturdays')).toBe(6);
    expect(parseWeekday('Daily')).toBe('daily');
    expect(parseWeekday('Funday')).toBeUndefined();
  });

  test('pasted spreadsheet cells (tab separated) with long dates', () => {
    const paste = [
      'Date\tTime\t#\tEvent\tBuy-in\tGTD',
      'Saturday, December 19, 2026\t10:10 AM\t56\tNo Limit Hold\'em 1E\t$1,100\t$500K GTD',
      '12/19/2026\t5:10 PM\t58\tNLH Bounty\t$200\t$20K',
    ].join('\n');
    const { rows, errors } = importScheduleFromCsv(paste);
    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({ name: "Event #56 No Limit Hold'em 1E", event_date: '2026-12-19', start_time: '10:10', buy_in: 1100, guarantee: 500000, weekday: null });
    expect(rows[1]).toMatchObject({ name: 'Event #58 NLH Bounty', start_time: '17:10', buy_in: 200, guarantee: 20000 });
  });

  test('weekly and daily rows use a Day column', () => {
    const csv = 'Day,Time,Tournament,Buy-in\nMonday,7pm,Monday Night Bounty,250\nDaily,11am,Daily Deepstack,150';
    const { rows, errors } = importScheduleFromCsv(csv);
    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({ weekday: 1, event_date: null, start_time: '19:00' });
    expect(rows[1]).toMatchObject({ weekday: null, event_date: null, name: 'Daily Deepstack' });
  });

  test('reports missing columns and bad rows', () => {
    expect(importScheduleFromCsv('Event,Time\nA,11am').errors[0]).toMatch(/Buy-in, Date/);
    const { rows, errors } = importScheduleFromCsv('Date,Event,Buy-in,Time\n2027-01-08,Kickoff,400,11am\nsoon,Bad,400,11am\n2027-01-09,Bad time,400,25:00');
    expect(rows).toHaveLength(1);
    expect(errors).toHaveLength(2);
  });

  test('a stray inch mark inside a cell is kept as text', () => {
    expect(parseCsv('a,b\n5" table,x')).toEqual([['a', 'b'], ['5" table', 'x']]);
  });
});

describe('catalog suggestions', () => {
  // eslint-disable-next-line global-require
  const { historySuggestions, mergeSuggestions, scheduleLabel, formatTime, fillFromSuggestion } = require('./catalog');
  const history = [
    { tournament_name: 'Borgata Daily $150', location: 'Borgata', buy_in: 150, date: '2026-11-01' },
    { tournament_name: 'borgata  daily $150', location: 'borgata', buy_in: 150, date: '2026-11-08' },
    { tournament_name: 'Wynn Signature $1,100', location: 'Wynn', buy_in: 1100, date: '2026-10-01' },
    { tournament_name: 'Venetian $400', location: 'Venetian', buy_in: 400, date: '2026-09-01' },
  ];

  test('history groups repeats and matches every typed word', () => {
    const all = historySuggestions(history, '');
    expect(all[0]).toMatchObject({ name: 'Borgata Daily $150', count: 2, last_played: '2026-11-08' });
    expect(historySuggestions(history, 'daily borg')).toHaveLength(1);
    expect(historySuggestions(history, 'wynn')).toHaveLength(1);
    expect(historySuggestions(history, 'aria')).toHaveLength(0);
  });

  test('merge drops history entries the catalog already has', () => {
    const catalog = [{ id: 'c1', source: 'community', name: 'BORGATA DAILY $150', venue: 'Borgata', buy_in: 150 }];
    const merged = mergeSuggestions(catalog, historySuggestions(history, ''));
    expect(merged.map((m) => m.name)).toEqual(['BORGATA DAILY $150', 'Wynn Signature $1,100', 'Venetian $400']);
  });

  test('schedule labels', () => {
    expect(formatTime('19:00:00')).toBe('7:00 PM');
    expect(formatTime('00:30')).toBe('12:30 AM');
    expect(scheduleLabel({ weekday: 1, start_time: '19:00' })).toBe('Every Monday, 7:00 PM');
    expect(scheduleLabel({ source: 'official', start_time: '11:00' })).toBe('Daily, 11:00 AM');
    expect(scheduleLabel({ source: 'community' })).toBe('');
    expect(scheduleLabel({ event_date: '2027-01-12', start_time: '11:00' })).toMatch(/^Jan 12, 2027, 11:00 AM$/);
  });

  test('relative days and event names that lead with what tells them apart', () => {
    const { relativeDay, whenLabel, splitEventName, optionParts } = require('./catalog');
    const today = '2026-11-29';
    expect(relativeDay('2026-11-29', today)).toBe('Today');
    expect(relativeDay('2026-11-28', today)).toBe('Yesterday');
    expect(relativeDay('2026-11-30', today)).toBe('Tomorrow');
    expect(relativeDay('2026-12-02', today)).toBe('Wed, Dec 2');
    expect(whenLabel({ event_date: '2026-11-29', start_time: '18:00' }, today)).toBe('Today, 6:00 PM');
    expect(whenLabel({ weekday: 1, start_time: '19:00' }, today)).toBe('Every Monday, 7:00 PM');
    expect(splitEventName('Event #11 $1,700 Main Event Day 1A')).toEqual({ title: '$1,700 Main Event Day 1A', eventNo: '11' });
    expect(splitEventName('Event 5A - PLO')).toEqual({ title: 'PLO', eventNo: '5A' });
    expect(splitEventName('#4 Deepstack')).toEqual({ title: 'Deepstack', eventNo: '4' });
    expect(splitEventName('Event #5')).toEqual({ title: 'Event #5', eventNo: null });
    expect(splitEventName('Eventful Night $100')).toEqual({ title: 'Eventful Night $100', eventNo: null });
    expect(optionParts({ name: 'Event #9 $250 Turbo', event_date: '2026-11-30', start_time: '18:00', venue: 'Seminole', buy_in: 250 }, today, { showVenue: false }))
      .toEqual({ title: '$250 Turbo', meta: ['Event #9', 'Tomorrow, 6:00 PM'] });
    expect(optionParts({ name: 'Wynn Signature', venue: 'Wynn', buy_in: 1100, source: 'history' }, today).meta).toEqual(['Wynn', '$1,100']);
  });

  test('suggestions group by series with the form date first', () => {
    const { groupSuggestions } = require('./catalog');
    const today = '2026-11-29';
    const ev = (id, date, extra = {}) => ({ id, name: `Event ${id}`, source: 'official', series_id: 'shr', series_name: 'Showdown', venue: 'Seminole', event_date: date, ...extra });
    const items = [
      ev('a', '2026-11-30'), ev('b', '2026-11-29', { start_time: '18:00' }), ev('c', '2026-11-27'), ev('d', '2026-11-28'),
      ev('e', '2027-01-12'), ev('f', '2026-11-29', { start_time: '11:00' }),
      { id: 'p1', name: 'Home game', source: 'community', venue: 'Bob' },
      { key: 'h1', name: 'Wynn Signature', source: 'history', venue: 'Wynn' },
    ];
    const groups = groupSuggestions(items, { date: today, today });
    expect(groups.map((g) => g.title)).toEqual(['Showdown', 'Logged by players', 'You’ve played']);
    expect(groups[0].official).toBe(true);
    expect(groups[0].buckets.map((b) => [b.label, b.items.map((s) => s.id)])).toEqual([
      ['Today', ['f', 'b']], ['Earlier', ['d', 'c']], ['Coming up', ['a']],
    ]);
    expect(groups[0].later.map((s) => s.id)).toEqual(['e']);
    // Logging an older date reorders around that date
    const past = groupSuggestions(items.slice(0, 6), { date: '2026-11-27', today });
    expect(past[0].buckets[0]).toMatchObject({ label: 'On Fri, Nov 27' });
    // A series with only far-off events shows them instead of hiding them all
    const far = groupSuggestions([ev('e', '2027-01-12')], { date: today, today });
    expect(far[0].buckets).toEqual([{ label: 'Later', items: [expect.objectContaining({ id: 'e' })] }]);
    expect(far[0].later).toEqual([]);
  });

  test('picking fills the form and keeps the catalog link', () => {
    const current = { date: '2026-11-14', buy_in: '', game_type: 'NLH' };
    expect(fillFromSuggestion({ id: 'e1', source: 'official', name: 'Event #5', venue: 'Borgata', buy_in: 600, event_date: '2027-01-12', game_type: 'PLO' }, current))
      .toEqual({ tournament_name: 'Event #5', location: 'Borgata', buy_in: '600', game_type: 'PLO', date: '2027-01-12', catalog_event_id: 'e1' });
    expect(fillFromSuggestion({ source: 'history', name: 'X', venue: 'Y', buy_in: 50 }, current))
      .toMatchObject({ date: '2026-11-14', catalog_event_id: null, game_type: 'NLH' });
  });
});

describe('journey events for Add tournament', () => {
  const { openJourneyEvents, matchJourneyEvent, openEventsTitle } = require('./journeys');
  const today = '2026-11-29';
  const ev = (id, date, extra = {}) => ({ id, tournament_name: `Event ${id}`, date, location: 'Seminole Hard Rock', is_completed: false, tournament_id: null, ...extra });
  const journeys = [
    { id: 'j1', name: 'Seminole Showdown', events: [
      ev('a', '2026-11-27'), ev('b', '2026-11-30'), ev('c', '2026-11-29'), ev('d', '2026-11-28'),
      ev('e', '2026-12-03'), ev('f', '2026-11-29', { is_completed: true }), ev('g', '2026-11-29', { tournament_id: 't1' }),
      ev('h', '2026-11-20'),
    ] },
  ];

  test('open events: today, recent days, then tomorrow; never played or linked ones', () => {
    expect(openJourneyEvents(journeys, today, { limit: 10 }).map((x) => x.event.id)).toEqual(['c', 'd', 'b', 'a']);
    expect(openJourneyEvents(journeys, today).map((x) => x.event.id)).toEqual(['c', 'd', 'b']);
    expect(openJourneyEvents([], today)).toEqual([]);
  });

  test('a picked suggestion finds its journey event', () => {
    const open = openJourneyEvents(journeys, today, { limit: 10 });
    expect(matchJourneyEvent({ name: 'event  B', event_date: '2026-11-30' }, open).event.id).toBe('b');
    expect(matchJourneyEvent({ name: 'Event B', event_date: '2026-12-01' }, open)).toBeNull();
    expect(matchJourneyEvent({ source: 'history', name: 'Event D', venue: 'Seminole Hard Rock' }, open).event.id).toBe('d');
    expect(matchJourneyEvent({ source: 'history', name: 'Event D', venue: 'Borgata' }, open)).toBeNull();
    expect(openEventsTitle(open)).toBe('Next in Seminole Showdown');
    expect(openEventsTitle([...open, { event: ev('z', today), journey: { name: 'WSOP' } }])).toBe('From your journeys');
  });
});

describe('feed: Playing now', () => {
  const today = '2026-11-30'; // a Monday
  const reg = (id, date, extra = {}) => ({ id, createdAt: `${date}T10:00:00Z`, tournament: T({ id: `t-${id}`, date, buy_in: 100, outcome: 'playing', ...extra }) });

  test('labels when someone is playing', () => {
    expect(playingWhen('2026-11-30', today)).toBe('Today');
    expect(playingWhen('2026-11-29', today)).toBe('Since yesterday');
    expect(playingWhen('2026-11-28', today)).toBe('Since Sat');
    expect(playingWhen('2026-12-01', today)).toBe('Tomorrow');
    expect(playingWhen('2026-12-04', today)).toBe('Fri');
    expect(playingWhen('2026-12-12', today)).toBe('Dec 12');
  });

  test('splits into playing now and up next, dropping stale and finished ones', () => {
    const items = [
      reg('today', '2026-11-30'),
      reg('day2', '2026-11-29'),
      reg('forgotten', '2026-11-20'),
      reg('tomorrow', '2026-12-01'),
      reg('friday', '2026-12-04'),
      reg('far', '2026-12-30'),
      reg('cashed', '2026-11-30', { winnings: 500, outcome: 'cashed' }),
      { id: 'private', tournament: null },
    ];
    const { now, next, moreNext } = splitPlaying(items, today);
    expect(now.map((i) => i.id)).toEqual(['today', 'day2']);
    expect(next.map((i) => i.id)).toEqual(['tomorrow', 'friday']);
    expect(moreNext).toBe(0);
  });

  test('up next keeps the soonest few', () => {
    const items = ['12-01', '12-02', '12-03', '12-04', '12-05', '12-06', '12-07'].map((d) => reg(d, `2026-${d}`));
    const { next, moreNext } = splitPlaying(items, today, { nextLimit: 5 });
    expect(next.map((i) => i.id)).toEqual(['12-01', '12-02', '12-03', '12-04', '12-05']);
    expect(moreNext).toBe(2);
  });

  test('series name beats the venue', () => {
    expect(placeLabel(T({ location: 'Seminole Hard Rock', series_name: 'Seminole Hard Rock Showdown' }))).toBe('Seminole Hard Rock Showdown');
    expect(placeLabel(T({ location: 'Aria', series_name: null }))).toBe('Aria');
    expect(placeLabel(null)).toBe('');
  });
});

describe('milestones after saving', () => {
  const today = '2026-11-30';
  let n = 0;
  const played = (date, winnings = 0, extra = {}) => {
    n += 1;
    return T({ id: `h${n}`, date, buy_in: 100, winnings, outcome: winnings ? 'cashed' : 'busted', ...extra });
  };

  test('a bust has no milestones, and a registration has no card', () => {
    const bust = played('2026-11-30');
    expect(milestonesFor(bust, [], today)).toEqual([]);
    expect(resultSummary(T({ id: 'r', date: '2026-12-02', buy_in: 100, outcome: 'playing' }), [], today)).toBeNull();
  });

  test('first cash ever', () => {
    const history = [played('2026-11-01'), played('2026-11-02')];
    const ids = milestonesFor(played('2026-11-30', 300), history, today).map((m) => m.id);
    expect(ids).toEqual(['first-cash']);
  });

  test('biggest cash yet needs a few earlier cashes', () => {
    const fewCashes = [played('2026-01-01', 400), played('2026-02-01', 300)];
    expect(milestonesFor(played('2026-11-30', 900), fewCashes, today).map((m) => m.id)).toEqual(['biggest-year']);
    const history = [played('2025-01-01', 400), played('2025-02-01', 300), played('2026-03-01', 500)];
    expect(milestonesFor(played('2026-11-30', 900), history, today).map((m) => m.id)).toEqual(['biggest-ever']);
    expect(milestonesFor(played('2026-11-30', 450), history, today).map((m) => m.id)).toEqual([]);
  });

  test('biggest of the year when not the biggest ever', () => {
    const history = [played('2025-01-01', 5000), played('2025-02-01', 300), played('2025-03-01', 300), played('2026-03-01', 200), played('2026-04-01', 250)];
    expect(milestonesFor(played('2026-11-30', 600), history, today).map((m) => m)).toEqual([{ id: 'biggest-year', label: 'Biggest cash of 2026' }]);
  });

  test('final table, champion and first cash in a while', () => {
    const history = [played('2026-01-01', 200), ...['11-01', '11-02', '11-03', '11-04', '11-05', '11-06'].map((d) => played(`2026-${d}`))];
    const ft = milestonesFor(played('2026-11-30', 150, { place: 7 }), history, today);
    expect(ft.map((m) => m.id)).toEqual(['final-table', 'drought']);
    expect(ft[1].label).toBe('First cash in 6 tournaments');
    expect(milestonesFor(played('2026-11-30', 150, { place: 1 }), history, today)[0].label).toBe('Champion');
  });

  test('editing a result ignores its own earlier version', () => {
    const history = [played('2026-01-01', 400), played('2026-02-01', 300), played('2026-03-01', 200)];
    const saved = played('2026-11-30', 1000);
    const withOldSelf = [...history, { ...saved, winnings: 100 }];
    expect(milestonesFor(saved, withOldSelf, today).map((m) => m.id)).toEqual(['biggest-ever']);
  });

  test('summary has the amount, place and the year so far', () => {
    const history = [played('2026-05-01', 0), played('2026-06-01', 350), played('2025-06-01', 9000)];
    const s = resultSummary(played('2026-11-30', 1420, { place: 61, entries: 415 }), history, today);
    expect(s).toMatchObject({ outcome: 'cashed', cash: 1420, net: 1320, place: 61, entries: 415, year: '2026', yearLabel: '2026 so far' });
    expect(s.yearNet).toBe(-100 + 250 + 1320);
    const bust = resultSummary(played('2025-12-30'), history, today);
    expect(bust).toMatchObject({ outcome: 'busted', net: -100, yearLabel: '2025 total', milestones: [] });
    expect(bust.yearNet).toBe(8900 - 100);
  });
});

describe('avatar chips', () => {
  // WCAG relative luminance and contrast ratio
  const lum = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
    return (x + 0.05) / (y + 0.05);
  };

  test('every chip’s initials read at 4.5:1 or better', () => {
    CHIPS.forEach(({ chip, ink }) => {
      expect(contrast(chip, ink)).toBeGreaterThanOrEqual(4.5);
    });
  });
});

describe('journey expenses', () => {
  test('blank stays blank; dollar signs, commas and 0 are understood', () => {
    expect(parseExpense('')).toEqual({ amount: null, error: null });
    expect(parseExpense('   ')).toEqual({ amount: null, error: null });
    expect(parseExpense(null)).toEqual({ amount: null, error: null });
    expect(parseExpense('0')).toEqual({ amount: 0, error: null });
    expect(parseExpense('$0')).toEqual({ amount: 0, error: null });
    expect(parseExpense('0$')).toEqual({ amount: 0, error: null });
    expect(parseExpense('$1,200')).toEqual({ amount: 1200, error: null });
    expect(parseExpense('450.555')).toEqual({ amount: 450.56, error: null });
    expect(parseExpense(386)).toEqual({ amount: 386, error: null });
  });

  test('negative or not a number is an error', () => {
    expect(parseExpense('-50').error).toMatch(/can’t be negative/);
    expect(parseExpense('abc').error).toMatch(/like 250/);
    expect(parseExpense('12.5.1').error).toMatch(/like 250/);
    expect(parseExpense('.').error).toMatch(/like 250/);
  });

  test('blank and free both count as $0, but read differently', () => {
    const e = journeyExpenses({ expense_travel: '386.00', expense_hotel: 0, expense_food: null, expense_other: undefined });
    expect(e.items.map((i) => i.state)).toEqual(['paid', 'free', 'blank', 'blank']);
    expect(e.total).toBe(386);
    expect(e.entered).toBe(true);
    const none = journeyExpenses({});
    expect(none.entered).toBe(false);
    expect(none.total).toBe(0);
    const allFree = journeyExpenses({ expense_travel: 0, expense_hotel: 0, expense_food: 0, expense_other: 0 });
    expect(allFree.entered).toBe(true);
    expect(allFree.total).toBe(0);
  });
});
