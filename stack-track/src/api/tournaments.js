import { supabase } from '../supabaseClient';
import { getCaps, getUid, check, AppError, NotFoundError } from './core';
import { createActivity } from './feed';
import { hasResult, outcomeOf, OUTCOMES } from '../lib/stats';
import { syncJourneyFromTournament } from './journeyLinks';

const BASE_FIELDS = ['tournament_name', 'date', 'location', 'buy_in', 'action_sold', 'place', 'winnings'];
const EXTRA_FIELDS = ['entries', 'game_type', 'notes'];

// Your own tournaments, cached for suggestions while typing. Cleared on any
// change so suggestions stay current.
let historyCache = null;

export function clearTournamentCache() {
  historyCache = null;
}

export function getMyHistory() {
  if (!historyCache) {
    historyCache = listTournaments().catch((e) => {
      historyCache = null;
      throw e;
    });
  }
  return historyCache;
}

/**
 * Validate and normalise form values into a row for the tournaments table.
 * `values.outcome` is 'playing', 'busted' or 'cashed'; when it's missing
 * (imports, older callers) it's worked out from the result fields.
 */
export function toRow(values) {
  const n = (v) => (v === '' || v == null ? null : Number(v));
  const name = String(values.tournament_name || '').trim();
  if (!name) throw new AppError('Add the tournament name.', 'tournament_name');
  if (!values.date) throw new AppError('Add the date you played.', 'date');
  const buyIn = n(values.buy_in);
  if (buyIn == null || Number.isNaN(buyIn) || buyIn < 0) throw new AppError('Add the buy-in: zero or more.', 'buy_in');
  const sold = n(values.action_sold) || 0;
  if (Number.isNaN(sold) || sold < 0 || sold > 100) throw new AppError('Action sold must be between 0 and 100%.', 'action_sold');
  const winnings = n(values.winnings) || 0;
  if (Number.isNaN(winnings) || winnings < 0) throw new AppError("Cashed for can't be negative.", 'winnings');
  const place = n(values.place);
  if (place != null && (Number.isNaN(place) || place < 1 || !Number.isInteger(place))) {
    throw new AppError('Finish must be a whole number, 1 or higher.', 'place');
  }
  const entries = n(values.entries);
  if (entries != null && (Number.isNaN(entries) || entries < 1 || !Number.isInteger(entries))) {
    throw new AppError('Entries must be a whole number.', 'entries');
  }
  if (place && entries && place > entries) throw new AppError("Your finish can't be higher than the number of entries.", 'place');

  const asked = OUTCOMES.includes(values.outcome) ? values.outcome : null;
  if (asked === 'cashed' && !(winnings > 0)) throw new AppError('Add how much you cashed for.', 'winnings');
  const outcome = outcomeOf({ winnings, place, date: values.date, outcome: asked });

  const row = {
    tournament_name: name,
    date: values.date,
    location: String(values.location || '').trim(),
    buy_in: buyIn,
    action_sold: sold,
    place: outcome === 'playing' ? null : place || null,
    winnings: outcome === 'cashed' ? winnings : 0,
  };
  if (getCaps().outcome) row.outcome = outcome;
  if (getCaps().tournamentExtras) {
    row.entries = entries || null;
    row.game_type = values.game_type || null;
    row.notes = String(values.notes || '').trim() || null;
  }
  if (getCaps().catalog) {
    // null lets the database match or create the catalog entry
    row.catalog_event_id = values.catalog_event_id || null;
  }
  return row;
}

function pick(row) {
  const fields = getCaps().tournamentExtras ? [...BASE_FIELDS, ...EXTRA_FIELDS] : [...BASE_FIELDS];
  if (getCaps().catalog) fields.push('catalog_event_id');
  if (getCaps().outcome) fields.push('outcome');
  const out = {};
  fields.forEach((f) => {
    if (row[f] !== undefined) out[f] = row[f];
  });
  return out;
}

export async function listTournaments(userId) {
  const uid = userId || (await getUid());
  const { data, error } = await supabase
    .from('tournaments')
    .select('*')
    .eq('user_id', uid)
    .order('date', { ascending: false });
  check(error, "Couldn't load tournaments.");
  return data || [];
}

export async function listTournamentsForUsers(userIds, { from } = {}) {
  if (!userIds.length) return [];
  let query = supabase.from('tournaments').select('*').in('user_id', userIds);
  if (from) query = query.gte('date', from);
  const { data, error } = await query.order('date', { ascending: false });
  check(error, "Couldn't load results.");
  return data || [];
}

export async function getTournament(id) {
  const uid = await getUid();
  const { data, error } = await supabase.from('tournaments').select('*').eq('id', id).eq('user_id', uid).maybeSingle();
  check(error, "Couldn't load that tournament.");
  if (!data) throw new NotFoundError('That tournament doesn’t exist or isn’t yours.');
  return data;
}

/** Create a tournament and post it to friends' feeds. */
export async function createTournament(values, { postToFeed = true } = {}) {
  const uid = await getUid();
  const row = { ...pick(toRow(values)), user_id: uid };
  const { data, error } = await supabase.from('tournaments').insert(row).select().single();
  check(error, "Couldn't save the tournament.");
  clearTournamentCache();
  if (postToFeed) {
    try {
      await createActivity(hasResult(data) ? 'tournament_finished' : 'tournament_added', data.id);
    } catch (e) {
      // The tournament is saved; a missing feed post shouldn't block the user.
    }
  }
  return data;
}

/**
 * Save changes to a tournament. A tournament logged from a journey event
 * updates that event too, unless the change came from the journey itself.
 */
export async function updateTournament(id, values, previous, { fromJourney = false } = {}) {
  const uid = await getUid();
  const row = pick(toRow(values));
  const { data, error } = await supabase
    .from('tournaments')
    .update(row)
    .eq('id', id)
    .eq('user_id', uid)
    .select()
    .single();
  check(error, "Couldn't save your changes.");
  clearTournamentCache();
  await postResultOnce(previous, data);
  if (!fromJourney) await keepJourneyInStep(data);
  return data;
}

// The tournament is saved either way; a journey that falls behind can be
// fixed from the journey page, so don't fail the save over it.
async function keepJourneyInStep(row) {
  try {
    await syncJourneyFromTournament(row);
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(e);
  }
}

// Adding a result to a shared registration turns that "Registered for" post
// into the result (migration 005): it moves to the top of friends' feeds and
// keeps its likes and comments. Without 005 nothing matches, so the result is
// posted on its own and the feed hides the old registration. If the
// registration wasn't shared ("Share with friends" off), stay quiet.
async function postResultOnce(previous, saved) {
  if (!previous || hasResult(previous) || !hasResult(saved)) return;
  try {
    const uid = await getUid();
    const { data: resolved, error } = await supabase
      .from('activity_feed')
      .update({ activity_type: 'tournament_finished', created_at: new Date().toISOString() })
      .eq('tournament_id', saved.id)
      .eq('user_id', uid)
      .eq('activity_type', 'tournament_added')
      .select('id');
    if (!error && resolved && resolved.length) return;
    const { data: posts } = await supabase
      .from('activity_feed')
      .select('activity_type')
      .eq('tournament_id', saved.id);
    const types = (posts || []).map((p) => p.activity_type);
    if (types.includes('tournament_added') && !types.includes('tournament_finished')) {
      await createActivity('tournament_finished', saved.id);
    }
  } catch (e) {
    // non-blocking
  }
}

/**
 * Close out a tournament that's still being played without opening the form.
 * Used by the "How did it go?" prompt on Home. Needs migration 004.
 */
export async function setTournamentOutcome(t, outcome) {
  if (!getCaps().outcome) throw new AppError('Open the tournament to add its result.');
  if (outcome !== 'busted' && outcome !== 'playing') throw new AppError('Open the tournament to add how much you cashed for.');
  const uid = await getUid();
  const { data, error } = await supabase
    .from('tournaments')
    .update({ outcome, winnings: 0, ...(outcome === 'playing' ? { place: null } : {}) })
    .eq('id', t.id)
    .eq('user_id', uid)
    .select()
    .single();
  check(error, "Couldn't save the result.");
  clearTournamentCache();
  await postResultOnce(t, data);
  await keepJourneyInStep(data);
  return data;
}

async function deleteActivitiesFor(tournamentIds) {
  const { data: acts } = await supabase.from('activity_feed').select('id').in('tournament_id', tournamentIds);
  const ids = (acts || []).map((a) => a.id);
  if (!ids.length) return;
  await supabase.from('activity_likes').delete().in('activity_id', ids);
  await supabase.from('activity_comments').delete().in('activity_id', ids);
  await supabase.from('activity_feed').delete().in('id', ids);
}

export async function deleteTournaments(ids) {
  const uid = await getUid();
  if (!ids.length) return;
  // Feed posts point at tournaments; remove them first so the delete never
  // trips a foreign key and friends don't see posts for deleted results.
  try {
    await deleteActivitiesFor(ids);
  } catch (e) {
    // fall through; the delete below reports real failures
  }
  const { error } = await supabase.from('tournaments').delete().in('id', ids).eq('user_id', uid);
  check(error, "Couldn't delete those tournaments.");
  clearTournamentCache();
}

/** Bulk insert from a CSV import. Imports don't post to the feed. */
export async function importTournaments(rows) {
  const uid = await getUid();
  const payload = rows.map((r) => ({ ...pick(r), user_id: uid }));
  for (let i = 0; i < payload.length; i += 200) {
    const { error } = await supabase.from('tournaments').insert(payload.slice(i, i + 200));
    check(error, `Imported ${i} rows, then hit an error. Check the file and try again.`);
  }
  clearTournamentCache();
  return payload.length;
}
