import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { racesQueryKey } from '@/features/races/api/use-races';
import { buildRace } from '@/test/fixtures';
import { CountdownChip, compactCountdown } from './countdown-chip';

describe('compactCountdown', () => {
  it('shows days, hours and minutes over a day', () => {
    expect(compactCountdown({ days: 58, hours: 2, minutes: 12, seconds: 40 })).toBe('58d 2h 12m');
  });

  it('shows hours, minutes and seconds under a day', () => {
    expect(compactCountdown({ days: 0, hours: 5, minutes: 12, seconds: 9 })).toBe('5h 12m 9s');
  });

  it('shows minutes and seconds under an hour', () => {
    expect(compactCountdown({ days: 0, hours: 0, minutes: 12, seconds: 9 })).toBe('12m 9s');
  });
});

describe('CountdownChip', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  function renderChip(registrationOpen: string) {
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const race = buildRace({ registration_open: registrationOpen, registration_status: 'not_yet_open' });
    render(
      <QueryClientProvider client={queryClient}>
        <CountdownChip race={race} />
      </QueryClientProvider>,
    );
    return { invalidate };
  }

  it('counts down to when registration opens and ticks', () => {
    renderChip('2027-01-28T14:12:00Z');
    expect(screen.getByRole('timer')).toHaveTextContent('Opens in 58d 2h 12m');

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByRole('timer')).toHaveTextContent('Opens in 58d 2h 11m');
  });

  it('asks the server again at zero and never goes negative', () => {
    const { invalidate } = renderChip('2026-12-01T12:00:02Z');

    act(() => {
      vi.advanceTimersByTime(2000);
    });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: racesQueryKey });
    expect(screen.getByRole('timer')).toHaveTextContent('Opens in 0m 0s');
  });
});
