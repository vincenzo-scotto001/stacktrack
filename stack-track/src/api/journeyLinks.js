// Keeps a journey event and the tournament logged for it in step, whichever
// side changes. Needs per-event links (journey_tournaments.tournament_id,
// migration 001); without them these do nothing.

import { supabase } from '../supabaseClient';
import { getCaps, check } from './core';
import { createActivity } from './feed';
import { outcomeOf, summarize } from '../lib/stats';

/** Journey event fields that mirror a tournament row. Notes stay the journey's own. */
function eventValuesFrom(t) {
  const outcome = outcomeOf(t);
  return {
    tournament_name: t.tournament_name,
    date: t.date,
    location: t.location || '',
    buy_in: Number(t.buy_in) || 0,
    action_sold: Number(t.action_sold) || 0,
    is_completed: outcome !== 'playing',
    place: outcome === 'playing' ? null : t.place || null,
    winnings: outcome === 'cashed' ? Number(t.winnings) || 0 : 0,
  };
}

/** Recalculate a journey's totals and post once when its last event is played. */
async function recalcJourney(journeyId) {
  const [{ data: journey }, { data: events }] = await Promise.all([
    supabase.from('journeys').select('*').eq('id', journeyId).maybeSingle(),
    supabase.from('journey_tournaments').select('*').eq('journey_id', journeyId),
  ]);
  if (!journey) return;
  const list = events || [];
  const allDone = list.length > 0 && list.every((e) => e.is_completed);
  await supabase
    .from('journeys')
    .update({ total_buy_ins: list.reduce((s, e) => s + (Number(e.buy_in) || 0), 0), is_completed: allDone })
    .eq('id', journeyId);
  if (allDone && !journey.is_completed) {
    try {
      const s = summarize(list);
      await createActivity('journey_completed', null, { journey_name: journey.name, events: list.length, net: Math.round(s.net) });
    } catch (e) {
      // optional
    }
  }
}

/** Link a journey event to the tournament just logged for it and copy the result over. */
export async function linkJourneyEvent(eventId, t) {
  if (!getCaps().journeyLinks || !eventId || !t || !t.id) return;
  const { data, error } = await supabase
    .from('journey_tournaments')
    .update({ ...eventValuesFrom(t), tournament_id: t.id })
    .eq('id', eventId)
    .select()
    .single();
  check(error, 'The tournament is saved, but your journey wasn’t updated. Open the journey to add the result there.');
  await recalcJourney(data.journey_id);
}

/** A linked tournament changed (edited, or marked busted from Home): update its journey event. */
export async function syncJourneyFromTournament(t) {
  if (!getCaps().journeyLinks || !t || !t.id) return;
  const { data: events, error } = await supabase
    .from('journey_tournaments')
    .select('id, journey_id')
    .eq('tournament_id', t.id);
  if (error || !events || !events.length) return;
  for (const e of events) {
    // eslint-disable-next-line no-await-in-loop
    await supabase.from('journey_tournaments').update(eventValuesFrom(t)).eq('id', e.id);
    // eslint-disable-next-line no-await-in-loop
    await recalcJourney(e.journey_id);
  }
}
