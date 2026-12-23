import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { queryConfig } from '@/lib/react-query';
import { server } from '@/test/server';
import { CartographerShellRoute } from '../routes/cartographer-shell-route';
import {
  makeJob,
  makeLocation,
  makeRace,
  makeRoutePlan,
  makeRouteSummary,
} from '../test-fixtures';

function renderShell(initialPath: string) {
  const qc = new QueryClient({ defaultOptions: queryConfig });
  const router = createMemoryRouter(
    [{ path: '/staff/cartographer/*', element: <CartographerShellRoute /> }],
    { initialEntries: [initialPath] },
  );
  const view = render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return Object.assign(view, { router });
}

function planRows() {
  const table = screen.getByRole('table', { name: 'Route plans' });
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.getAttribute('data-plan-id'));
}

describe('Cartographer RoutePlans pages', () => {
  it('lists route plans with URL-synced search, Race and Status selects, chips, and a mobile Filters sheet', async () => {
    const race1 = makeRace({ id: 1, name: 'CHIditarod XXII' });
    const race2 = makeRace({ id: 2, name: 'Winter Classic' });
    const plan1 = makeRoutePlan({
      id: 10,
      race_id: 1,
      race_name: 'CHIditarod XXII',
      name: 'Alpha Plan',
      active: true,
      has_logo: true,
      logo_url: '/api/v1/staff/cartographer/route_plans/10/logo',
    });
    const plan2 = makeRoutePlan({ id: 12, race_id: 1, race_name: 'CHIditarod XXII', name: 'Backup Plan', active: false });
    const requested: (string | null)[] = [];

    server.use(
      http.get('/api/v1/staff/cartographer/races', () =>
        HttpResponse.json({ races: [race1, race2] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans', ({ request }) => {
        const raceId = new URL(request.url).searchParams.get('race_id');
        requested.push(raceId);
        return HttpResponse.json({ route_plans: raceId === '2' ? [] : [plan1, plan2] });
      }),
    );

    const { router } = renderShell('/staff/cartographer/plans');

    expect(await screen.findByRole('table', { name: 'Route plans' })).toBeInTheDocument();
    expect(planRows()).toEqual(['10', '12']);
    expect(screen.getByText('2 route plans')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View Alpha Plan' })).toHaveAttribute(
      'href',
      '/staff/cartographer/plans/10',
    );

    // Status filters in the browser.
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'inactive');
    expect(planRows()).toEqual(['12']);
    expect(router.state.location.search).toBe('?status=inactive');
    expect(screen.getByRole('button', { name: 'Remove filter Inactive' })).toBeInTheDocument();

    // Search matches plan or race name.
    await userEvent.selectOptions(screen.getByLabelText('Status'), '');
    await userEvent.type(screen.getByLabelText('Search route plans'), 'alpha');
    await waitFor(() => expect(planRows()).toEqual(['10']));
    expect(screen.getByRole('button', { name: 'Remove filter Search: alpha' })).toBeInTheDocument();

    // Race asks the server, keeps the New link scoped, and gets its own chip.
    await userEvent.selectOptions(screen.getByLabelText('Race'), '2');
    expect(await screen.findByText('No route plans match your filters.')).toBeInTheDocument();
    expect(requested).toContain('2');
    expect(screen.getByRole('link', { name: 'New route plan' })).toHaveAttribute(
      'href',
      '/staff/cartographer/plans/new?race_id=2',
    );
    expect(screen.getByRole('button', { name: 'Remove filter Winter Classic' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove filter Winter Classic' }));
    await waitFor(() => expect(planRows()).toEqual(['10']));

    await userEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(router.state.location.search).toBe('');
    expect(screen.getByLabelText('Search route plans')).toHaveValue('');
    expect(planRows()).toEqual(['10', '12']);

    // Below sm the selects live in a Filters sheet.
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }));
    const sheet = screen.getByRole('dialog', { name: 'Filter route plans' });
    await userEvent.selectOptions(within(sheet).getByLabelText('Status'), 'active');
    expect(within(sheet).getByRole('status')).toHaveTextContent('1 route plan');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeInTheDocument();
    expect(planRows()).toEqual(['10']);
  });

  it('reads plan filters from the URL and names an unknown race', async () => {
    server.use(
      http.get('/api/v1/staff/cartographer/races', () => HttpResponse.json({ races: [makeRace({ id: 1 })] })),
      http.get('/api/v1/staff/cartographer/route_plans', () => HttpResponse.json({ route_plans: [] })),
    );

    renderShell('/staff/cartographer/plans?race_id=99&status=active&q=main');
    expect(await screen.findByText('No route plans match your filters.')).toBeInTheDocument();
    expect(screen.getByLabelText('Race')).toHaveValue('99');
    expect(screen.getByLabelText('Status')).toHaveValue('active');
    expect(screen.getByLabelText('Search route plans')).toHaveValue('main');
    expect(screen.getByRole('button', { name: 'Remove filter Unknown race' })).toBeInTheDocument();
  });

  it('shows the empty state with no plans and no filters', async () => {
    server.use(
      http.get('/api/v1/staff/cartographer/races', () => HttpResponse.json({ races: [] })),
      http.get('/api/v1/staff/cartographer/route_plans', () => HttpResponse.json({ route_plans: [] })),
    );
    renderShell('/staff/cartographer/plans');
    expect(await screen.findByText('No route plans yet.')).toBeInTheDocument();
  });

  it('validates new route plan form, shows 422 field errors, and creates a plan', async () => {
    const race = makeRace({ id: 1, name: 'CHIditarod XXII' });
    const locA = makeLocation({ id: 1, name: 'Cobra Lounge' });
    const locB = makeLocation({ id: 2, name: 'Empty Bottle' });
    const created = makeRoutePlan({ id: 77, name: 'Spring Plan' });
    let fail = true;

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/races', () => HttpResponse.json({ races: [race] })),
      http.get('/api/v1/staff/cartographer/route_plans', () => HttpResponse.json({ route_plans: [] })),
      http.get('/api/v1/staff/cartographer/locations', () =>
        HttpResponse.json({ locations: [locA, locB] }),
      ),
      http.post('/api/v1/staff/cartographer/route_plans', () => {
        if (fail) {
          fail = false;
          return HttpResponse.json(
            { error: 'invalid', errors: { name: ['has already been taken'] } },
            { status: 422 },
          );
        }
        return HttpResponse.json(created, { status: 201 });
      }),
      http.get('/api/v1/staff/cartographer/route_plans/77', () => HttpResponse.json(created)),
      http.get('/api/v1/staff/cartographer/route_plans/77/routes', () =>
        HttpResponse.json({ routes: [] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/77/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
    );

    renderShell('/staff/cartographer/plans/new?race_id=1');
    await userEvent.type(await screen.findByLabelText('Plan name'), 'Spring Plan');
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute(
      'href',
      '/staff/cartographer/plans?race_id=1',
    );
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    // No earlier plans: nothing to start from.
    expect(screen.queryByLabelText('Start faster from a previous plan')).not.toBeInTheDocument();

    // Submit without start/finish/locations shows client validation errors at the fields,
    // lists them in the Save bar and focuses the first one.
    await userEvent.click(screen.getByRole('button', { name: 'Create route plan' }));
    const firstAlert = await screen.findByRole('alert');
    expect(firstAlert).toHaveTextContent('Choose a start location.');
    expect(firstAlert).toHaveTextContent('Choose a finish location.');
    expect(firstAlert).toHaveTextContent('Select at least one location for the pool.');
    expect(screen.getByLabelText('Start location')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText(/^Cobra Lounge/)).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(screen.getByLabelText('Start location')).toHaveFocus());

    await userEvent.selectOptions(screen.getByLabelText('Start location'), '1');
    await userEvent.selectOptions(screen.getByLabelText('Finish location'), '2');
    await userEvent.selectOptions(screen.getByLabelText('Distance unit'), 'km');
    await userEvent.clear(screen.getByLabelText('Stops'));
    await userEvent.type(screen.getByLabelText('Stops'), '0');
    await userEvent.clear(screen.getByLabelText('Extra timecards'));
    await userEvent.type(screen.getByLabelText('Extra timecards'), '3');
    await userEvent.clear(screen.getByLabelText('Spare check-in cards'));
    await userEvent.type(screen.getByLabelText('Spare check-in cards'), '4');
    await userEvent.clear(screen.getByLabelText('Min total distance'));
    await userEvent.type(screen.getByLabelText('Min total distance'), '2');
    await userEvent.clear(screen.getByLabelText('Min leg distance'));
    await userEvent.type(screen.getByLabelText('Min leg distance'), '0.5');
    await userEvent.type(screen.getByLabelText('Check-in card notes'), 'Bring a bell');
    await userEvent.clear(screen.getByLabelText('Max total distance'));
    await userEvent.type(screen.getByLabelText('Max total distance'), '1');
    await userEvent.clear(screen.getByLabelText('Max leg distance'));
    await userEvent.type(screen.getByLabelText('Max leg distance'), '0.1');
    await userEvent.click(screen.getByRole('button', { name: 'Select all' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create route plan' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Max total distance must be at least min total distance.');
    expect(alert).toHaveTextContent('Max leg distance must be at least min leg distance.');
    await waitFor(() => expect(screen.getByLabelText('Max total distance')).toHaveFocus());

    await userEvent.clear(screen.getByLabelText('Max total distance'));
    await userEvent.type(screen.getByLabelText('Max total distance'), '6');
    await userEvent.clear(screen.getByLabelText('Max leg distance'));
    await userEvent.type(screen.getByLabelText('Max leg distance'), '2');
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await userEvent.click(screen.getByLabelText(/Cobra Lounge/));
    await userEvent.click(screen.getByLabelText(/Empty Bottle/));

    // First POST returns 422 field error, shown at the field, which takes focus.
    await userEvent.click(screen.getByRole('button', { name: 'Create route plan' }));
    expect(await screen.findByText('has already been taken')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Plan name')).toHaveFocus());

    // Second POST succeeds and navigates to detail page.
    await userEvent.click(screen.getByRole('button', { name: 'Create route plan' }));
    expect(await screen.findByRole('heading', { name: 'Spring Plan' })).toBeInTheDocument();
  });

  it('edits an existing route plan and navigates back to detail', async () => {
    let plan = makeRoutePlan({ id: 10, name: 'Old Plan' });
    const race = makeRace({ id: 1 });
    const loc = makeLocation({ id: 1, name: 'Cobra Lounge' });

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/races', () => HttpResponse.json({ races: [race] })),
      http.get('/api/v1/staff/cartographer/locations', () => HttpResponse.json({ locations: [loc] })),
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.patch('/api/v1/staff/cartographer/route_plans/10', async ({ request }) => {
        const body = (await request.json()) as { route_plan: { name: string } };
        plan = { ...plan, name: body.route_plan.name };
        return HttpResponse.json(plan);
      }),
      http.get('/api/v1/staff/cartographer/route_plans/10/routes', () =>
        HttpResponse.json({ routes: [] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
    );

    renderShell('/staff/cartographer/plans/10/edit');
    const nameInput = await screen.findByLabelText('Plan name');
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/staff/cartographer/plans/10');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(screen.queryByLabelText('Start faster from a previous plan')).not.toBeInTheDocument();
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, 'Renamed Plan');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('heading', { name: 'Renamed Plan' })).toBeInTheDocument();
  });

  it('handles plan detail actions, logo upload/remove, operations, 409 conflict, truncation, and frequency matrix', async () => {
    let plan = makeRoutePlan({
      id: 10,
      name: 'Ops Plan',
      active: false,
      has_logo: false,
      logo_url: null,
      has_plan_logo: false,
      has_race_logo: false,
      race_logo_url: null,
    });
    const copy = makeRoutePlan({ id: 11, name: 'Copy of Ops Plan', active: false });
    const route1 = makeRouteSummary({ id: 50, selected: true });
    const route2 = makeRouteSummary({ id: 51, selected: false, name: 'Beta Route' });
    let genAttempt = 0;

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/routes', () =>
        HttpResponse.json({ routes: [route1, route2] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/:planId/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/11', () => HttpResponse.json(copy)),
      http.get('/api/v1/staff/cartographer/route_plans/11/routes', () =>
        HttpResponse.json({ routes: [] }),
      ),
      http.post('/api/v1/staff/cartographer/route_plans/10/activate', () => {
        plan = { ...plan, active: true };
        return HttpResponse.json(plan);
      }),
      http.patch('/api/v1/staff/cartographer/races/1/logo', () => {
        plan = {
          ...plan,
          has_logo: true,
          has_race_logo: true,
          race_logo_url: '/api/v1/staff/cartographer/races/1/logo',
          logo_url: plan.has_plan_logo
            ? '/api/v1/staff/cartographer/route_plans/10/logo'
            : '/api/v1/staff/cartographer/races/1/logo',
        };
        return HttpResponse.json({
          has_logo: true,
          filename: 'race.png',
          content_type: 'image/png',
          byte_size: 42,
        });
      }),
      http.delete('/api/v1/staff/cartographer/races/1/logo', () => {
        plan = {
          ...plan,
          has_race_logo: false,
          race_logo_url: null,
          has_logo: Boolean(plan.has_plan_logo),
          logo_url: plan.has_plan_logo ? '/api/v1/staff/cartographer/route_plans/10/logo' : null,
        };
        return new HttpResponse(null, { status: 204 });
      }),
      http.patch('/api/v1/staff/cartographer/route_plans/10/logo', () => {
        plan = {
          ...plan,
          has_logo: true,
          has_plan_logo: true,
          logo_url: '/api/v1/staff/cartographer/route_plans/10/logo',
        };
        return HttpResponse.json({
          has_logo: true,
          filename: 'logo.png',
          content_type: 'image/png',
          byte_size: 42,
        });
      }),
      http.delete('/api/v1/staff/cartographer/route_plans/10/logo', () => {
        plan = {
          ...plan,
          has_plan_logo: false,
          has_logo: Boolean(plan.has_race_logo),
          logo_url: plan.has_race_logo ? '/api/v1/staff/cartographer/races/1/logo' : null,
        };
        return new HttpResponse(null, { status: 204 });
      }),
      http.post('/api/v1/staff/cartographer/route_plans/10/operations/generate_routes', () => {
        genAttempt += 1;
        if (genAttempt === 1) {
          return HttpResponse.json(
            { error: 'running', errors: {}, active_job_id: 9 },
            { status: 409 },
          );
        }
        return HttpResponse.json(
          makeJob({
            id: 12,
            route_plan_id: 10,
            status: 'completed',
            message: 'Generated 2 routes',
            metadata: { truncated: true },
          }),
          { status: 202 },
        );
      }),
      http.get('/api/v1/staff/cartographer/jobs/9', () =>
        HttpResponse.json(makeJob({ id: 9, status: 'completed', message: 'Finished prior job' })),
      ),
      http.get('/api/v1/staff/cartographer/jobs/12', () =>
        HttpResponse.json(
          makeJob({
            id: 12,
            status: 'completed',
            message: 'Generated 2 routes',
            metadata: { truncated: true },
          }),
        ),
      ),
      http.post('/api/v1/staff/cartographer/route_plans/10/operations/rank_routes', () =>
        HttpResponse.json(makeJob({ id: 13, status: 'completed', message: 'Ranked routes' }), {
          status: 202,
        }),
      ),
      http.get('/api/v1/staff/cartographer/jobs/13', () =>
        HttpResponse.json(makeJob({ id: 13, status: 'completed', message: 'Ranked routes' })),
      ),
      http.post('/api/v1/staff/cartographer/route_plans/10/operations/auto_select', () =>
        HttpResponse.json({ route_ids: [50] }),
      ),
      http.post('/api/v1/staff/cartographer/route_plans/10/duplicate', () =>
        HttpResponse.json(copy, { status: 201 }),
      ),
      http.delete('/api/v1/staff/cartographer/route_plans/11', () => new HttpResponse(null, { status: 204 })),
      http.get('/api/v1/staff/cartographer/route_plans', () => HttpResponse.json({ route_plans: [plan] })),
      http.get('/api/v1/staff/cartographer/races', () => HttpResponse.json({ races: [makeRace()] })),
    );

    renderShell('/staff/cartographer/plans/10');
    expect(await screen.findByRole('heading', { name: 'Ops Plan' })).toBeInTheDocument();

    // Header: Team assignments, Activate and Edit; Duplicate and Delete live in Setup & Pool.
    expect(screen.getByRole('link', { name: 'Team assignments →' })).toHaveAttribute(
      'href',
      '/staff/cartographer/plans/10/teams',
    );
    expect(screen.getByRole('link', { name: 'Edit' })).toHaveAttribute(
      'href',
      '/staff/cartographer/plans/10/edit',
    );
    expect(screen.queryByRole('button', { name: 'Duplicate' })).not.toBeInTheDocument();

    // With routes, the Routes & Balance tab opens by default.
    expect(screen.getByRole('tab', { name: 'Routes & Balance' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Generate routes' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rank routes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Generate plan legs' })).not.toBeInTheDocument();

    // Frequency matrix: one select for the scope, plus a Hide/Show toggle.
    expect(screen.getByText('Checkpoint frequency')).toBeInTheDocument();
    const scope = screen.getByLabelText('Routes counted');
    expect(scope).toHaveValue('selected');
    await userEvent.selectOptions(scope, 'all');
    expect(scope).toHaveValue('all');
    expect(screen.getByRole('option', { name: 'All routes (2)' })).toBeInTheDocument();
    await userEvent.selectOptions(scope, 'selected');
    expect(screen.getByRole('option', { name: 'Selected (1)' })).toBeInTheDocument();
    const hide = screen.getByRole('button', { name: 'Hide' });
    expect(hide).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(hide);
    expect(screen.getByRole('button', { name: 'Show' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByLabelText('Routes counted')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(screen.getByRole('button', { name: 'About checkpoint frequency' })).toBeInTheDocument();

    // Activate plan.
    await userEvent.click(screen.getByRole('button', { name: 'Activate' }));
    await waitFor(() => expect(screen.getByText('Active')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Activate' })).not.toBeInTheDocument();

    // Operations: first generate returns 409 conflict, second completes truncated.
    await userEvent.click(screen.getByRole('button', { name: 'Generate routes' }));
    expect(await screen.findByText(/already running/i)).toBeInTheDocument();
    expect(await screen.findByText('Finished prior job')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Generate routes' }));
    expect(await screen.findByText(/safety cap/i)).toBeInTheDocument();

    // Pick N balanced routes: 150 teams over a 250-person checkpoint (50 teams) suggests 3,
    // clamped to the 2 generated routes. Out-of-range input is refused, then 1 runs.
    const countInput = screen.getByLabelText('Routes to pick');
    expect(countInput).toHaveValue(2);
    expect(screen.getByRole('button', { name: 'Pick 2 balanced routes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'About balanced picks' })).toBeInTheDocument();
    await userEvent.clear(countInput);
    await userEvent.type(countInput, '99');
    await userEvent.click(screen.getByRole('button', { name: 'Pick 99 balanced routes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a whole number between 1 and 2.');

    await userEvent.clear(countInput);
    await userEvent.type(countInput, '1');
    await userEvent.click(screen.getByRole('button', { name: 'Pick 1 balanced routes' }));
    expect(await screen.findByText('Selected 1 balanced routes.')).toBeInTheDocument();

    // Setup & Pool: rules with linked Start/Finish, linked pool badges, print image, plan actions.
    await userEvent.click(screen.getByRole('tab', { name: 'Setup & Pool' }));
    expect(screen.getByRole('tab', { name: 'Setup & Pool' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('button', { name: 'Generate routes' })).not.toBeInTheDocument();
    expect(screen.getByText('Plan rules')).toBeInTheDocument();
    for (const link of screen.getAllByRole('link', { name: 'Cobra Lounge' })) {
      expect(link).toHaveAttribute('href', '/staff/cartographer/locations/1');
    }
    // Start in the rules plus its pool badge.
    expect(screen.getAllByRole('link', { name: 'Cobra Lounge' })).toHaveLength(2);
    expect(screen.getAllByRole('link', { name: 'Empty Bottle' })[0]).toHaveAttribute(
      'href',
      '/staff/cartographer/locations/4',
    );
    expect(screen.getByRole('link', { name: 'Five Star Bar' })).toHaveAttribute(
      'href',
      '/staff/cartographer/locations/2',
    );

    // Race default image uploads, shows badge, plan override supersedes it, and both remove cleanly.
    const raceInput = screen.getByLabelText('Race default image');
    fireEvent.change(raceInput, { target: { files: [new File(['png'], 'race.png', { type: 'image/png' })] } });
    expect(await screen.findByText('Using race default')).toBeInTheDocument();
    expect(screen.getByAltText('Ops Plan logo')).toBeInTheDocument();

    // Plan override rejects bad MIME, uploads PNG, supersedes race default, then removes.
    const fileInput = screen.getByLabelText('Plan override image');
    const badFile = new File(['abc'], 'bad.gif', { type: 'image/gif' });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a PNG or JPEG image.');

    const pngFile = new File(['png'], 'logo.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [pngFile] } });
    expect(await screen.findByText('Using plan override')).toBeInTheDocument();

    // Print & Exports (via ArrowRight): readiness summary and the PDF exports card.
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Setup & Pool' }), { key: 'ArrowRight' });
    const exportsTab = screen.getByRole('tab', { name: 'Print & Exports' });
    expect(exportsTab).toHaveAttribute('aria-selected', 'true');
    expect(exportsTab).toHaveFocus();
    expect(screen.getByText('Print readiness')).toBeInTheDocument();
    expect(screen.getByText('Ready')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Assign teams' })).toHaveAttribute(
      'href',
      '/staff/cartographer/plans/10/teams',
    );
    expect(screen.getByRole('heading', { name: 'PDF exports' })).toBeInTheDocument();

    // ArrowLeft goes back to Setup & Pool, where the images are removed.
    fireEvent.keyDown(exportsTab, { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { name: 'Setup & Pool' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Remove override' }));
    await waitFor(() => expect(screen.getByText('Using race default')).toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: 'Remove race default' }));
    await waitFor(() => expect(screen.queryByAltText('Ops Plan logo')).not.toBeInTheDocument());

    // Duplicate -> the copy (no routes) opens on Setup & Pool -> delete it (Cancel first, then confirm).
    await userEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    expect(await screen.findByRole('heading', { name: 'Copy of Ops Plan' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Setup & Pool' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Delete plan' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete plan' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('heading', { name: 'Route plans' })).toBeInTheDocument();
  });

  it('defaults to Setup & Pool without routes, honors ?tab=, flags ungeocoded pool locations, and summarizes print readiness', async () => {
    const plan = makeRoutePlan({
      id: 30,
      name: 'Empty Plan',
      active: true,
      has_logo: false,
      assigned_team_count: 7,
      locations: [
        { id: 1, name: 'Cobra Lounge', street_address: '235 N Ashland', geocoded: true },
        { id: 5, name: 'Mystery Bar', street_address: null, geocoded: false },
        { id: 4, name: 'Empty Bottle', street_address: '1035 N Western', geocoded: true },
      ],
    });
    server.use(
      http.get('/api/v1/staff/cartographer/route_plans/30', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/30/routes', () =>
        HttpResponse.json({ routes: [] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/30/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
    );

    const first = renderShell('/staff/cartographer/plans/30');
    expect(await screen.findByRole('heading', { name: 'Empty Plan' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Setup & Pool' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('button', { name: 'Activate' })).not.toBeInTheDocument();
    const mystery = screen.getByRole('link', { name: 'Mystery Bar (not geocoded yet)' });
    expect(mystery).toHaveAttribute('href', '/staff/cartographer/locations/5');
    expect(screen.getByText(/1 pool locations have no coordinates yet/)).toBeInTheDocument();
    first.unmount();

    // An unknown tab falls back to the default; ?tab=exports opens Print & Exports.
    const junk = renderShell('/staff/cartographer/plans/30?tab=bogus');
    expect(await screen.findByRole('tab', { name: 'Setup & Pool' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    junk.unmount();

    renderShell('/staff/cartographer/plans/30?tab=exports');
    expect(await screen.findByText('Print readiness')).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'None: add one in Setup' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'None yet: pick routes' }));
    expect(screen.getByRole('tab', { name: 'Routes & Balance' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    // With no routes, custom route creation is still offered (it prepares distances itself).
    expect(screen.getByRole('button', { name: 'Create custom route' })).toBeEnabled();
  });

  it('shows query error retry on route plans, new, edit, and detail pages', async () => {
    server.use(
      http.get('/api/v1/staff/cartographer/route_plans', () =>
        HttpResponse.json({ error: 'boom' }, { status: 500 }),
      ),
      http.get('/api/v1/staff/cartographer/races', () => HttpResponse.json({ races: [] })),
      http.get('/api/v1/staff/cartographer/locations', () =>
        HttpResponse.json({ error: 'boom' }, { status: 500 }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/99', () =>
        HttpResponse.json({ error: 'boom' }, { status: 500 }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/99/routes', () =>
        HttpResponse.json({ routes: [] }),
      ),
    );

    const r1 = renderShell('/staff/cartographer/plans');
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    r1.unmount();

    const r2 = renderShell('/staff/cartographer/plans/new');
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    r2.unmount();

    const r3 = renderShell('/staff/cartographer/plans/99/edit');
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    r3.unmount();

    renderShell('/staff/cartographer/plans/99');
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('handles plan edit 422 and race selection without query string', async () => {
    const race = makeRace({ id: 1, name: 'CHIditarod XXII' });
    const loc = makeLocation({ id: 1, name: 'Cobra Lounge' });
    const plan = makeRoutePlan({ id: 10, name: 'Plan X', start_id: 1, finish_id: 1, location_ids: [1] });

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/races', () => HttpResponse.json({ races: [race] })),
      http.get('/api/v1/staff/cartographer/locations', () => HttpResponse.json({ locations: [loc] })),
      http.get('/api/v1/staff/cartographer/route_plans', () => HttpResponse.json({ route_plans: [] })),
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.patch('/api/v1/staff/cartographer/route_plans/10', () =>
        HttpResponse.json({ error: 'Name taken', errors: { name: ['already used'] } }, { status: 422 }),
      ),
    );

    const first = renderShell('/staff/cartographer/plans/new');
    const raceSelect = await screen.findByLabelText('Race');
    await userEvent.selectOptions(raceSelect, '1');
    expect(raceSelect).toHaveValue('1');
    first.unmount();

    renderShell('/staff/cartographer/plans/10/edit');
    const save = await screen.findByRole('button', { name: 'Save changes' });
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Plan name'), ' Two');
    await userEvent.click(save);
    expect(await screen.findByText('already used')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Name taken');
    await waitFor(() => expect(screen.getByLabelText('Plan name')).toHaveFocus());
    // Editing the field answers the server's complaint.
    await userEvent.type(screen.getByLabelText('Plan name'), '!');
    expect(screen.queryByText('already used')).not.toBeInTheDocument();
  });

  it('pre-selects the next upcoming race, falling back to the first race', async () => {
    const past = makeRace({ id: 1, name: 'Old Race', race_datetime: '2001-03-03T12:00:00Z' });
    const later = makeRace({ id: 2, name: 'Far Race', race_datetime: '2099-03-03T12:00:00Z' });
    const next = makeRace({ id: 3, name: 'Next Race', race_datetime: '2098-03-03T12:00:00Z' });
    const undated = makeRace({ id: 4, name: 'Undated Race', race_datetime: null });
    let races = [past, later, undated, next];
    server.use(
      http.get('/api/v1/staff/cartographer/races', () => HttpResponse.json({ races })),
      http.get('/api/v1/staff/cartographer/locations', () => HttpResponse.json({ locations: [] })),
      http.get('/api/v1/staff/cartographer/route_plans', () => HttpResponse.json({ route_plans: [] })),
    );

    const first = renderShell('/staff/cartographer/plans/new');
    expect(await screen.findByLabelText('Race')).toHaveValue('3');
    // The default is not an unsaved change.
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
    first.unmount();

    // ?race_id= wins over the default.
    const second = renderShell('/staff/cartographer/plans/new?race_id=1');
    expect(await screen.findByLabelText('Race')).toHaveValue('1');
    second.unmount();

    // Nothing upcoming: the first race.
    races = [undated, past];
    renderShell('/staff/cartographer/plans/new');
    expect(await screen.findByLabelText('Race')).toHaveValue('4');
  });

  it('copies rules, start, finish and the pool from a previous plan', async () => {
    const race = makeRace({ id: 1, name: 'CHIditarod XXII' });
    const locA = makeLocation({ id: 1, name: 'Cobra Lounge' });
    const locB = makeLocation({ id: 2, name: 'Empty Bottle' });
    const locC = makeLocation({ id: 3, name: 'Five Star Bar' });
    const source = makeRoutePlan({
      id: 40,
      name: 'Last Year',
      race_name: 'CHIditarod XXI',
      num_stops: 5,
      min_total_distance: 3,
      max_total_distance: 7.5,
      min_leg_distance: 0.4,
      max_leg_distance: 1.8,
      distance_unit: 'km',
      start_id: 2,
      finish_id: 3,
      location_ids: [2, 3, 99],
    });
    const other = makeRoutePlan({ id: 41, name: 'Tiny', race_name: 'Winter Classic', start_id: 98, finish_id: 1, location_ids: [1] });
    let posted: Record<string, unknown> | undefined;
    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/races', () => HttpResponse.json({ races: [race] })),
      http.get('/api/v1/staff/cartographer/locations', () => HttpResponse.json({ locations: [locA, locB, locC] })),
      http.get('/api/v1/staff/cartographer/route_plans', () => HttpResponse.json({ route_plans: [source, other] })),
      http.post('/api/v1/staff/cartographer/route_plans', async ({ request }) => {
        posted = ((await request.json()) as { route_plan: Record<string, unknown> }).route_plan;
        return HttpResponse.json({ error: 'stop here', errors: {} }, { status: 422 });
      }),
    );

    renderShell('/staff/cartographer/plans/new');
    const picker = await screen.findByLabelText('Start faster from a previous plan');
    expect(screen.getByRole('option', { name: 'Last Year (CHIditarod XXI)' })).toBeInTheDocument();
    await userEvent.selectOptions(picker, '40');

    expect(
      screen.getByText('Copied the rules and pool from Last Year. 1 pool locations no longer exist and were left out.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Stops')).toHaveValue(5);
    expect(screen.getByLabelText('Min total distance')).toHaveValue(3);
    expect(screen.getByLabelText('Max total distance')).toHaveValue(7.5);
    expect(screen.getByLabelText('Min leg distance')).toHaveValue(0.4);
    expect(screen.getByLabelText('Max leg distance')).toHaveValue(1.8);
    expect(screen.getByLabelText('Distance unit')).toHaveValue('km');
    expect(screen.getByLabelText('Start location')).toHaveValue('2');
    expect(screen.getByLabelText('Finish location')).toHaveValue('3');
    expect(screen.getByLabelText(/^Cobra Lounge/)).not.toBeChecked();
    expect(screen.getByLabelText(/^Empty Bottle/)).toBeChecked();
    expect(screen.getByLabelText(/^Five Star Bar/)).toBeChecked();
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    // The race and the name stay as set.
    expect(screen.getByLabelText('Race')).toHaveValue('1');
    expect(screen.getByLabelText('Plan name')).toHaveValue('');

    // A start that no longer exists is left blank.
    await userEvent.selectOptions(picker, '41');
    expect(screen.getByText('Copied the rules and pool from Tiny.')).toBeInTheDocument();
    expect(screen.getByLabelText('Start location')).toHaveValue('');
    expect(screen.getByLabelText('Finish location')).toHaveValue('1');

    await userEvent.selectOptions(picker, '40');
    await userEvent.type(screen.getByLabelText('Plan name'), 'This Year');
    await userEvent.click(screen.getByRole('button', { name: 'Create route plan' }));
    await waitFor(() => expect(posted).toBeDefined());
    expect(posted).toMatchObject({
      race_id: 1,
      name: 'This Year',
      num_stops: 5,
      distance_unit: 'km',
      start_id: 2,
      finish_id: 3,
      location_ids: [2, 3],
    });
  });

  it('still creates a plan when the previous plans cannot load', async () => {
    server.use(
      http.get('/api/v1/staff/cartographer/races', () => HttpResponse.json({ races: [makeRace({ id: 1 })] })),
      http.get('/api/v1/staff/cartographer/locations', () =>
        HttpResponse.json({ locations: [makeLocation({ id: 1 })] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans', () => HttpResponse.json({ error: 'boom' }, { status: 500 })),
    );

    renderShell('/staff/cartographer/plans/new');
    expect(await screen.findByLabelText('Plan name')).toBeInTheDocument();
    expect(screen.queryByLabelText('Start faster from a previous plan')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/staff/cartographer/plans');
  });
});
