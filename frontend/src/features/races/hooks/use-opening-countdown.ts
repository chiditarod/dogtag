import { useQueryClient } from '@tanstack/react-query';
import { racesQueryKey } from '@/features/races/api/use-races';
import { useCountdown } from '@/features/races/hooks/use-countdown';
import type { Race } from '@/types/api';

/**
 * Countdown to when a race opens for registration. At zero it refetches the race list, and keeps
 * doing so until the server says the race is open (see `useCountdown`).
 *
 * `cancelRefetch: false` joins a request already in flight instead of cancelling it. At the
 * opening the server is at its slowest: cancelling would throw away every answer slower than the
 * retry, so the page would never learn that the race opened.
 */
export function useOpeningCountdown(race: Race) {
  const queryClient = useQueryClient();
  return useCountdown(race.registration_open, {
    onZero: () => void queryClient.invalidateQueries({ queryKey: racesQueryKey }, { cancelRefetch: false }),
  });
}
