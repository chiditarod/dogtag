import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/locales/en';
import { buildRace, user } from '@/test/fixtures';
import { renderApp } from '@/test/render-app';
import { server } from '@/test/server';

function mockRaces(...races: ReturnType<typeof buildRace>[]) {
  server.use(
    http.get('/api/v1/me', () => HttpResponse.json({ user })),
    http.get('/api/v1/races', () => HttpResponse.json({ races })),
  );
}

function mockPasses(race_id: number, available: number, reserved: { team_id: number; team_name: string }[] = []) {
  server.use(
    http.get('/api/v1/me', () =>
      HttpResponse.json({ user: { ...user, bonus_passes: [{ race_id, available, reserved }] } }),
    ),
  );
}

afterEach(() => vi.useRealTimers());

describe('RaceList', () => {
  it('shows an open race with date, close date and a start button', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T12:00:00Z') });
    mockRaces(buildRace());
    renderApp('/');
    const card = (await screen.findByText('CHIditarod 2027')).closest('li')!;
    expect(within(card).getByText('Sat, Mar 6, 2027')).toBeInTheDocument();
    expect(
      within(card).getByText('Registration closes Fri, Feb 19, 2027'),
    ).toBeInTheDocument();
    expect(within(card).getByText(t('races.open'))).toBeInTheDocument();
    expect(
      within(card).getByRole('link', { name: t('races.start') }),
    ).toHaveAttribute('href', '/register/races/1/teams/new');
  });

  it('shows a status from an old cached payload as Closed', async () => {
    mockRaces(buildRace({ registration_status: 'waitlist' as never }));
    renderApp('/');
    const card = (await screen.findByText('CHIditarod 2027')).closest('li')!;
    expect(within(card).getByText(t('races.closed'))).toBeInTheDocument();
  });

  it("shows dates in the race's own time zone", async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T12:00:00Z') });
    mockRaces(
      buildRace({
        time_zone: 'America/Los_Angeles',
        // 00:00 Mar 6 in Chicago, still Mar 5 in Los Angeles.
        race_datetime: '2027-03-06T06:00:00.000Z',
        // Midnight Feb 15 in Los Angeles: a deadline, so shown as Feb 14.
        registration_close: '2027-02-15T08:00:00.000Z',
      }),
    );
    renderApp('/');
    const card = (await screen.findByText('CHIditarod 2027')).closest('li')!;
    expect(within(card).getByText('Fri, Mar 5, 2027')).toBeInTheDocument();
    expect(
      within(card).getByText('Registration closes Sun, Feb 14, 2027'),
    ).toBeInTheDocument();
  });

  it("links each tile to its Who's registered page", async () => {
    mockRaces(
      buildRace({ id: 3 }),
      buildRace({ id: 4, name: 'Other', open_for_registration: false, registration_status: 'closed' }),
    );
    renderApp('/');
    await screen.findByText('CHIditarod 2027');
    const links = screen.getAllByRole('link', { name: t('races.whoRegistered') });
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/register/races/3/registrations',
      '/register/races/4/registrations',
    ]);
  });

  it("hides the Who's registered link on a race that has not opened", async () => {
    mockRaces(
      buildRace({ id: 3, name: 'Opens Later', open_for_registration: false, registration_status: 'not_yet_open' }),
      buildRace({ id: 4, name: 'Open Now' }),
    );
    renderApp('/');
    await screen.findByText('Opens Later');
    const links = screen.getAllByRole('link', { name: t('races.whoRegistered') });
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/register/races/4/registrations']);
  });

  it('shows a closed race with the closed badge and no start button', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-03-01T12:00:00Z') });
    mockRaces(buildRace({ open_for_registration: false, registration_status: 'closed' }));
    renderApp('/');
    expect(await screen.findByText(t('races.closed'))).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: t('races.start') })).toBeNull();
  });

  it('does not show an Opens date for a closed race whose registration is over', async () => {
    mockRaces(
      buildRace({
        open_for_registration: false,
        registration_status: 'closed',
        // Even with an opening date in the future, the server status decides.
        registration_open: '2099-01-01T06:00:00.000Z',
      }),
    );
    renderApp('/');
    expect(await screen.findByText(t('races.closed'))).toBeInTheDocument();
    expect(screen.queryByText(/^Opens/)).toBeNull();
  });

  it('shows the Full badge and no start link for a full race', async () => {
    mockRaces(buildRace({ full: true, registration_status: 'full' }));
    renderApp('/');
    expect(await screen.findByText(t('races.full'))).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: t('races.start') })).toBeNull();
    expect(screen.queryByText(t('races.open'))).toBeNull();
  });

  it('shows when registration opens for a race that has not opened yet', async () => {
    mockRaces(
      buildRace({ open_for_registration: false, registration_status: 'not_yet_open' }),
    );
    renderApp('/');
    expect(await screen.findByText('Opens Tue, Dec 1, 2026')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: t('races.start') })).toBeNull();
  });

  it('decides "not yet open" from the server status, not the browser clock', async () => {
    // The browser clock says registration opened long ago; the server says it has not.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2030-01-01T12:00:00Z') });
    mockRaces(
      buildRace({ open_for_registration: false, registration_status: 'not_yet_open' }),
    );
    renderApp('/');
    expect(await screen.findByText('Opens Tue, Dec 1, 2026')).toBeInTheDocument();
  });

  it('renders races in the order the server sends them', async () => {
    mockRaces(
      buildRace({ id: 3, name: 'Third by date' }),
      buildRace({ id: 1, name: 'First by date' }),
      buildRace({ id: 2, name: 'Second by date' }),
    );
    renderApp('/');
    await screen.findByText('Third by date');
    expect(
      within(screen.getByText('Third by date').closest('ul')!)
        .getAllByRole('heading', { level: 2 })
        .map((h) => h.textContent),
    ).toEqual(['Third by date', 'First by date', 'Second by date']);
  });

  describe('headliner', () => {
    const upcoming = (overrides = {}) =>
      buildRace({
        open_for_registration: false,
        registration_status: 'not_yet_open',
        registration_open: '2099-01-01T15:00:00.000Z',
        ...overrides,
      });

    it('shows the hero for a featured race that has not opened, and leaves it out of the list', async () => {
      mockRaces(
        buildRace({ id: 1, name: 'Open one' }),
        upcoming({ id: 2, name: 'The Headliner', featured: true }),
      );
      renderApp('/');

      expect(await screen.findByRole('heading', { name: 'The Headliner', level: 2 })).toBeInTheDocument();
      expect(screen.getByRole('timer', { name: t('races.headliner.timerLabel') })).toBeInTheDocument();
      const list = screen.getByText('Open one').closest('ul')!;
      expect(within(list).queryByText('The Headliner')).toBeNull();
    });

    it('shows no empty message and no list heading when the hero is the only race', async () => {
      mockRaces(upcoming({ name: 'The Headliner', featured: true }));
      renderApp('/');

      await screen.findByRole('heading', { name: 'The Headliner', level: 2 });
      expect(screen.queryByText(t('races.empty'))).toBeNull();
      expect(screen.queryByRole('heading', { name: t('races.heading') })).toBeNull();
    });

    it('asks the server again every 30 seconds in the last stretch before the headliner opens', async () => {
      const now = new Date('2026-12-01T12:00:00Z');
      vi.useFakeTimers({ now, shouldAdvanceTime: true });
      let requests = 0;
      server.use(
        http.get('/api/v1/me', () => HttpResponse.json({ user })),
        http.get('/api/v1/races', () => {
          requests += 1;
          // Five minutes out: inside the 30-second polling window.
          return HttpResponse.json({
            races: [
              upcoming({ id: 2, name: 'The Headliner', featured: true, registration_open: '2026-12-01T12:05:00Z' }),
              buildRace({ id: 1, name: 'Open one' }),
            ],
          });
        }),
      );
      renderApp('/');
      await screen.findByText('Open one');
      expect(requests).toBe(1);

      await vi.advanceTimersByTimeAsync(30_000);
      await waitFor(() => expect(requests).toBe(2));
      await vi.advanceTimersByTimeAsync(1000);
      expect(requests).toBe(2);
    });

    it('gives other not-yet-open races a countdown chip instead of a Closed badge', async () => {
      mockRaces(upcoming({ id: 3, name: 'Later race' }));
      renderApp('/');

      const card = (await screen.findByText('Later race')).closest('li')!;
      expect(within(card).getByRole('timer')).toHaveTextContent(/to go$/);
      expect(within(card).getByText(/^Opens /)).toBeInTheDocument();
      expect(within(card).queryByText(t('races.closed'))).toBeNull();
      expect(screen.queryByRole('timer', { name: t('races.headliner.timerLabel') })).toBeNull();
    });

    it('shows a full headliner banner with the Full badge and no Start link', async () => {
      mockRaces(buildRace({ id: 2, name: 'The Headliner', featured: true, full: true, registration_status: 'full' }));
      renderApp('/');

      const banner = await screen.findByRole('region', { name: 'The Headliner' });
      expect(within(banner).getByText(t('races.full'))).toBeInTheDocument();
      expect(within(banner).queryByRole('link', { name: t('races.start') })).toBeNull();
    });

    it('shows an open headliner as a banner above the list, with no label, no countdown and no tile', async () => {
      mockRaces(
        buildRace({ id: 2, name: 'The Headliner', featured: true }),
        buildRace({ id: 1, name: 'Other race' }),
      );
      renderApp('/');

      const banner = await screen.findByRole('region', { name: 'The Headliner' });
      expect(within(banner).getByText(t('races.open'))).toBeInTheDocument();
      expect(within(banner).getByRole('link', { name: t('races.start') })).toHaveAttribute('href', '/register/races/2/teams/new');
      expect(within(banner).getByRole('link', { name: t('races.whoRegistered') })).toBeInTheDocument();
      expect(screen.queryByText(t('races.headliner.badge'))).toBeNull();
      expect(screen.queryByRole('timer')).toBeNull();
      const list = screen.getByText('Other race').closest('ul')!;
      expect(within(list).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Other race']);
      expect(screen.getByRole('heading', { name: t('races.otherHeading') })).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: t('races.heading') })).toBeNull();
    });

    it('shows the banner alone, with no list heading, when the headliner is the only race', async () => {
      mockRaces(buildRace({ name: 'The Headliner', featured: true }));
      renderApp('/');

      await screen.findByRole('region', { name: 'The Headliner' });
      expect(screen.queryByRole('heading', { name: t('races.otherHeading') })).toBeNull();
      expect(screen.queryByRole('heading', { name: t('races.heading') })).toBeNull();
      expect(screen.queryByText(t('races.empty'))).toBeNull();
    });

    it('keeps the banner for a closed headliner, without a start link', async () => {
      mockRaces(
        buildRace({
          name: 'The Headliner',
          featured: true,
          open_for_registration: false,
          registration_status: 'closed',
        }),
        buildRace({ id: 5, name: 'Other race' }),
      );
      renderApp('/');

      const banner = await screen.findByRole('region', { name: 'The Headliner' });
      expect(within(banner).getByText(t('races.closed'))).toBeInTheDocument();
      expect(within(banner).queryByRole('link', { name: t('races.start') })).toBeNull();
    });

    it('shows no hero and no badge when no race is featured', async () => {
      mockRaces(upcoming({ name: 'Plain upcoming' }));
      renderApp('/');

      await screen.findByText('Plain upcoming');
      expect(screen.queryByText(t('races.headliner.badge'))).toBeNull();
      expect(screen.queryByRole('timer', { name: t('races.headliner.timerLabel') })).toBeNull();
    });
  });

  it('shows an error with a retry button', async () => {
    let calls = 0;
    server.use(
      http.get('/api/v1/me', () => HttpResponse.json({ user })),
      http.get('/api/v1/races', () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json({ error: 'server_error', errors: {} }, { status: 500 })
          : HttpResponse.json({ races: [buildRace()] });
      }),
    );
    renderApp('/');
    expect(await screen.findByRole('alert')).toHaveTextContent(t('common.genericError'));
    await userEvent.click(screen.getByRole('button', { name: t('common.retry') }));
    expect(await screen.findByText('CHIditarod 2027')).toBeInTheDocument();
  });

  describe('Super Bonus Pass', () => {
    const full = () => buildRace({ registration_status: 'full', open_for_registration: false, full: true });

    it('offers a pass holder a team on a full race', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T12:00:00Z') });
      mockRaces(full());
      mockPasses(1, 1);
      renderApp('/');
      const card = (await screen.findByText('CHIditarod 2027')).closest('li')!;
      expect(await within(card).findByLabelText('1 Super Bonus Pass for this race')).toBeInTheDocument();
      expect(within(card).getByRole('link', { name: t('bonusPass.start') })).toHaveAttribute(
        'href',
        '/register/races/1/teams/new',
      );
    });

    it('offers it on a closed race until final edits close, not after', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-02-25T12:00:00Z') });
      mockRaces(buildRace({ registration_status: 'closed', open_for_registration: false, final_edits_close: '2027-02-28T05:59:00Z' }));
      mockPasses(1, 1);
      renderApp('/');
      const card = (await screen.findByText('CHIditarod 2027')).closest('li')!;
      expect(await within(card).findByRole('link', { name: t('bonusPass.start') })).toBeInTheDocument();
    });

    it('shows neither the ticket nor the link with no passes', async () => {
      mockRaces(full());
      mockPasses(1, 0);
      renderApp('/');
      const card = (await screen.findByText('CHIditarod 2027')).closest('li')!;
      await waitFor(() => expect(within(card).queryByRole('link', { name: t('bonusPass.start') })).toBeNull());
      expect(within(card).queryByText(/SUPER BONUS PASS/)).toBeNull();
    });

    it('keeps the ordinary start link on an open race and still shows the ticket', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T12:00:00Z') });
      mockRaces(buildRace());
      mockPasses(1, 2);
      renderApp('/');
      const card = (await screen.findByText('CHIditarod 2027')).closest('li')!;
      expect(await within(card).findByLabelText('2 Super Bonus Passes for this race')).toBeInTheDocument();
      expect(within(card).getByRole('link', { name: t('races.start') })).toBeInTheDocument();
      expect(within(card).queryByRole('link', { name: t('bonusPass.start') })).toBeNull();
    });

    it('shows the in-use ticket when the only pass is reserved for a team, with no start link', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T12:00:00Z') });
      mockRaces(full());
      mockPasses(1, 0, [{ team_id: 7, team_name: 'Pass Team' }]);
      renderApp('/');
      const card = (await screen.findByText('CHIditarod 2027')).closest('li')!;
      expect(await within(card).findByLabelText(t('bonusPass.inUse'))).toBeInTheDocument();
      expect(within(card).queryByRole('link', { name: t('bonusPass.start') })).toBeNull();
    });

    it('shows no ticket and no error when logged out', async () => {
      mockRaces(full());
      server.use(http.get('/api/v1/me', () => HttpResponse.json({ error: 'x', errors: {} }, { status: 401 })));
      renderApp('/');
      const card = (await screen.findByText('CHIditarod 2027')).closest('li')!;
      expect(within(card).queryByText(/SUPER BONUS PASS/)).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });
});
