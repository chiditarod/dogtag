import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { meQueryKey, type User } from '@/features/auth/api/use-me';
import { TOUR_OFF_KEY } from '@/features/tour/storage';
import { queryConfig } from '@/lib/react-query';
import { server } from '@/test/server';
import { CartographerShellRoute } from '../routes/cartographer-shell-route';
import { makeJob, makeRace, makeStats } from '../test-fixtures';
import type { CartographerRace, CartographerStats } from '../types';
import { cartographerTourStorage } from '../utils/cartographer-tour';
import { CartographerDashboard } from './cartographer-dashboard';

const ME: User = {
  id: 42,
  first_name: 'Carto',
  last_name: 'Grapher',
  email: 'carto@example.com',
  phone: null,
  roles: ['cartographer'],
};

function newClient(me: User | null = ME) {
  const qc = new QueryClient({ defaultOptions: queryConfig });
  if (me) qc.setQueryData(meQueryKey, me);
  return qc;
}

function renderDashboard(qc = newClient()) {
  const view = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <CartographerDashboard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { qc, view };
}

function renderShell(initialPath: string, qc = newClient()) {
  const router = createMemoryRouter(
    [{ path: '/staff/cartographer/*', element: <CartographerShellRoute /> }],
    { initialEntries: [initialPath] },
  );
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

function mockData(stats: CartographerStats = makeStats({ ungeocoded_locations: 0 }), races: CartographerRace[] = [makeRace()]) {
  server.use(
    http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
    http.get('/api/v1/staff/cartographer/stats', () => HttpResponse.json(stats)),
    http.get('/api/v1/staff/cartographer/races', () => HttpResponse.json({ races })),
  );
}

const hero = () => document.querySelector<HTMLElement>('[data-tour="cartographer-next-step"]')!;

describe('CartographerDashboard', () => {
  it('renders the workflow bar, next step, stat strip and races card in order, without the old data preparation tools', async () => {
    mockData(
      makeStats({ locations: 12, ungeocoded_locations: 0, legs: 99 }),
      [
        makeRace({ active_plan_selected_routes: 6, active_plan_complete_routes: 20, active_plan_assigned_teams: 40 }),
        makeRace({
          id: 2,
          name: 'Archival Race',
          race_datetime: null,
          max_teams: null,
          finalized_team_count: 10,
          team_count: 12,
          route_plan_count: 0,
          active_route_plan_id: null,
          active_plan_name: null,
        }),
      ],
    );
    renderDashboard();

    expect(await screen.findByText('Archival Race')).toBeInTheDocument();
    const order = [...document.querySelectorAll('[data-tour]')].map((el) => el.getAttribute('data-tour'));
    expect(order).toEqual([
      'cartographer-workflow',
      'cartographer-next-step',
      'cartographer-stats',
      'cartographer-races',
    ]);

    // No standalone Data preparation card, Legs/Ungeocoded stats or global legs dialog.
    expect(screen.queryByText('Data preparation')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Generate missing legs' })).not.toBeInTheDocument();
    expect(screen.queryByText('Legs')).not.toBeInTheDocument();
    expect(screen.queryByText('Ungeocoded')).not.toBeInTheDocument();
    // No geocode banner when every venue has coordinates.
    expect(screen.queryByText(/venue\(s\) need coordinates/)).not.toBeInTheDocument();

    const strip = screen.getByRole('navigation', { name: 'Cartographer at a glance' });
    expect(strip).toHaveClass('grid-cols-1', 'sm:grid-cols-3');
    const stats = within(strip).getAllByRole('link');
    expect(stats.map((link) => link.getAttribute('href'))).toEqual([
      '/staff/cartographer/locations',
      '/staff/cartographer/plans/10?tab=routes',
      '/staff/cartographer/plans/10/teams',
    ]);
    expect(stats[0]).toHaveTextContent('Venues12');
    expect(stats[1]).toHaveTextContent('6 selected of 20 complete');
    expect(stats[2]).toHaveTextContent('40 of 95 finalized teams');

    const racesCard = document.querySelector<HTMLElement>('[data-tour="cartographer-races"]')!;
    const rows = within(racesCard).getAllByRole('listitem');
    expect(within(rows[0]).getByText('Active: Main Plan')).toBeInTheDocument();
    expect(within(rows[0]).getByText('95 finalized of 120 teams')).toBeInTheDocument();
    expect(within(rows[0]).getByRole('link', { name: 'Active plan' })).toHaveAttribute('href', '/staff/cartographer/plans/10');
    expect(within(rows[0]).getByRole('link', { name: 'Team board' })).toHaveAttribute('href', '/staff/cartographer/plans/10/teams');
    expect(within(rows[0]).getByRole('link', { name: 'All plans' })).toHaveAttribute('href', '/staff/cartographer/plans?race_id=1');
    expect(within(rows[1]).getByText('No active plan')).toBeInTheDocument();
    expect(within(rows[1]).getByText(/No date set/)).toBeInTheDocument();
    expect(within(rows[1]).getByText(/No limit/)).toBeInTheDocument();
    expect(within(rows[1]).queryByRole('link', { name: 'Team board' })).not.toBeInTheDocument();
    expect(within(rows[1]).getByRole('link', { name: 'New plan' })).toHaveAttribute('href', '/staff/cartographer/plans/new?race_id=2');

    // The hero is navy in both themes and ringed in dark mode.
    expect(hero()).toHaveClass('bg-[#12202f]', 'text-[#e7eef5]', 'dark:ring-1', 'dark:ring-flag');
    expect(within(hero()).getByText('Recommended next step')).toBeInTheDocument();
  });

  it.each([
    ['addVenues', makeStats({ locations: 0, ungeocoded_locations: 0 }), [makeRace()], 'Add your venues', 'Add venues', '/staff/cartographer/locations/new'],
    ['noRace', makeStats({ ungeocoded_locations: 0 }), [], 'Set up a race in Dogtag', 'Open staff races', '/staff/races'],
    ['createPlan', makeStats({ ungeocoded_locations: 0 }), [makeRace({ active_route_plan_id: null, route_plan_count: 0 })], 'Create a route plan for CHIditarod XXII', 'Create route plan', '/staff/cartographer/plans/new?race_id=1'],
    ['generateRoutes', makeStats({ ungeocoded_locations: 0 }), [makeRace({ active_plan_complete_routes: 0 })], 'Generate routes', 'Generate routes', '/staff/cartographer/plans/10?tab=routes'],
    ['selectRoutes', makeStats({ ungeocoded_locations: 0 }), [makeRace()], 'Select balanced routes', 'Select routes', '/staff/cartographer/plans/10?tab=routes'],
    ['assignTeams', makeStats({ ungeocoded_locations: 0 }), [makeRace({ active_plan_selected_routes: 4 })], 'Assign teams & bibs', 'Open team board', '/staff/cartographer/plans/10/teams'],
    ['printPackets', makeStats({ ungeocoded_locations: 0 }), [makeRace({ active_plan_selected_routes: 4, active_plan_assigned_teams: 95 })], 'Generate print packets', 'Generate print packets', '/staff/cartographer/plans/10?tab=exports'],
    ['ready', makeStats({ ungeocoded_locations: 0 }), [makeRace({ active_plan_selected_routes: 4, active_plan_assigned_teams: 95, has_exports: true })], 'Main Plan is ready', 'Review ready plan', '/staff/cartographer/plans/10'],
  ] as const)('recommends %s', async (kind, stats, races, title, cta, href) => {
    mockData(stats, [...races]);
    renderDashboard();
    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
    expect(hero()).toHaveAttribute('data-step', kind);
    expect(within(hero()).getByRole('link', { name: cta })).toHaveAttribute('href', href);
  });

  it('shows the geocode banner and next step for venues missing coordinates, and runs the geocode job', async () => {
    let geocoded = false;
    mockData();
    server.use(
      http.get('/api/v1/staff/cartographer/stats', () =>
        HttpResponse.json(makeStats({ ungeocoded_locations: geocoded ? 0 : 2 })),
      ),
      http.post('/api/v1/staff/cartographer/operations/geocode', () => {
        geocoded = true;
        return HttpResponse.json(makeJob({ id: 9, status: 'completed', progress: 2, total: 2, percent_complete: 100, message: 'Geocoded 2 locations' }), { status: 202 });
      }),
      http.get('/api/v1/staff/cartographer/jobs/9', () =>
        HttpResponse.json(makeJob({ id: 9, status: 'completed', progress: 2, total: 2, percent_complete: 100, message: 'Geocoded 2 locations' })),
      ),
    );
    renderDashboard();

    expect(await screen.findByText('2 venue(s) need coordinates')).toBeInTheDocument();
    expect(hero()).toHaveAttribute('data-step', 'geocode');
    expect(within(hero()).getByRole('button', { name: 'Geocode venues' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Geocode missing' }));
    expect(await screen.findByText('Geocoded 2 locations')).toBeInTheDocument();

    // The completed job refetches stats: nothing is left to geocode, so the banner
    // reports that instead of "0 venue(s)" and offers no button that would 422.
    expect(await screen.findByText('Every venue has coordinates.')).toBeInTheDocument();
    expect(screen.queryByText(/venue\(s\) need coordinates/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Geocode missing' })).not.toBeInTheDocument();
    expect(hero()).not.toHaveAttribute('data-step', 'geocode');
  });

  it('attaches to the running job on 409 and shows the server error on 422', async () => {
    let attempt = 0;
    mockData(makeStats({ ungeocoded_locations: 1 }));
    server.use(
      http.post('/api/v1/staff/cartographer/operations/geocode', () => {
        attempt += 1;
        return attempt === 1
          ? HttpResponse.json({ error: 'No locations need geocoding' }, { status: 422 })
          : HttpResponse.json({ error: 'Already running', code: 'job_already_running', active_job_id: 12 }, { status: 409 });
      }),
      http.get('/api/v1/staff/cartographer/jobs/12', () =>
        HttpResponse.json(makeJob({ id: 12, status: 'completed', message: 'Geocode done' })),
      ),
    );
    renderDashboard();

    await userEvent.click(await screen.findByRole('button', { name: 'Geocode missing' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No locations need geocoding');

    await userEvent.click(within(hero()).getByRole('button', { name: 'Geocode venues' }));
    expect(await screen.findByText('A job is already running. Showing its progress.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Geocode done')).toBeInTheDocument());
  });

  it('shows the banner for an active geocode job resumed on mount even with nothing left to geocode', async () => {
    mockData(makeStats({ ungeocoded_locations: 0 }));
    server.use(
      http.get('/api/v1/staff/cartographer/jobs', () =>
        HttpResponse.json({ jobs: [makeJob({ id: 77, job_type: 'geocode_locations', status: 'running', message: 'Resumed geocode job' })] }),
      ),
      http.get('/api/v1/staff/cartographer/jobs/77', () =>
        HttpResponse.json(makeJob({ id: 77, status: 'completed', progress: 2, total: 2, percent_complete: 100, message: 'Resumed geocode finished' })),
      ),
    );
    renderDashboard();
    expect(await screen.findByText('Resumed geocode finished')).toBeInTheDocument();
    expect(screen.getByText('Every venue has coordinates.')).toBeInTheDocument();
    expect(screen.queryByText(/venue\(s\) need coordinates/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Geocode missing' })).not.toBeInTheDocument();
  });

  it('says geocoding is under way, with no Geocode missing button, while a job runs with nothing counted as missing', async () => {
    mockData(makeStats({ ungeocoded_locations: 0 }));
    server.use(
      http.get('/api/v1/staff/cartographer/jobs', () =>
        HttpResponse.json({ jobs: [makeJob({ id: 78, job_type: 'geocode_locations', status: 'running' })] }),
      ),
      http.get('/api/v1/staff/cartographer/jobs/78', () =>
        HttpResponse.json(makeJob({ id: 78, status: 'running', message: 'Geocoding Cobra Lounge' })),
      ),
    );
    renderDashboard();
    expect(await screen.findByText('Geocoding venues…')).toBeInTheDocument();
    expect(screen.getByText('Geocoding Cobra Lounge')).toBeInTheDocument();
    expect(screen.queryByText(/venue\(s\) need coordinates/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Geocode missing' })).not.toBeInTheDocument();
  });

  it('renders the error state when a query fails', async () => {
    server.use(
      http.get('/api/v1/staff/cartographer/stats', () => HttpResponse.json({ error: 'boom' }, { status: 500 })),
      http.get('/api/v1/staff/cartographer/races', () => HttpResponse.json({ races: [] })),
    );
    renderDashboard();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  describe('guided tour', () => {
    it('auto-starts once on the first visit after the data loads, then stays closed', async () => {
      localStorage.removeItem(TOUR_OFF_KEY);
      mockData();
      const { view } = renderDashboard();

      const dialog = await screen.findByRole('dialog', { name: 'Four stars to race day' });
      expect(dialog).toHaveTextContent('1 of 4');
      await userEvent.click(screen.getByRole('button', { name: 'Next' }));
      expect(screen.getByRole('dialog', { name: 'Your next step' })).toHaveTextContent('2 of 4');
      await userEvent.click(screen.getByRole('button', { name: 'Next' }));
      expect(screen.getByRole('dialog', { name: 'At a glance' })).toHaveTextContent('3 of 4');
      await userEvent.click(screen.getByRole('button', { name: 'Next' }));
      expect(screen.getByRole('dialog', { name: 'Dogtag races' })).toHaveTextContent('4 of 4');
      await userEvent.click(screen.getByRole('button', { name: 'Done' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(localStorage.getItem('dogtag:tour:cartographer:v1:42')).toBe('1');

      // Another visit, and a reload (session memory gone): no tour.
      view.unmount();
      renderDashboard();
      expect(await screen.findByText('CHIditarod XXII')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      cartographerTourStorage.resetSeenThisSession();
      renderDashboard();
      await waitFor(() => expect(screen.getAllByText('CHIditarod XXII').length).toBeGreaterThan(1));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('does not auto-start with dogtag:tour:off or without a signed-in user', async () => {
      mockData();
      renderDashboard();
      expect(await screen.findByText('CHIditarod XXII')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      localStorage.removeItem(TOUR_OFF_KEY);
      renderDashboard(newClient(null));
      await waitFor(() => expect(screen.getAllByText('CHIditarod XXII')).toHaveLength(2));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('replays from the header Take the tour button, from another subroute, and returns focus to it', async () => {
      mockData();
      const router = renderShell('/staff/cartographer/help');
      await screen.findByRole('heading', { name: 'Getting started with Cartographer' });

      // The header's button comes first; the Help page has its own.
      const headerButton = screen.getAllByRole('button', { name: 'Take the tour' })[0];
      await userEvent.click(headerButton);
      await waitFor(() => expect(router.state.location.pathname).toBe('/staff/cartographer'));
      expect(await screen.findByRole('dialog', { name: 'Four stars to race day' })).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'End tour' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Take the tour' })).toHaveFocus();

      // Replays again on the Dashboard itself.
      await userEvent.click(screen.getByRole('button', { name: 'Take the tour' }));
      expect(await screen.findByRole('dialog', { name: 'Four stars to race day' })).toBeInTheDocument();
    });

    it('forgets a replay request when the Dashboard is left before the tour ends', async () => {
      mockData();
      const router = renderShell('/staff/cartographer/help');
      await screen.findByRole('heading', { name: 'Getting started with Cartographer' });

      await userEvent.click(screen.getAllByRole('button', { name: 'Take the tour' })[0]);
      expect(await screen.findByRole('dialog', { name: 'Four stars to race day' })).toBeInTheDocument();

      // Browser Back while the tour is open unmounts the Dashboard without calling onTourClose.
      await router.navigate('/staff/cartographer/help');
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

      await router.navigate('/staff/cartographer');
      expect(await screen.findByText('CHIditarod XXII')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('replays from the Help page button', async () => {
      mockData();
      const router = renderShell('/staff/cartographer/help');
      const help = (await screen.findByRole('heading', { name: 'Getting started with Cartographer' })).closest('div.rounded-lg') as HTMLElement;
      expect(screen.getByText(/no spreadsheet exports or CSV uploads required/i)).toBeInTheDocument();
      expect(within(help).getAllByRole('listitem')).toHaveLength(4);
      expect(within(help).getByRole('heading', { name: 'Create a plan & generate routes' })).toBeInTheDocument();

      await userEvent.click(within(help).getByRole('button', { name: 'Take the tour' }));
      await waitFor(() => expect(router.state.location.pathname).toBe('/staff/cartographer'));
      expect(await screen.findByRole('dialog', { name: 'Four stars to race day' })).toBeInTheDocument();
    });
  });
});
