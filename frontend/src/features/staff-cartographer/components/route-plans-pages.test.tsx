import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  return render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('Cartographer RoutePlans pages', () => {
  it('lists route plans, filters by race, and handles empty state', async () => {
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

    server.use(
      http.get('/api/v1/staff/cartographer/races', () =>
        HttpResponse.json({ races: [race1, race2] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans', ({ request }) => {
        const raceId = new URL(request.url).searchParams.get('race_id');
        return HttpResponse.json({ route_plans: raceId === '2' ? [] : [plan1] });
      }),
    );

    renderShell('/staff/cartographer/plans');

    expect((await screen.findAllByText('Alpha Plan')).length).toBeGreaterThan(0);
    await userEvent.selectOptions(screen.getByLabelText('Filter by race'), '2');
    expect(await screen.findByText('No route plans match this race.')).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Filter by race'), '');
    expect((await screen.findAllByText('Alpha Plan')).length).toBeGreaterThan(0);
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

    // Submit without start/finish/locations shows client validation errors.
    await userEvent.click(screen.getByRole('button', { name: 'Create route plan' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Start and finish locations are required.');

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

    await userEvent.clear(screen.getByLabelText('Max total distance'));
    await userEvent.type(screen.getByLabelText('Max total distance'), '6');
    await userEvent.clear(screen.getByLabelText('Max leg distance'));
    await userEvent.type(screen.getByLabelText('Max leg distance'), '2');
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await userEvent.click(screen.getByLabelText(/Cobra Lounge/));
    await userEvent.click(screen.getByLabelText(/Empty Bottle/));

    // First POST returns 422 field error.
    await userEvent.click(screen.getByRole('button', { name: 'Create route plan' }));
    expect(await screen.findByText('has already been taken')).toBeInTheDocument();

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
    await userEvent.click(await screen.findByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('already used')).toBeInTheDocument();
  });
});
