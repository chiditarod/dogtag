import { useQueryClient } from '@tanstack/react-query';
import { racesQueryKey } from '@/features/races/api/use-races';
import { useCountdown } from '@/features/races/hooks/use-countdown';
import type { Race } from '@/types/api';

/**
 * Countdown to when a race opens for registration. At zero it refetches the race list, and keeps
 * doing so every few seconds until the server says the race is open (see `useCountdown`).
 */
export function useOpeningCountdown(race: Race) {
  const queryClient = useQueryClient();
  return useCountdown(race.registration_open, {
    onZero: () => void queryClient.invalidateQueries({ queryKey: racesQueryKey }),
  });
}
