import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { racesQueryKey } from '@/features/races/api/use-races';
import { t } from '@/locales/en';
import { buildRace } from '@/test/fixtures';
import { HeadlinerHero } from './headliner-hero';

function renderHero(registrationOpen: string) {
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const race = buildRace({
    name: 'CHIditarod 2027',
    registration_open: registrationOpen,
    registration_status: 'not_yet_open',
    featured: true,
    open_for_registration: false,
  });
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <HeadlinerHero race={race} />
    </QueryClientProvider>,
  );
  return { ...utils, invalidate };
}

describe('HeadlinerHero', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('names the race, says when it opens in the race zone and counts four units in stars', () => {
    // 12 days 4 hours 31 minutes 9 seconds from now: 2026-12-13T16:31:09Z.
    renderHero('2026-12-13T16:31:09Z');

    expect(screen.getByRole('heading', { name: 'CHIditarod 2027' })).toBeInTheDocument();
    expect(screen.getByText('Registration opens Sun, Dec 13, 10:31 AM CST')).toBeInTheDocument();
    const timer = screen.getByRole('timer');
    for (const [value, label] of [['12', 'days'], ['04', 'hours'], ['31', 'minutes'], ['09', 'seconds']]) {
      expect(within(timer).getByText(value)).toBeInTheDocument();
      expect(within(timer).getByText(label)).toBeInTheDocument();
    }
  });

  it('ticks the seconds', () => {
    renderHero('2026-12-13T16:31:09Z');
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(within(screen.getByRole('timer')).getByText('08')).toBeInTheDocument();
  });

  it('decorates with the logo (empty alt)', () => {
    const { container } = renderHero('2026-12-13T16:31:09Z');
    expect(container.querySelector('img')).toHaveAttribute('alt', '');
  });

  it('shows zeros, never negative numbers, and asks the server again once the time is up', () => {
    const { invalidate } = renderHero('2026-12-01T12:00:03Z');
    expect(invalidate).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: racesQueryKey });
    expect(within(screen.getByRole('timer')).getAllByText('00')).toHaveLength(4);

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(invalidate).toHaveBeenCalledTimes(2);
    expect(screen.getByText(t('races.headliner.checking'))).toBeInTheDocument();
  });
});
