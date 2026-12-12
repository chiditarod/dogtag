import { useQuery } from '@tanstack/react-query';
import { heroRace } from '@/features/races/utils';
import { apiFetch } from '@/lib/api-client';
import type { Race } from '@/types/api';

export const racesQueryKey = ['races'] as const;

/** How often the race list refreshes in the last stretch before the headliner opens, and after. */
export const HERO_POLL_MS = 30_000;
/** How often it refreshes while the headliner is further out. */
export const HERO_FAR_POLL_MS = 10 * 60_000;
/** How long before the headliner's opening (by the browser clock) the 30-second polling starts. */
export const HERO_NEAR_MS = 15 * 60_000;

/**
 * Where in each 30-second poll this tab asks, picked once per page load. Without it every tab that
 * was open before the 30-second polling starts would switch to it at the same instant, then poll in
 * step, sending the whole crowd to the server at once every 30 seconds.
 */
const TAB_POLL_OFFSET_MS = Math.floor(Math.random() * HERO_POLL_MS);

/**
 * While the countdown hero is showing, keep asking the server. The hero's own refetch fires at the
 * browser's zero, so a browser clock that runs behind would otherwise keep a visitor on the countdown,
 * with no way to start a team, until their clock caught up. The server decides when a race is open.
 *
 * Every 30 seconds from 15 minutes (plus this tab's `offset`, under 30 seconds) before the opening;
 * before that every 10 minutes (which also picks up a moved opening time), timed so the 30-second
 * polling starts on time. `offset` is for tests.
 */
export function racesRefetchInterval(
  races: Race[] | undefined,
  now = Date.now(),
  offset = TAB_POLL_OFFSET_MS,
): number | false {
  const hero = races && heroRace(races);
  if (!hero) return false;
  const untilNear = Date.parse(hero.registration_open) - HERO_NEAR_MS - offset - now;
  if (!(untilNear > HERO_POLL_MS)) return HERO_POLL_MS;
  return Math.min(untilNear, HERO_FAR_POLL_MS);
}

export function useRaces() {
  return useQuery({
    queryKey: racesQueryKey,
    queryFn: async ({ signal }) => (await apiFetch<{ races: Race[] }>('/races', { signal })).races,
    refetchInterval: (query) => racesRefetchInterval(query.state.data),
  });
}

export function useRace(id: string | number | undefined) {
  return useQuery({
    queryKey: [...racesQueryKey, String(id)],
    queryFn: async () =>
      (await apiFetch<{ race: Race }>(`/races/${id}`)).race,
    enabled: id !== undefined,
  });
}
