/* Feed behaviour against the in-memory demo database (src/demo). */
process.env.REACT_APP_DEMO = 'true';
/* eslint-disable global-require */
const { supabase } = require('../supabaseClient');
const { detectCapabilities } = require('./core');
const { listFeed, listPlaying } = require('./feed');
const { updateTournament, createTournament } = require('./tournaments');
const { splitPlaying } = require('../lib/feed');
/* eslint-enable global-require */

jest.setTimeout(30000);

const postsFor = async (tournamentId) => {
  const { data } = await supabase.from('activity_feed').select('id, activity_type, created_at').eq('tournament_id', tournamentId);
  return data;
};
const rowOf = async (id) => (await supabase.from('tournaments').select('*').eq('id', id).single()).data;

beforeAll(async () => {
  await supabase.auth.signInWithPassword({ email: 'alex@example.com', password: 'demo1234' });
  await detectCapabilities();
});

test('pages continue where the last one stopped, without repeats', async () => {
  const all = (await listFeed({ limit: 200 })).items.map((i) => i.id);
  const paged = [];
  let page = await listFeed({ limit: 4 });
  paged.push(...page.items.map((i) => i.id));
  while (page.hasMore) {
    // eslint-disable-next-line no-await-in-loop
    page = await listFeed({ limit: 4, before: page.cursor });
    paged.push(...page.items.map((i) => i.id));
  }
  expect(paged).toEqual(all);
  expect(new Set(paged).size).toBe(paged.length);
});

test('the list has results only: no registrations, nothing empty', async () => {
  const { items } = await listFeed({ limit: 200 });
  expect(items.some((i) => i.type === 'tournament_added')).toBe(false);
  expect(items.filter((i) => i.type === 'tournament_finished').every((i) => i.tournament)).toBe(true);
  expect(items.some((i) => i.userId === 'u-priya')).toBe(false);
});

test('registrations still being played make the Playing now strip', async () => {
  const { now, next } = splitPlaying(await listPlaying());
  expect(now.map((i) => i.tournament.id)).toEqual(expect.arrayContaining(['t-live-maya', 't-up1', 't-live-tom']));
  expect(next.map((i) => i.tournament.id)).toEqual(['t-next-dre', 't-next-sofia']);
  const tom = now.find((i) => i.tournament.id === 't-live-tom');
  expect(tom.tournament.series_name).toBe('Seminole Hard Rock Showdown');
});

test('adding a result turns the registration post into the result', async () => {
  const before = await rowOf('t-up1');
  const [reg] = await postsFor('t-up1');
  expect(reg.activity_type).toBe('tournament_added');
  await updateTournament('t-up1', { ...before, outcome: 'cashed', place: '12', winnings: '5100' }, before);
  const after = await postsFor('t-up1');
  expect(after).toHaveLength(1);
  expect(after[0]).toMatchObject({ id: reg.id, activity_type: 'tournament_finished' });
  expect(Date.now() - new Date(after[0].created_at).getTime()).toBeLessThan(60000);
  const { items } = await listFeed({ limit: 5 });
  expect(items[0].id).toBe(reg.id);
  expect((await listPlaying()).some((i) => i.tournament.id === 't-up1')).toBe(false);
});

test('without migration 005 the result is posted once on its own', async () => {
  const created = await createTournament({
    tournament_name: 'Fallback Turbo', date: new Date().toISOString().slice(0, 10), location: 'Aria', buy_in: '100', outcome: 'playing',
  }, { postToFeed: true });
  expect((await postsFor(created.id)).map((p) => p.activity_type)).toEqual(['tournament_added']);

  // A database without 005 lets nobody update posts: the update matches nothing.
  const realFrom = supabase.from.bind(supabase);
  const spy = jest.spyOn(supabase, 'from').mockImplementation((table) => {
    const q = realFrom(table);
    if (table !== 'activity_feed') return q;
    const realUpdate = q.update.bind(q);
    q.update = (patch) => realUpdate(patch).eq('id', '__none__');
    return q;
  });
  try {
    await updateTournament(created.id, { ...created, outcome: 'busted' }, created);
  } finally {
    spy.mockRestore();
  }
  const posts = await postsFor(created.id);
  expect(posts.map((p) => p.activity_type).sort()).toEqual(['tournament_added', 'tournament_finished']);
  const { items } = await listFeed({ limit: 200 });
  expect(items.filter((i) => i.tournament && i.tournament.id === created.id)).toHaveLength(1);
});
