import { useQuery } from '@tanstack/react-query';
import { heroRace } from '@/features/races/utils';
import { apiFetch } from '@/lib/api-client';
import type { Race } from '@/types/api';

export const racesQueryKey = ['races'] as const;

/** How often the race list refreshes while the headliner countdown is showing. */
export const HERO_POLL_MS = 30_000;

/**
 * While the countdown hero is showing, keep asking the server. The hero's own refetch fires at the
 * browser's zero, so a browser clock that runs behind would otherwise keep a visitor on the countdown,
 * with no way to start a team, until their clock caught up. The server decides when a race is open.
 */
export function racesRefetchInterval(races: Race[] | undefined): number | false {
  return races && heroRace(races) ? HERO_POLL_MS : false;
}

export function useRaces() {
  return useQuery({
    queryKey: racesQueryKey,
    queryFn: async () => (await apiFetch<{ races: Race[] }>('/races')).races,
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
