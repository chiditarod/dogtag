import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { racesQueryKey } from '@/features/races/api/use-races';
import { FIRST_CALL_JITTER_MS } from '@/features/races/hooks/use-countdown';
import { buildRace } from '@/test/fixtures';
import { CountdownChip, compactCountdown, spokenCountdown } from './countdown-chip';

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

describe('spokenCountdown', () => {
  it('says the same units as the chip in whole words', () => {
    expect(spokenCountdown({ days: 58, hours: 2, minutes: 12, seconds: 40 })).toBe('58 days, 2 hours, 12 minutes');
    expect(spokenCountdown({ days: 0, hours: 5, minutes: 12, seconds: 9 })).toBe('5 hours, 12 minutes, 9 seconds');
    expect(spokenCountdown({ days: 0, hours: 0, minutes: 0, seconds: 0 })).toBe('0 minutes, 0 seconds');
  });

  it('uses the singular for one', () => {
    expect(spokenCountdown({ days: 1, hours: 1, minutes: 1, seconds: 1 })).toBe('1 day, 1 hour, 1 minute');
    expect(spokenCountdown({ days: 0, hours: 0, minutes: 1, seconds: 1 })).toBe('1 minute, 1 second');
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
    expect(screen.getByRole('timer')).toHaveTextContent('58d 2h 12m to go');
    expect(screen.getByRole('timer', { name: '58 days, 2 hours, 12 minutes to go' })).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByRole('timer')).toHaveTextContent('58d 2h 11m to go');
  });

  it('asks the server again at zero and never goes negative', () => {
    const { invalidate } = renderChip('2026-12-01T12:00:02Z');

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    act(() => {
      vi.advanceTimersByTime(FIRST_CALL_JITTER_MS);
    });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: racesQueryKey }, { cancelRefetch: false });
    expect(screen.getByRole('timer')).toHaveTextContent('0m 0s to go');
  });
});
