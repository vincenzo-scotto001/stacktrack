import { supabase } from '../supabaseClient';
import { getCaps, getUid, check, unique, AppError, NotFoundError } from './core';
import { getProfiles, sharesResults } from './profiles';
import { getFriendIds } from './friends';

export async function createActivity(type, tournamentId = null, metadata = {}) {
  const uid = await getUid();
  const { data, error } = await supabase
    .from('activity_feed')
    .insert({ user_id: uid, activity_type: type, tournament_id: tournamentId, metadata })
    .select()
    .single();
  check(error, "Couldn't post to your feed.");
  return data;
}

const FEED_COLUMNS = 'id, user_id, activity_type, tournament_id, metadata, created_at';

function tournamentColumns() {
  const caps = getCaps();
  let cols = 'id, tournament_name, date, location, buy_in, action_sold, place, winnings';
  if (caps.tournamentExtras) cols += ', entries, game_type';
  if (caps.outcome) cols += ', outcome';
  if (caps.catalog) cols += ', catalog_event_id';
  return cols;
}

// Official series events carry the festival's name, so friends see
// "Seminole Hard Rock Showdown" next to "Event #4" instead of only the venue.
// Daily and weekly schedules (no dates) keep showing the venue.
async function seriesNames(tournaments) {
  const eventIds = unique(tournaments.map((t) => t.catalog_event_id));
  if (!eventIds.length) return {};
  try {
    const { data: events } = await supabase.from('catalog_events').select('id, series_id').in('id', eventIds);
    const seriesIds = unique((events || []).map((e) => e.series_id));
    if (!seriesIds.length) return {};
    const { data: series } = await supabase.from('catalog_series').select('id, name, start_date').in('id', seriesIds);
    const names = Object.fromEntries((series || []).filter((x) => x.start_date).map((x) => [x.id, x.name]));
    return Object.fromEntries((events || []).filter((e) => names[e.series_id]).map((e) => [e.id, names[e.series_id]]));
  } catch (e) {
    return {};
  }
}

// What the feed list shows. Registrations live in the Playing now strip
// (listPlaying) until their result turns them into a result post. A private
// player's tournament posts have nothing to show, and a result that was
// cleared again isn't a result.
function worthACard(item) {
  if (item.type !== 'tournament_finished') return true;
  return !!item.tournament && item.tournament.outcome !== 'playing';
}

/**
 * One page of the feed with authors, tournaments, like and comment counts —
 * a handful of queries in total instead of 2 extra queries per post.
 * Registrations aren't included: they're in listPlaying.
 * @param {{ limit?: number, before?: string, userIds?: string[] }} opts
 *   before  – the `cursor` of the previous page
 *   userIds – restrict to these authors (defaults to you + your friends)
 * @returns {Promise<{ items: object[], hasMore: boolean, cursor: string|null }>}
 */
export async function listFeed({ limit = 15, before, userIds } = {}) {
  const uid = await getUid();
  const authors = userIds || [uid, ...(await getFriendIds())];
  const items = [];
  let cursor = before || null;
  let hasMore = true;
  // Posts with nothing to show are skipped, so read up to three pages to
  // fill this one.
  for (let round = 0; round < 3 && hasMore && items.length < limit; round += 1) {
    let query = supabase
      .from('activity_feed')
      .select(FEED_COLUMNS)
      .in('user_id', authors)
      .neq('activity_type', 'tournament_added')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (cursor) query = query.lt('created_at', cursor);
    const { data, error } = await query;
    check(error, "Couldn't load the feed.");
    const acts = data || [];
    hasMore = acts.length === limit;
    if (!acts.length) break;
    cursor = acts[acts.length - 1].created_at;
    items.push(...(await hydrate(acts, uid)).filter(worthACard));
  }
  return { items, hasMore, cursor };
}

/**
 * Registrations from you and your friends that are still waiting for a
 * result, for the Playing now strip. lib/feed's splitPlaying groups them.
 */
export async function listPlaying({ userIds } = {}) {
  const uid = await getUid();
  const authors = userIds || [uid, ...(await getFriendIds())];
  const since = new Date(Date.now() - 45 * 86400000).toISOString();
  const { data, error } = await supabase
    .from('activity_feed')
    .select(FEED_COLUMNS)
    .in('user_id', authors)
    .eq('activity_type', 'tournament_added')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(40);
  check(error, "Couldn't load who's playing.");
  if (!data || !data.length) return [];
  return (await hydrate(data, uid)).filter((i) => i.tournament);
}

async function hydrate(acts, uid) {
  const ids = acts.map((a) => a.id);
  const tIds = unique(acts.map((a) => a.tournament_id));
  const [profiles, tRes, likeRes, commentRes] = await Promise.all([
    getProfiles(acts.map((a) => a.user_id)),
    tIds.length ? supabase.from('tournaments').select(tournamentColumns()).in('id', tIds) : { data: [] },
    supabase.from('activity_likes').select('activity_id, user_id').in('activity_id', ids),
    supabase.from('activity_comments').select('activity_id, user_id').in('activity_id', ids),
  ]);
  const rows = tRes.data || [];
  const series = await seriesNames(rows);
  const tournaments = Object.fromEntries(rows.map((t) => [t.id, { ...t, series_name: series[t.catalog_event_id] || null }]));
  const likes = likeRes.data || [];
  const comments = commentRes.data || [];

  const items = acts.map((a) => {
    const profile = profiles[a.user_id] || null;
    const t = a.tournament_id ? tournaments[a.tournament_id] || null : null;
    const visible = a.user_id === uid || sharesResults(profile);
    return {
      id: a.id,
      userId: a.user_id,
      isMine: a.user_id === uid,
      profile,
      type: a.activity_type,
      // Private players' tournament details stay hidden, matching the
      // database rules in migration 002 (row-level security).
      tournament: visible ? t : null,
      showResults: visible,
      metadata: a.metadata || {},
      createdAt: a.created_at,
      likeCount: likes.filter((l) => l.activity_id === a.id).length,
      likedByMe: likes.some((l) => l.activity_id === a.id && l.user_id === uid),
      commentCount: comments.filter((c) => c.activity_id === a.id).length,
      commentedByMe: comments.some((c) => c.activity_id === a.id && c.user_id === uid),
    };
  });
  return items;
}

/** A single post, for links from notifications. */
export async function getActivity(id) {
  const uid = await getUid();
  const { data, error } = await supabase
    .from('activity_feed')
    .select(FEED_COLUMNS)
    .eq('id', id)
    .maybeSingle();
  check(error, "Couldn't load that post.");
  if (!data) throw new NotFoundError('That post was deleted or isn’t visible to you.');
  const [item] = await hydrate([data], uid);
  return item;
}

export async function setLiked(activityId, liked) {
  const uid = await getUid();
  if (liked) {
    const { error } = await supabase.from('activity_likes').insert({ user_id: uid, activity_id: activityId });
    if (error && error.code !== '23505') check(error, "Couldn't like that post.");
  } else {
    const { error } = await supabase.from('activity_likes').delete().eq('user_id', uid).eq('activity_id', activityId);
    check(error, "Couldn't remove your like.");
  }
}

export async function listComments(activityId) {
  const { data, error } = await supabase
    .from('activity_comments')
    .select('id, user_id, content, created_at')
    .eq('activity_id', activityId)
    .order('created_at', { ascending: true });
  check(error, "Couldn't load comments.");
  const profiles = await getProfiles((data || []).map((c) => c.user_id));
  return (data || []).map((c) => ({ ...c, profile: profiles[c.user_id] || null }));
}

export async function addComment(activityId, content) {
  const uid = await getUid();
  const text = String(content || '').trim();
  if (!text) throw new AppError('Write something first.');
  if (text.length > 500) throw new AppError('Keep comments under 500 characters.');
  const { data, error } = await supabase
    .from('activity_comments')
    .insert({ user_id: uid, activity_id: activityId, content: text })
    .select('id, user_id, content, created_at')
    .single();
  check(error, "Couldn't post your comment.");
  const profiles = await getProfiles([uid]);
  return { ...data, profile: profiles[uid] || null };
}

/** Delete your own comment, or any comment on your own post. */
export async function deleteComment(comment, { onMyPost = false } = {}) {
  const uid = await getUid();
  let query = supabase.from('activity_comments').delete().eq('id', comment.id);
  if (!onMyPost || comment.user_id === uid) query = query.eq('user_id', uid);
  const { error } = await query;
  check(error, "Couldn't delete that comment.");
}

export async function deleteActivity(activityId) {
  const uid = await getUid();
  await supabase.from('activity_likes').delete().eq('activity_id', activityId);
  await supabase.from('activity_comments').delete().eq('activity_id', activityId);
  const { error } = await supabase.from('activity_feed').delete().eq('id', activityId).eq('user_id', uid);
  check(error, "Couldn't delete that post.");
}
