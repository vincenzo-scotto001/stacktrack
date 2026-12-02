/* Account deletion against the in-memory demo database (src/demo). */
process.env.REACT_APP_DEMO = 'true';
/* eslint-disable global-require */
const { supabase } = require('../supabaseClient');
const { detectCapabilities } = require('./core');
const { deleteAccount } = require('./account');
const { createTournament } = require('./tournaments');
/* eslint-enable global-require */

jest.setTimeout(30000);

const rows = async (table, column, value) => (await supabase.from(table).select('*').eq(column, value)).data || [];

async function newAccount(email) {
  const { data } = await supabase.auth.signUp({ email, password: 'pw123456', options: { data: { first_name: 'Jamie', last_name: 'Park' } } });
  await detectCapabilities();
  return data.user.id;
}

afterEach(() => jest.restoreAllMocks());

test('asks for the password before anything else', async () => {
  await newAccount('jamie1@example.com');
  await expect(deleteAccount('')).rejects.toMatchObject({ field: 'password' });
});

test('a wrong password removes nothing', async () => {
  const id = await newAccount('jamie2@example.com');
  jest.spyOn(supabase.auth, 'signInWithPassword').mockResolvedValue({ data: null, error: { message: 'Invalid login credentials' } });
  await expect(deleteAccount('nope')).rejects.toMatchObject({ field: 'password', message: 'That password isn’t right.' });
  expect(await rows('stacktrackmaster', 'id', id)).toHaveLength(1);
});

test('before migration 006 it says so, and removes nothing', async () => {
  const id = await newAccount('jamie3@example.com');
  jest.spyOn(supabase, 'rpc').mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
  await expect(deleteAccount('pw123456')).rejects.toThrow('Deleting accounts isn’t switched on yet. Nothing was removed.');
  expect(await rows('stacktrackmaster', 'id', id)).toHaveLength(1);
  expect((await supabase.auth.getSession()).data.session).not.toBeNull();
});

test('deletes the player and everything theirs', async () => {
  const id = await newAccount('jamie4@example.com');
  const t = await createTournament({ tournament_name: 'Friday Home Game', date: '2026-11-27', location: 'Mikes', buy_in: '50', outcome: 'busted' }, { postToFeed: true });
  expect(await rows('activity_feed', 'tournament_id', t.id)).toHaveLength(1);

  await deleteAccount('pw123456');
  await supabase.auth.signOut();

  // Look as Alex: none of Jamie's rows remain
  await supabase.auth.signInWithPassword({ email: 'alex@example.com', password: 'demo1234' });
  expect(await rows('stacktrackmaster', 'id', id)).toHaveLength(0);
  expect(await rows('tournaments', 'user_id', id)).toHaveLength(0);
  expect(await rows('activity_feed', 'user_id', id)).toHaveLength(0);
  // Alex's own data is untouched
  expect((await rows('tournaments', 'user_id', 'u-me')).length).toBeGreaterThan(50);
});
