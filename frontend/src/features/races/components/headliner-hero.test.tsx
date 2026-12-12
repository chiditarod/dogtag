import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { racesQueryKey } from '@/features/races/api/use-races';
import { FIRST_CALL_JITTER_MS } from '@/features/races/hooks/use-countdown';
import { t } from '@/locales/en';
import { buildRace, buildTeam } from '@/test/fixtures';
import type { Team } from '@/types/api';
import { HeadlinerHero } from './headliner-hero';

function renderHero(registrationOpen: string, teams: Team[] = []) {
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
      <MemoryRouter>
        <HeadlinerHero race={race} teams={teams} />
      </MemoryRouter>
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
    // The latest a tab asks: FIRST_CALL_JITTER_MS after zero, then the first retry 25% late.
    const random = vi.spyOn(Math, 'random').mockReturnValue(1);
    const { invalidate } = renderHero('2026-12-01T12:00:03Z');
    expect(invalidate).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(within(screen.getByRole('timer')).getAllByText('00')).toHaveLength(4);
    expect(screen.getByText(t('races.headliner.checking'))).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(FIRST_CALL_JITTER_MS);
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: racesQueryKey }, { cancelRefetch: false });

    act(() => {
      vi.advanceTimersByTime(6250);
    });
    expect(invalidate).toHaveBeenCalledTimes(2);
    random.mockRestore();
  });

  it("stands in for the race's tile: the viewer's teams and who's registered", () => {
    renderHero('2026-12-13T16:31:09Z', [buildTeam({ id: 7, name: 'Early Birds' })]);
    const hero = screen.getByRole('region', { name: 'CHIditarod 2027' });

    expect(within(hero).getByRole('link', { name: /Early Birds/ })).toHaveAttribute('href', '/teams/7');
    expect(within(hero).getByRole('link', { name: t('races.whoRegistered') })).toHaveAttribute(
      'href',
      `/races/${buildRace().id}/registrations`,
    );
  });

  it('shows no team list for a viewer with no team in the race', () => {
    renderHero('2026-12-13T16:31:09Z');
    expect(screen.queryByText(t('races.yourTeams'))).toBeNull();
  });
});
