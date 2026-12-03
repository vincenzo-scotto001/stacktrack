// Deterministic sample data for demo mode. Dates are relative to "now" so the
// demo always looks current.

export const DEMO_USER = {
  id: 'u-me',
  first_name: 'Alex',
  last_name: 'Rivera',
  username: 'arivera',
  email: 'alex@example.com',
  bio: 'Mid-stakes MTT grinder. Chasing a WSOP bracelet one $1,500 at a time.',
  home_venue: 'Borgata',
  share_results: true,
};

const PLAYERS = [
  DEMO_USER,
  { id: 'u-maya', first_name: 'Maya', last_name: 'Chen', username: 'mayachen', bio: 'High roller in training.', home_venue: 'Aria', share_results: true },
  { id: 'u-dre', first_name: 'Dre', last_name: 'Johnson', username: 'dre', bio: 'Weekend warrior.', home_venue: 'Seminole Hard Rock', share_results: true },
  { id: 'u-sofia', first_name: 'Sofia', last_name: 'Marquez', username: 'sofi', bio: '', home_venue: 'Commerce Casino', share_results: true },
  { id: 'u-tom', first_name: 'Tom', last_name: 'Kowalski', username: 'tk_poker', bio: 'Daily deepstacks and bad beats.', home_venue: 'Wynn', share_results: true },
  { id: 'u-priya', first_name: 'Priya', last_name: 'Shah', username: 'priya', bio: 'PLO when I can find it.', home_venue: 'Venetian', share_results: false },
  { id: 'u-hannah', first_name: 'Hannah', last_name: 'Brooks', username: 'hbrooks', bio: '', home_venue: 'Borgata', share_results: true },
  { id: 'u-ben', first_name: 'Ben', last_name: 'Adler', username: 'benadler', bio: '', home_venue: 'Resorts World', share_results: true },
  { id: 'u-luis', first_name: 'Luis', last_name: 'Ortega', username: 'lortega', bio: '', home_venue: 'Horseshoe Las Vegas', share_results: true },
  { id: 'u-nina', first_name: 'Nina', last_name: 'Park', username: 'ninap', bio: '', home_venue: 'Aria', share_results: true },
];

const EVENTS = [
  { name: 'Daily $150 Deepstack', venue: 'Borgata', buy: 150, field: 140 },
  { name: 'Borgata Fall Open $600 NLH', venue: 'Borgata', buy: 600, field: 1100 },
  { name: 'Wynn Signature $1,100', venue: 'Wynn', buy: 1100, field: 420 },
  { name: 'Venetian DeepStack $400', venue: 'Venetian', buy: 400, field: 600 },
  { name: 'Aria Daily $240', venue: 'Aria', buy: 240, field: 90 },
  { name: 'Seminole Showdown $1,700', venue: 'Seminole Hard Rock', buy: 1700, field: 1500 },
  { name: 'Commerce Monday $250', venue: 'Commerce Casino', buy: 250, field: 180 },
  { name: 'Horseshoe Monster Stack $1,500', venue: 'Horseshoe Las Vegas', buy: 1500, field: 5200 },
  { name: 'PLO Bounty $400', venue: 'Venetian', buy: 400, field: 160, game: 'PLO' },
];

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const dayStr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function daysAgo(now, n) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() - n);
  return d;
}

function makeResult(rand, ev) {
  const field = Math.round(ev.field * (0.8 + rand() * 0.5));
  const paid = Math.max(1, Math.round(field * 0.15));
  const r = rand();
  if (r > 0.19) return { place: null, winnings: 0, entries: field };
  // Cashed. Most cashes are small; a few go deep.
  const depth = rand();
  let place;
  let mult;
  if (depth < 0.62) {
    place = Math.round(paid * (0.55 + rand() * 0.45));
    mult = 1.4 + rand() * 1.2;
  } else if (depth < 0.9) {
    place = Math.max(10, Math.round(paid * (0.08 + rand() * 0.4)));
    mult = 3 + rand() * 5;
  } else {
    place = 1 + Math.floor(rand() * 9);
    mult = place === 1 ? 45 + rand() * 30 : 12 + rand() * 20 / place;
  }
  return { place, winnings: Math.round((ev.buy * mult) / 5) * 5, entries: field };
}


// ---------------------------------------------------------------------
// Tournament catalog (mirrors migration 003's trigger and search)
// ---------------------------------------------------------------------
const key = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
let catalogSeq = 0;

/** Same rules as link_tournament_to_catalog() + count_catalog_player(). */
export function linkTournament(db, t) {
  if (!t.user_id || key(t.tournament_name).length < 2) return;
  const name = key(t.tournament_name);
  const venue = key(t.location);
  let ev = t.catalog_event_id ? db.catalog_events.find((e) => e.id === t.catalog_event_id) : null;
  if (!ev) {
    const dow = t.date ? new Date(`${t.date}T12:00:00`).getDay() : null;
    ev = db.catalog_events.find((e) => e.source === 'official' && key(e.name) === name && key(e.venue) === venue && e.event_date === t.date)
      || db.catalog_events.find((e) => e.source === 'official' && key(e.name) === name && key(e.venue) === venue && !e.event_date && (e.weekday == null || e.weekday === dow))
      || db.catalog_events.find((e) => e.source === 'community' && key(e.name) === name && key(e.venue) === venue && Number(e.buy_in) === Number(t.buy_in));
  }
  if (!ev) {
    catalogSeq += 1;
    ev = {
      id: `ce-c${catalogSeq}`, series_id: null, source: 'community', name: String(t.tournament_name).trim().replace(/\s+/g, ' '),
      venue: String(t.location || '').trim(), event_date: null, weekday: null, start_time: null, buy_in: Number(t.buy_in) || 0,
      game_type: t.game_type || null, guarantee: null, player_count: 0, last_played: t.date, created_at: new Date().toISOString(),
    };
    db.catalog_events.push(ev);
  }
  t.catalog_event_id = ev.id;
  if (!db.catalog_event_players.some((p) => p.event_id === ev.id && p.user_id === t.user_id)) {
    db.catalog_event_players.push({ event_id: ev.id, user_id: t.user_id });
    ev.player_count += 1;
  }
  if (!ev.last_played || t.date > ev.last_played) ev.last_played = t.date;
}

function seedCatalog(db, now) {
  const at = (offset) => dayStr(daysAgo(now, -offset));
  const series = (id, name, venue, city, start, end) => {
    db.catalog_series.push({ id, name, venue, city, start_date: start, end_date: end, source_url: null, created_at: now.toISOString() });
  };
  const official = (seriesId, venue, rows) => rows.forEach(([name, date, time, buyIn, gtd, extra = {}], i) => {
    db.catalog_events.push({
      id: `ce-${seriesId}-${i}`, series_id: seriesId, source: 'official', name, venue, event_date: date, weekday: null,
      start_time: time, buy_in: buyIn, game_type: extra.game || 'NLH', guarantee: gtd, player_count: 0, last_played: null,
      created_at: now.toISOString(), ...extra.fields,
    });
  });

  series('cs-shr', 'Seminole Hard Rock Showdown', 'Seminole Hard Rock', 'Hollywood, FL', at(-6), at(9));
  official('cs-shr', 'Seminole Hard Rock', [
    ['Event #1 $400 Kickoff', at(-6), '12:00', 400, 250000],
    ['Event #4 $600 Deepstack', at(-4), '11:00', 600, 500000],
    ['Event #7 $1,100 Bounty', at(-2), '12:00', 1100, 300000],
    ['Event #9 $250 Turbo', at(1), '18:00', 250, 50000],
    ['Event #11 $1,700 Main Event Day 1A', at(3), '11:00', 1700, 5000000],
    ['Event #11 $1,700 Main Event Day 1B', at(4), '11:00', 1700, 5000000],
    ['Event #15 $600 PLO', at(5), '13:00', 600, 100000, { game: 'PLO' }],
    ['Event #18 $2,200 High Roller', at(7), '13:00', 2200, 1000000],
    ['Event #20 $400 Closer', at(9), '11:00', 400, 150000],
  ]);

  series('cs-paradise', 'WSOP Paradise 2026', 'Atlantis Bahamas', 'Paradise Island', at(19), at(31));
  official('cs-paradise', 'Atlantis Bahamas', [
    ['Event #1 $1,500 Mystery Millions', at(19), '11:00', 1500, 10000000],
    ['Event #3 $600 Deepstack', at(20), '12:00', 600, 1000000],
    ['Event #6 $2,000 NLH', at(22), '12:00', 2000, 2000000],
    ['Event #9 $1,500 PLO', at(24), '14:00', 1500, 1000000, { game: 'PLO' }],
    ['Event #12 $5,000 Main Event', at(26), '11:00', 5000, 50000000],
    ['Event #15 $25,000 High Roller', at(29), '13:00', 25000, 10000000],
  ]);

  series('cs-bwpo', 'Borgata Winter Poker Open 2027', 'Borgata', 'Atlantic City', at(55), at(72));
  official('cs-bwpo', 'Borgata', [
    ['Event #1 $400 NLH Kickoff', at(55), '11:00', 400, 100000],
    ['Event #3 $250 NLH Bounty', at(57), '18:00', 250, 50000],
    ['Event #5 $600 NLH Deepstack', at(59), '11:00', 600, 250000],
    ['Event #8 $1,100 NLH 6-Max', at(62), '12:00', 1100, 200000],
    ['Event #10 $3,500 Championship', at(66), '11:00', 3500, 3000000],
    ['Event #14 $600 PLO', at(69), '12:00', 600, 75000, { game: 'PLO' }],
  ]);

  series('cs-borgata-daily', 'Borgata daily tournaments', 'Borgata', 'Atlantic City', null, null);
  official('cs-borgata-daily', 'Borgata', [
    ['Daily $150 Deepstack', null, '11:00', 150, 10000],
    ['Monday Night $250 Bounty', null, '19:00', 250, 25000, { fields: { weekday: 1 } }],
    ['Saturday $400 Big Stack', null, '12:00', 400, 75000, { fields: { weekday: 6 } }],
  ]);

  db.tournaments.forEach((t) => linkTournament(db, t));
}

export function seedDatabase(now) {
  const rand = rng(20261114);
  const db = {
    stacktrackmaster: PLAYERS.map((p, i) => ({
      email: `${p.username}@example.com`,
      phone_number: '',
      datetime: daysAgo(now, 400 - i * 30).toISOString(),
      ...p,
    })),
    tournaments: [],
    journeys: [],
    journey_tournaments: [],
    friendships: [],
    activity_feed: [],
    activity_likes: [],
    activity_comments: [],
    notifications: [],
    catalog_series: [],
    catalog_events: [],
    catalog_event_players: [],
    app_admins: [{ user_id: DEMO_USER.id }],
  };

  let tid = 0;
  const addTournaments = (userId, count, spanDays, bias = 0) => {
    for (let i = 0; i < count; i += 1) {
      const ev = EVENTS[Math.floor(rand() * EVENTS.length)];
      const ago = Math.floor((spanDays * (count - i)) / count + rand() * 4);
      const res = makeResult(rand, ev);
      if (bias && !res.winnings && rand() < bias) {
        res.place = Math.round(res.entries * 0.1);
        res.winnings = ev.buy * 2;
      }
      tid += 1;
      db.tournaments.push({
        id: `t-${tid}`,
        user_id: userId,
        tournament_name: ev.name,
        date: dayStr(daysAgo(now, ago)),
        location: ev.venue,
        buy_in: ev.buy,
        action_sold: ev.buy >= 1500 && rand() < 0.6 ? [20, 25, 40, 50][Math.floor(rand() * 4)] : 0,
        place: res.place,
        winnings: res.winnings,
        outcome: res.winnings > 0 ? 'cashed' : 'busted',
        entries: res.entries,
        game_type: ev.game || 'NLH',
        notes: null,
        created_at: daysAgo(now, ago).toISOString(),
      });
    }
  };

  addTournaments('u-me', 74, 420, 0.04);
  // A couple of memorable scores for the demo player.
  db.tournaments.push(
    { id: 't-big1', user_id: 'u-me', tournament_name: 'WSOP Event #31 $1,500 NLH', date: dayStr(daysAgo(now, 140)), location: 'Horseshoe Las Vegas', buy_in: 1500, action_sold: 25, place: 14, winnings: 38420, outcome: 'cashed', entries: 2104, game_type: 'NLH', notes: 'Lost AK < QQ for a top-10 stack.', created_at: daysAgo(now, 140).toISOString() },
    { id: 't-big2', user_id: 'u-me', tournament_name: 'Borgata Fall Open $600 NLH', date: dayStr(daysAgo(now, 9)), location: 'Borgata', buy_in: 600, action_sold: 0, place: 3, winnings: 21750, outcome: 'cashed', entries: 1240, game_type: 'NLH', notes: null, created_at: daysAgo(now, 9).toISOString() },
    { id: 't-up1', user_id: 'u-me', tournament_name: 'Wynn Signature $1,100', date: dayStr(daysAgo(now, 1)), location: 'Wynn', buy_in: 1100, action_sold: 0, place: null, winnings: 0, outcome: 'playing', entries: null, game_type: 'NLH', notes: null, created_at: daysAgo(now, 1).toISOString() },
  );
  addTournaments('u-maya', 40, 300, 0.05);
  addTournaments('u-dre', 22, 200);
  addTournaments('u-sofia', 31, 260, 0.02);
  addTournaments('u-tom', 55, 300);
  addTournaments('u-priya', 18, 200);
  addTournaments('u-hannah', 12, 120);

  // Friendships
  ['u-maya', 'u-dre', 'u-sofia', 'u-tom', 'u-priya'].forEach((f, i) => {
    db.friendships.push({ id: `f-${i}`, user_id: i % 2 ? 'u-me' : f, friend_id: i % 2 ? f : 'u-me', status: 'accepted', created_at: daysAgo(now, 200 - i * 20).toISOString() });
  });
  db.friendships.push(
    { id: 'f-maya-tom', user_id: 'u-maya', friend_id: 'u-tom', status: 'accepted', created_at: daysAgo(now, 90).toISOString() },
    { id: 'f-maya-nina', user_id: 'u-maya', friend_id: 'u-nina', status: 'accepted', created_at: daysAgo(now, 80).toISOString() },
    { id: 'f-tom-nina', user_id: 'u-tom', friend_id: 'u-nina', status: 'accepted', created_at: daysAgo(now, 70).toISOString() },
    { id: 'f-dre-luis', user_id: 'u-dre', friend_id: 'u-luis', status: 'accepted', created_at: daysAgo(now, 60).toISOString() },
    { id: 'f-req-in', user_id: 'u-hannah', friend_id: 'u-me', status: 'pending', created_at: daysAgo(now, 1).toISOString() },
    { id: 'f-req-out', user_id: 'u-me', friend_id: 'u-ben', status: 'pending', created_at: daysAgo(now, 3).toISOString() },
  );

  // Friends in a tournament right now or registered for one soon, for the
  // Playing now strip. The Seminole events match the official schedule below.
  const on = (offset) => dayStr(daysAgo(now, -offset));
  const hoursAgo = (h) => new Date(now.getTime() - h * 3600 * 1000).toISOString();
  const registration = (id, userId, name, date, venue, buyIn, created) => ({
    id, user_id: userId, tournament_name: name, date, location: venue, buy_in: buyIn, action_sold: 0, place: null,
    winnings: 0, outcome: 'playing', entries: null, game_type: 'NLH', notes: null, created_at: created,
  });
  db.tournaments.push(
    registration('t-live-maya', 'u-maya', 'Aria Daily $240', on(0), 'Aria', 240, hoursAgo(26)),
    registration('t-live-tom', 'u-tom', 'Event #7 $1,100 Bounty', on(-2), 'Seminole Hard Rock', 1100, hoursAgo(68)),
    registration('t-next-dre', 'u-dre', 'Event #9 $250 Turbo', on(1), 'Seminole Hard Rock', 250, hoursAgo(25)),
    registration('t-next-sofia', 'u-sofia', 'Event #11 $1,700 Main Event Day 1A', on(3), 'Seminole Hard Rock', 1700, hoursAgo(44)),
  );

  // Feed: recent tournaments become activities
  const recent = db.tournaments
    .filter((t) => ['u-me', 'u-maya', 'u-dre', 'u-sofia', 'u-tom', 'u-priya'].includes(t.user_id))
    .filter((t) => new Date(t.created_at) > daysAgo(now, 24))
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  recent.forEach((t, i) => {
    const finished = t.outcome !== 'playing';
    const created = new Date(new Date(t.created_at).getTime() + (20 + (i % 5)) * 3600 * 1000);
    db.activity_feed.push({
      id: `a-${t.id}`,
      user_id: t.user_id,
      activity_type: finished ? 'tournament_finished' : 'tournament_added',
      tournament_id: t.id,
      metadata: {},
      created_at: (created > now ? new Date(now.getTime() - i * 3600 * 1000) : created).toISOString(),
    });
  });
  db.activity_feed.push({
    id: 'a-journey', user_id: 'u-maya', activity_type: 'journey_created', tournament_id: null,
    metadata: { journey_name: 'WSOP Paradise', events: 6 }, created_at: daysAgo(now, 2).toISOString(),
  });

  const big = db.activity_feed.find((a) => a.tournament_id === 't-big2');
  const comments = [
    ['u-maya', 'Third for $21k?! Absolute heater 🔥'],
    ['u-dre', 'Ship it. Drinks on you this weekend'],
    ['u-tom', 'What happened 3-handed?'],
    ['u-me', 'Flipped JJ vs AK for the chip lead and lost. Still happy with it'],
  ];
  if (big) {
    ['u-maya', 'u-dre', 'u-tom', 'u-sofia'].forEach((u, i) => db.activity_likes.push({ id: `l-big-${i}`, user_id: u, activity_id: big.id, created_at: daysAgo(now, 8).toISOString() }));
    comments.forEach(([u, c], i) => db.activity_comments.push({ id: `c-big-${i}`, user_id: u, activity_id: big.id, content: c, created_at: new Date(daysAgo(now, 8).getTime() + i * 1800 * 1000).toISOString() }));
  }
  db.activity_feed.forEach((a, i) => {
    if (a.id === big?.id) return;
    if (i % 3 === 0) db.activity_likes.push({ id: `l-${i}`, user_id: a.user_id === 'u-me' ? 'u-maya' : 'u-me', activity_id: a.id, created_at: a.created_at });
    if (i % 4 === 1) db.activity_comments.push({ id: `c-${i}`, user_id: a.user_id === 'u-tom' ? 'u-dre' : 'u-tom', activity_id: a.id, content: ['gl!', 'Nice one', 'Unlucky, next one', 'Running good 💪'][i % 4], created_at: a.created_at });
  });

  db.notifications.push(
    { id: 'n-1', user_id: 'u-me', actor_id: 'u-hannah', type: 'friend_request', activity_id: null, read_at: null, created_at: daysAgo(now, 1).toISOString() },
    { id: 'n-2', user_id: 'u-me', actor_id: 'u-tom', type: 'comment', activity_id: big && big.id, read_at: null, created_at: daysAgo(now, 8).toISOString() },
    { id: 'n-3', user_id: 'u-me', actor_id: 'u-maya', type: 'like', activity_id: big && big.id, read_at: null, created_at: daysAgo(now, 8).toISOString() },
    { id: 'n-4', user_id: 'u-me', actor_id: 'u-sofia', type: 'friend_accept', activity_id: null, read_at: daysAgo(now, 30).toISOString(), created_at: daysAgo(now, 30).toISOString() },
  );

  // Journeys: one finished summer series, one running now.
  const wsopStart = daysAgo(now, 150);
  db.journeys.push(
    // Expenses: blank = not filled in, 0 = comped (migration 007)
    { id: 'j-wsop', user_id: 'u-me', name: 'WSOP 2026', start_date: dayStr(wsopStart), end_date: dayStr(daysAgo(now, 128)), is_completed: true, total_buy_ins: 0, created_at: daysAgo(now, 170).toISOString(), expense_travel: 540, expense_hotel: 2310, expense_food: 680, expense_other: 120 },
    { id: 'j-shr', user_id: 'u-me', name: 'Seminole Hard Rock Showdown', start_date: dayStr(daysAgo(now, 6)), end_date: dayStr(daysAgo(now, -9)), is_completed: false, total_buy_ins: 0, created_at: daysAgo(now, 20).toISOString(), expense_travel: 386, expense_hotel: 0, expense_food: 145, expense_other: null },
  );
  const wsopEvents = [
    ['Event #3 $1,000 Mystery Millions', 1000, 0, null, 0],
    ['Event #12 $1,500 Monster Stack', 1500, 25, null, 0],
    ['Event #18 $800 Deepstack', 800, 0, 211, 2140],
    ['Event #31 $1,500 NLH', 1500, 25, 14, 38420],
    ['Event #44 $3,000 6-Max', 3000, 50, null, 0],
    ['Event #52 $1,000 Super Seniors (railing Dad)', 0, 0, null, 0],
  ];
  wsopEvents.forEach(([name, buy, sold, place, win], i) => {
    db.journey_tournaments.push({ id: `jt-w${i}`, journey_id: 'j-wsop', tournament_name: name, date: dayStr(daysAgo(now, 150 - i * 4)), location: 'Horseshoe Las Vegas', buy_in: buy, action_sold: sold, notes: '', is_completed: true, place, winnings: win, tournament_id: null });
  });
  const shrEvents = [
    ['Event #1 $400 Kickoff', 400, -6, true, null, 0],
    ['Event #4 $600 Deepstack', 600, -4, true, 61, 1420],
    ['Event #7 $1,100 Bounty', 1100, -2, true, null, 0],
    ['Event #9 $250 Turbo', 250, 1, false],
    ['Event #11 $1,700 Main Event Day 1A', 1700, 3, false],
    ['Event #15 $600 PLO', 600, 5, false],
    ['Event #18 $2,200 High Roller', 2200, 7, false],
    ['Event #20 $400 Closer', 400, 9, false],
  ];
  shrEvents.forEach(([name, buy, offset, done, place, win], i) => {
    const date = dayStr(daysAgo(now, -offset));
    // Played events are in the tracker too, linked to their journey event.
    let tournamentId = null;
    if (done) {
      tournamentId = `t-jt-s${i}`;
      db.tournaments.push({
        id: tournamentId, user_id: 'u-me', tournament_name: name, date, location: 'Seminole Hard Rock', buy_in: buy,
        action_sold: 0, place: place || null, winnings: win || 0, outcome: win ? 'cashed' : 'busted',
        entries: null, game_type: 'NLH', notes: null, created_at: daysAgo(now, -offset).toISOString(),
      });
    }
    db.journey_tournaments.push({ id: `jt-s${i}`, journey_id: 'j-shr', tournament_name: name, date, location: 'Seminole Hard Rock', buy_in: buy, action_sold: buy >= 1700 ? 30 : 0, notes: buy >= 1700 ? 'Backed by Maya' : '', is_completed: !!done, place: place || null, winnings: win || 0, tournament_id: tournamentId });
  });
  db.journeys.forEach((j) => {
    j.total_buy_ins = db.journey_tournaments.filter((t) => t.journey_id === j.id).reduce((s, t) => s + t.buy_in, 0);
  });

  seedCatalog(db, now);
  return db;
}
