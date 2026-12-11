import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { racesQueryKey } from '@/features/races/api/use-races';
import { buildRace } from '@/test/fixtures';
import type { Race } from '@/types/api';
import { useOpeningCountdown } from './use-opening-countdown';

describe('useOpeningCountdown', () => {
  const start = new Date('2026-12-01T12:00:00Z');

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(start);
  });
  afterEach(() => vi.useRealTimers());

  it('keeps a slow answer at the opening instead of cancelling it on every retry', async () => {
    const waiting = buildRace({
      featured: true,
      registration_status: 'not_yet_open',
      open_for_registration: false,
      registration_open: new Date(start.getTime() + 1000).toISOString(),
    });
    const opened = { ...waiting, registration_status: 'open', open_for_registration: true } as Race;

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // A list already on screen, so a refetch is in flight while the page still shows data.
    queryClient.setQueryData(racesQueryKey, [waiting]);
    const answers: ((races: Race[]) => void)[] = [];
    const queryFn = vi.fn(() => new Promise<Race[]>((resolve) => answers.push(resolve)));
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(
      () => {
        const races = useQuery({ queryKey: racesQueryKey, queryFn });
        useOpeningCountdown(waiting);
        return races;
      },
      { wrapper },
    );
    expect(queryFn).toHaveBeenCalledTimes(1);

    // Zero, then the first two retries, all while the server has not answered.
    act(() => {
      vi.advanceTimersByTime(1000 + 5000 + 10_000);
    });
    expect(queryFn).toHaveBeenCalledTimes(1);

    await act(async () => {
      answers[0]([opened]);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.data).toEqual([opened]);
  });
});
