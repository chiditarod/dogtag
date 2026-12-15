import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import type { RaceProgress } from './types';
import { staffRaceKey } from './use-staff-races';

/** Under the race's key, so every race write that invalidates the race refreshes the pace too. */
export function useRaceProgress(raceId: string | number | undefined) {
  return useQuery({
    queryKey: [...staffRaceKey(raceId ?? ''), 'progress'] as const,
    queryFn: async () => (await apiFetch<{ progress: RaceProgress }>(`/staff/races/${raceId}/progress`)).progress,
    enabled: raceId !== undefined,
  });
}
