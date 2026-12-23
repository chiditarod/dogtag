import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { queryConfig } from '@/lib/react-query';
import { server } from '@/test/server';
import { CartographerShellRoute } from '../routes/cartographer-shell-route';
import {
  makeBoardRoute,
  makeBoardTeam,
  makeRoutePlan,
  makeTeamAssignmentsResponse,
} from '../test-fixtures';

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderBoard(path = '/staff/cartographer/plans/10/teams') {
  const qc = new QueryClient({ defaultOptions: queryConfig });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/staff/cartographer/*" element={<CartographerShellRoute />} />
        </Routes>
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function currentUrl(): string {
  return screen.getByTestId('location').textContent ?? '';
}

async function toggleDisplayOption(label: string) {
  await userEvent.click(screen.getByRole('button', { name: 'Display' }));
  const panel = await screen.findByRole('dialog', { name: 'Display options' });
  await userEvent.click(within(panel).getByLabelText(label));
  await userEvent.keyboard('{Escape}');
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Display options' })).not.toBeInTheDocument(),
  );
}

describe('TeamAssignmentsPage and BibAssignmentModal', () => {
  it('renders drift banner, filters, assigns via select/drag/bulk, toggles unfinalized, and clears all', async () => {
    const plan = makeRoutePlan({ id: 10, race_id: 1, name: 'Main Plan', active: true });
    let teams = [
      makeBoardTeam({ id: 1, name: 'Alpha Dogs', assigned_team_number: 10, display_number: 10, finalized: true, route_id: null }),
      makeBoardTeam({ id: 2, name: 'Beta Pack', assigned_team_number: 11, display_number: 11, bib_number: 5, finalized: true, route_id: 50, route_name: 'North Loop' }),
      makeBoardTeam({ id: 3, name: 'Gamma Crew', assigned_team_number: null, display_number: null, finalized: false, route_id: 51, route_name: 'South Loop' }),
    ];
    const routes = [
      makeBoardRoute({ id: 50, name: 'North Loop', selected: true }),
      makeBoardRoute({ id: 51, name: 'South Loop', selected: true }),
    ];

    const buildBoard = (includeUnfinalized: boolean) => {
      const visible = includeUnfinalized ? teams : teams.filter((team) => team.finalized);
      return makeTeamAssignmentsResponse({
        summary: {
          total_teams: teams.length,
          finalized_teams: teams.filter((team) => team.finalized).length,
          unfinalized_teams: teams.filter((team) => !team.finalized).length,
          assigned_teams: teams.filter((team) => team.route_id !== null).length,
          unassigned_finalized_teams: teams.filter((team) => team.finalized && team.route_id === null).length,
          assigned_unfinalized_teams: teams.filter((team) => !team.finalized && team.route_id !== null).length,
          rookie_teams: teams.filter((team) => team.finalized && team.new_team === true).length,
          split_buddy_teams: 0,
        },
        teams: visible,
        routes: routes.map((route) => ({
          ...route,
          assigned_count: teams.filter((team) => team.route_id === route.id).length,
        })),
      });
    };

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/10/team_assignments', ({ request }) => {
        const inc = new URL(request.url).searchParams.get('include_unfinalized') === 'true';
        return HttpResponse.json(buildBoard(inc));
      }),
      http.put('/api/v1/staff/cartographer/route_plans/10/team_assignments/:teamId', async ({ params, request }) => {
        const teamId = Number(params.teamId);
        const { route_id } = (await request.json()) as { route_id: number | null };
        const route = routes.find((r) => r.id === route_id) ?? null;
        teams = teams.map((team) =>
          team.id === teamId ? { ...team, route_id, route_name: route?.name ?? null } : team,
        );
        return HttpResponse.json({ team: teams.find((team) => team.id === teamId) });
      }),
      http.delete('/api/v1/staff/cartographer/route_plans/10/team_assignments/clear', () => {
        teams = teams.map((team) => ({ ...team, route_id: null, route_name: null }));
        return HttpResponse.json({ deleted_count: 3 });
      }),
      http.delete('/api/v1/staff/cartographer/route_plans/10/team_assignments/:teamId', ({ params }) => {
        const teamId = Number(params.teamId);
        teams = teams.map((team) => (team.id === teamId ? { ...team, route_id: null, route_name: null } : team));
        return new HttpResponse(null, { status: 204 });
      }),
      http.post('/api/v1/staff/cartographer/route_plans/10/team_assignments/bulk', async ({ request }) => {
        const { assignments } = (await request.json()) as {
          assignments: { team_id: number; route_id: number | null }[];
        };
        for (const item of assignments) {
          const route = routes.find((r) => r.id === item.route_id) ?? null;
          teams = teams.map((team) =>
            team.id === item.team_id ? { ...team, route_id: item.route_id, route_name: route?.name ?? null } : team,
          );
        }
        return HttpResponse.json({ updated_count: assignments.length, assigned_teams: teams.filter((t) => t.route_id !== null).length });
      }),
    );

    renderBoard();

    expect(await screen.findByText('1 finalized team(s) are unassigned in this plan.')).toBeInTheDocument();
    expect(screen.getByText('1 unfinalized team(s) currently have a route assigned.')).toBeInTheDocument();
    expect(screen.queryByText('Gamma Crew')).not.toBeInTheDocument();

    // Toggle unfinalized teams on from the Display popover.
    await toggleDisplayOption('Show unfinalized teams');
    expect(await screen.findByText('Gamma Crew')).toBeInTheDocument();

    // Search filters by name.
    await userEvent.type(screen.getByLabelText('Search teams'), 'Beta');
    await waitFor(() => expect(screen.queryByText('Alpha Dogs')).not.toBeInTheDocument());
    await userEvent.clear(screen.getByLabelText('Search teams'));
    expect(await screen.findByText('Alpha Dogs')).toBeInTheDocument();

    // Move Beta Pack to unassigned via select, then drag Alpha Dogs onto North Loop.
    await userEvent.selectOptions(screen.getByLabelText('Assign route for Beta Pack'), '');
    await waitFor(() =>
      expect(within(screen.getByTestId('unassigned-tray')).getByText('Beta Pack')).toBeInTheDocument(),
    );

    const alphaCard = within(screen.getByTestId('unassigned-tray')).getByText('Alpha Dogs').closest('li')!;
    fireEvent.dragStart(alphaCard);
    fireEvent.dragOver(screen.getByTestId('route-column-50'));
    fireEvent.drop(screen.getByTestId('route-column-50'));
    fireEvent.dragEnd(alphaCard);
    await waitFor(() =>
      expect(within(screen.getByTestId('route-column-50')).getByText('Alpha Dogs')).toBeInTheDocument(),
    );

    // Drag Alpha Dogs back to unassigned.
    const alphaAssigned = within(screen.getByTestId('route-column-50')).getByText('Alpha Dogs').closest('li')!;
    fireEvent.dragStart(alphaAssigned);
    fireEvent.dragOver(screen.getByTestId('unassigned-tray'));
    fireEvent.drop(screen.getByTestId('unassigned-tray'));
    await waitFor(() =>
      expect(within(screen.getByTestId('unassigned-tray')).getByText('Alpha Dogs')).toBeInTheDocument(),
    );

    // Bulk assign Alpha Dogs & Beta Pack via checkbox + select.
    await userEvent.click(screen.getByLabelText('Select Alpha Dogs'));
    await userEvent.click(screen.getByLabelText('Select Beta Pack'));
    await userEvent.selectOptions(screen.getByLabelText(/Assign selected/), '51');
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected' }));
    await waitFor(() =>
      expect(within(screen.getByTestId('route-column-51')).getByText('Alpha Dogs')).toBeInTheDocument(),
    );

    // Unassign all (Cancel first, then confirm).
    await userEvent.click(screen.getByRole('button', { name: 'Unassign all' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Unassign all' }));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Unassign all' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Unassign all' }));
    await waitFor(() =>
      expect(within(screen.getByTestId('unassigned-tray')).getByText('Gamma Crew')).toBeInTheDocument(),
    );
  });

  it('edits bibs, shows 422 duplicate error, clears bibs, and handles empty selected routes & error retry', async () => {
    const plan = makeRoutePlan({ id: 10, race_id: 1, name: 'Main Plan' });
    let teams = [
      makeBoardTeam({ id: 1, name: 'Alpha Dogs', bib_number: null, assigned_team_number: 10 }),
      makeBoardTeam({ id: 2, name: 'Beta Pack', bib_number: 7, assigned_team_number: 11 }),
    ];

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/10/team_assignments', () =>
        HttpResponse.json(
          makeTeamAssignmentsResponse({
            teams,
            routes: [],
          }),
        ),
      ),
      http.put('/api/v1/staff/cartographer/races/1/teams/:teamId/bib', async ({ params, request }) => {
        const teamId = Number(params.teamId);
        const { bib_number } = (await request.json()) as { bib_number: string | null };
        if (bib_number === '7') {
          return HttpResponse.json({ error: 'Bib number 7 is already assigned' }, { status: 422 });
        }
        const parsed = bib_number ? Number(bib_number) : null;
        teams = teams.map((team) =>
          team.id === teamId ? { ...team, bib_number: parsed, display_number: parsed ?? team.assigned_team_number } : team,
        );
        return HttpResponse.json({ team: teams.find((team) => team.id === teamId) });
      }),
      http.delete('/api/v1/staff/cartographer/races/1/bibs', () => {
        teams = teams.map((team) => ({ ...team, bib_number: null }));
        return HttpResponse.json({ cleared_count: 2 });
      }),
    );

    const view = renderBoard();
    expect(await screen.findByText(/No routes are selected for this plan yet/)).toBeInTheDocument();

    // Open Bib modal, test 422 duplicate, save valid bib, clear all (cancel then confirm), close.
    await userEvent.click(screen.getByRole('button', { name: 'Assign bibs' }));
    const alphaBib = await screen.findByLabelText('Bib for Alpha Dogs');
    await userEvent.type(alphaBib, '7');
    await userEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]);
    expect(await screen.findByRole('alert')).toHaveTextContent('Bib number 7 is already assigned');

    await userEvent.clear(alphaBib);
    await userEvent.type(alphaBib, '42');
    await userEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]);
    expect(await screen.findByText('Saved bib for Alpha Dogs.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Clear all bibs' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Clear all bibs' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm clear bibs' }));
    expect(await screen.findByText('Cleared 2 bib(s).')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    view.unmount();

    // Query error retry.
    server.use(
      http.get('/api/v1/staff/cartographer/route_plans/10/team_assignments', () =>
        HttpResponse.json({ error: 'boom' }, { status: 500 }),
      ),
    );
    renderBoard();
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('tracks per-row bib saving, guards backdrop close on dirty drafts, and handles clear/network errors', async () => {
    const plan = makeRoutePlan({ id: 10, race_id: 1, name: 'Main Plan' });
    const teams = [
      makeBoardTeam({ id: 1, name: 'Alpha Dogs', bib_number: null, assigned_team_number: 10 }),
      makeBoardTeam({ id: 2, name: 'Beta Pack', bib_number: 7, assigned_team_number: 11 }),
    ];
    let resolveAlpha!: () => void;
    let putCount = 0;

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/team_assignments', () =>
        HttpResponse.json(makeTeamAssignmentsResponse({ teams, routes: [] })),
      ),
      http.put('/api/v1/staff/cartographer/races/1/teams/:teamId/bib', async () => {
        putCount += 1;
        if (putCount === 1) {
          await new Promise<void>((resolve) => {
            resolveAlpha = resolve;
          });
          return HttpResponse.json({ team: { ...teams[0], bib_number: 15, display_number: 15 } });
        }
        return HttpResponse.error();
      }),
      http.delete('/api/v1/staff/cartographer/races/1/bibs', () => HttpResponse.error()),
    );

    renderBoard();
    await userEvent.click(await screen.findByRole('button', { name: 'Assign bibs' }));
    const dialog = await screen.findByRole('dialog');
    const backdrop = dialog.parentElement!;

    // Clean modal closes on backdrop click.
    fireEvent.pointerDown(backdrop);
    fireEvent.click(backdrop);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Dirty draft blocks backdrop click.
    await userEvent.click(screen.getByRole('button', { name: 'Assign bibs' }));
    const alphaBib = await screen.findByLabelText('Bib for Alpha Dogs');
    await userEvent.type(alphaBib, '15');
    const dirtyBackdrop = screen.getByRole('dialog').parentElement!;
    fireEvent.pointerDown(dirtyBackdrop);
    fireEvent.click(dirtyBackdrop);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    // Per-row saving disables sibling Save button until resolved.
    const saveButtons = screen.getAllByRole('button', { name: 'Save' });
    await userEvent.click(saveButtons[0]);
    await waitFor(() => expect(saveButtons[1]).toBeDisabled());
    resolveAlpha();
    expect(await screen.findByText('Saved bib for Alpha Dogs.')).toBeInTheDocument();
    await waitFor(() => expect(saveButtons[1]).not.toBeDisabled());

    // Non-ApiError network failure fallback on save.
    await userEvent.click(saveButtons[1]);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not update bib number.');

    // Clear-all failure exits confirm state and shows alert.
    await userEvent.click(screen.getByRole('button', { name: 'Clear all bibs' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm clear bibs' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not update bib number.');
    expect(screen.getByRole('button', { name: 'Clear all bibs' })).toBeInTheDocument();
  });

  it('renders Tier 2 buddy chips, split warnings, rookie badges, filter_values, cluster select, and auto-assign', async () => {
    const plan = makeRoutePlan({ id: 10, race_id: 1, name: 'Main Plan' });
    const teams = [
      makeBoardTeam({
        id: 1,
        name: 'Alpha Dogs',
        new_team: true,
        other_buddies: 'Ghost Cart',
        buddies: [{ team_id: 2, name: 'Beta Pack', mutual: true }],
        named_by: [{ team_id: 3, name: 'Gamma Crew' }],
        split_buddy_ids: [3],
        filter_values: { cart_theme: 'Space' },
        route_id: null,
      }),
      makeBoardTeam({
        id: 2,
        name: 'Beta Pack',
        buddies: [{ team_id: 1, name: 'Alpha Dogs', mutual: true }],
        named_by: [],
        split_buddy_ids: [],
        filter_values: { cart_theme: 'Pirates' },
        route_id: null,
      }),
      makeBoardTeam({
        id: 3,
        name: 'Gamma Crew',
        buddies: [{ team_id: 1, name: 'Alpha Dogs', mutual: false }],
        named_by: [],
        split_buddy_ids: [1],
        filter_values: { cart_theme: 'Space' },
        route_id: 50,
        route_name: 'North Loop',
      }),
      makeBoardTeam({
        id: 4,
        name: 'Delta Solo',
        buddies: undefined,
        named_by: undefined,
        split_buddy_ids: undefined,
        filter_values: undefined,
        route_id: 50,
        route_name: 'North Loop',
      }),
    ];

    let autoCalled = false;
    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/10/team_assignments', () =>
        HttpResponse.json(
          makeTeamAssignmentsResponse({
            filter_fields: ['cart_theme'],
            summary: {
              total_teams: 3,
              finalized_teams: 3,
              unfinalized_teams: 0,
              assigned_teams: 1,
              unassigned_finalized_teams: 2,
              assigned_unfinalized_teams: 0,
              rookie_teams: 1,
              split_buddy_teams: 2,
            },
            teams,
            routes: [
              makeBoardRoute({ id: 50, name: 'North Loop', assigned_count: 1, rookie_count: 0 }),
              makeBoardRoute({ id: 51, name: 'Route ART', assigned_count: 0, rookie_count: 0, custom: true }),
              makeBoardRoute({ id: 52, name: null, assigned_count: 0, rookie_count: 0 }),
            ],
          }),
        ),
      ),
      http.post('/api/v1/staff/cartographer/route_plans/10/team_assignments/auto_assign', () => {
        autoCalled = true;
        return HttpResponse.json({ assigned_count: 2, clusters_placed: 1, route_counts: { '50': 3, '51': 0 } });
      }),
    );

    renderBoard();

    expect(await screen.findByRole('button', { name: '2 split buddies' })).toHaveAttribute(
      'title',
      '2 team(s) are split from a requested buddy.',
    );
    expect(within(screen.getByTestId('route-column-51')).getByText('Custom')).toBeInTheDocument();
    expect(within(screen.getByTestId('route-column-52')).getByText('Route #52')).toBeInTheDocument();
    expect(screen.getAllByRole('option', { name: 'Route ART (Custom)' }).length).toBeGreaterThan(0);
    expect(screen.getByText('Other buddies: Ghost Cart')).toBeInTheDocument();
    expect(screen.getByText('↔ Beta Pack')).toBeInTheDocument();
    expect(screen.getByText('← Gamma Crew')).toBeInTheDocument();
    expect(screen.getByText('Rookie')).toBeInTheDocument();

    // Cluster select selects both unassigned connected buddies (Alpha Dogs & Beta Pack).
    await userEvent.click(screen.getAllByRole('button', { name: 'Select cluster' })[0]);
    expect(await screen.findByText('Assign selected (2) to')).toBeInTheDocument();

    // Show teams: Rookies only, then Split buddies.
    await userEvent.selectOptions(screen.getByLabelText('Show teams'), 'rookies');
    expect(screen.queryByText('Beta Pack')).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Show teams'), '');

    await userEvent.selectOptions(screen.getByLabelText('Show teams'), 'split');
    expect(screen.queryByText('Beta Pack')).not.toBeInTheDocument();
    expect(screen.queryByText('Delta Solo')).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Show teams'), '');

    // Filter field select.
    await userEvent.selectOptions(screen.getByLabelText('cart_theme'), 'Pirates');
    expect(screen.queryByText('Alpha Dogs')).not.toBeInTheDocument();
    expect(screen.queryByText('Delta Solo')).not.toBeInTheDocument();
    expect(screen.getByText('Beta Pack')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('cart_theme'), '');

    // Auto-assign succeeds first, then shows error alert on 422.
    await userEvent.click(screen.getByRole('button', { name: 'Auto-assign unassigned' }));
    expect(await screen.findByText('Placed 2 team(s) across 1 cluster(s).')).toBeInTheDocument();
    expect(autoCalled).toBe(true);
    expect(screen.getByText('→ Alpha Dogs')).toBeInTheDocument();

    server.use(
      http.post('/api/v1/staff/cartographer/route_plans/10/team_assignments/auto_assign', () =>
        HttpResponse.json({ error: 'Select at least one route' }, { status: 422 }),
      ),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Auto-assign unassigned' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Select at least one route');

    // Deselecting cluster removes none and clicking checkbox again toggles off.
    await userEvent.click(screen.getByLabelText('Select Alpha Dogs'));
    expect(screen.getByText('Assign selected (1) to')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Select Beta Pack'));
    expect(screen.queryByText(/Assign selected/)).not.toBeInTheDocument();
  });

  it('shows error alerts when assign, bulk assign, clear all, or auto-assign requests fail', async () => {
    const plan = makeRoutePlan({ id: 10, race_id: 1, name: 'Main Plan' });
    const teams = [
      makeBoardTeam({
        id: 1,
        name: 'Alpha Dogs',
        display_number: null,
        assigned_team_number: 55,
        route_id: null,
        buddies: undefined,
        named_by: undefined,
        split_buddy_ids: undefined,
        filter_values: undefined,
      }),
      makeBoardTeam({
        id: 2,
        name: 'Beta Pack',
        display_number: 11,
        assigned_team_number: 12,
        route_id: 50,
        route_name: 'North Loop',
      }),
    ];
    const routes = [
      makeBoardRoute({ id: 50, name: 'North Loop', selected: true, assigned_count: 1 }),
      makeBoardRoute({ id: 53, name: 'Pinned Unselected', selected: false, assigned_count: 1 }),
      makeBoardRoute({ id: 54, name: 'Hidden Route', selected: false, assigned_count: 0 }),
    ];
    let assignCalls = 0;
    let bulkCalls = 0;
    let clearCalls = 0;

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/team_assignments', () =>
        HttpResponse.json(
          makeTeamAssignmentsResponse({
            teams,
            routes,
            summary: {
              total_teams: 2,
              finalized_teams: 2,
              unfinalized_teams: 0,
              assigned_teams: 1,
              unassigned_finalized_teams: 1,
              assigned_unfinalized_teams: 0,
              rookie_teams: 0,
              split_buddy_teams: 0,
            },
          }),
        ),
      ),
      http.put('/api/v1/staff/cartographer/route_plans/10/team_assignments/1', () => {
        assignCalls += 1;
        return assignCalls === 1
          ? HttpResponse.json({ error: 'Route is incomplete' }, { status: 422 })
          : HttpResponse.error();
      }),
      http.post('/api/v1/staff/cartographer/route_plans/10/team_assignments/bulk', () => {
        bulkCalls += 1;
        return bulkCalls === 1
          ? HttpResponse.error()
          : HttpResponse.json({ error: 'Bulk rejected' }, { status: 422 });
      }),
      http.delete('/api/v1/staff/cartographer/route_plans/10/team_assignments/clear', () => {
        clearCalls += 1;
        return clearCalls === 1
          ? HttpResponse.error()
          : HttpResponse.json({ error: 'Clear rejected' }, { status: 422 });
      }),
      http.post('/api/v1/staff/cartographer/route_plans/10/team_assignments/auto_assign', () =>
        HttpResponse.error(),
      ),
    );

    renderBoard();
    expect(await screen.findByTestId('route-column-53')).toBeInTheDocument();
    expect(screen.queryByTestId('route-column-54')).not.toBeInTheDocument();

    // Search by display_number and assigned_team_number.
    const search = screen.getByLabelText('Search teams');
    await userEvent.type(search, '11');
    await waitFor(() => expect(screen.queryByText('Alpha Dogs')).not.toBeInTheDocument());
    expect(screen.getByText('Beta Pack')).toBeInTheDocument();
    await userEvent.clear(search);
    await userEvent.type(search, '55');
    await waitFor(() => expect(screen.queryByText('Beta Pack')).not.toBeInTheDocument());
    expect(screen.getByText('Alpha Dogs')).toBeInTheDocument();
    await userEvent.clear(search);
    expect(await screen.findByText('Beta Pack')).toBeInTheDocument();

    // Single assign: ApiError then network error.
    await userEvent.selectOptions(await screen.findByLabelText('Assign route for Alpha Dogs'), '50');
    expect(await screen.findByRole('alert')).toHaveTextContent('Route is incomplete');
    await userEvent.selectOptions(screen.getByLabelText('Assign route for Alpha Dogs'), '50');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not update team assignment.');

    // Bulk assign: network error then ApiError.
    await userEvent.click(screen.getByLabelText('Select Alpha Dogs'));
    await userEvent.selectOptions(screen.getByLabelText(/Assign selected/), '50');
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not update team assignment.');
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Bulk rejected');

    await userEvent.click(screen.getByRole('button', { name: 'Auto-assign unassigned' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not update team assignment.');

    // Clear all: network error then ApiError.
    await userEvent.click(screen.getByRole('button', { name: 'Unassign all' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Unassign all' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not update team assignment.');
    await userEvent.click(screen.getByRole('button', { name: 'Unassign all' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Unassign all' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Clear rejected');
  });

  it('toggles distance and path, edits route name/notes inline, quick-unassigns teams, and shows auto-assign warnings', async () => {
    const plan = makeRoutePlan({ id: 10, race_id: 1, name: 'Main Plan' });
    let routes = [
      makeBoardRoute({
        id: 50,
        name: 'North Loop',
        notes: 'Flat path',
        selected: true,
        assigned_count: 1,
        distance: 2.75,
        distance_unit: 'mi',
        location_sequence: [
          { id: 1, name: 'Cobra Lounge' },
          { id: 2, name: 'Five Star Bar' },
          { id: 4, name: 'Empty Bottle' },
        ],
      }),
    ];
    let teams = [
      makeBoardTeam({ id: 1, name: 'Alpha Dogs', route_id: 50, route_name: 'North Loop' }),
    ];
    let patchCalls = 0;

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/10/team_assignments', () =>
        HttpResponse.json(
          makeTeamAssignmentsResponse({
            teams,
            routes,
            summary: {
              total_teams: teams.length,
              finalized_teams: teams.length,
              unfinalized_teams: 0,
              assigned_teams: teams.filter((team) => team.route_id !== null).length,
              unassigned_finalized_teams: teams.filter((team) => team.route_id === null).length,
              assigned_unfinalized_teams: 0,
              rookie_teams: 0,
              split_buddy_teams: 0,
            },
          }),
        ),
      ),
      http.patch('/api/v1/staff/cartographer/route_plans/10/routes/50', async ({ request }) => {
        patchCalls += 1;
        if (patchCalls === 3) {
          return HttpResponse.json({ error: 'Route edit rejected' }, { status: 422 });
        }
        if (patchCalls === 4) return HttpResponse.error();
        const body = (await request.json()) as {
          route: { name?: string | null; notes?: string | null };
        };
        routes = routes.map((r) => (r.id === 50 ? { ...r, ...body.route } : r));
        return HttpResponse.json(routes[0]);
      }),
      http.delete('/api/v1/staff/cartographer/route_plans/10/team_assignments/1', () => {
        teams = teams.map((team) =>
          team.id === 1 ? { ...team, route_id: null, route_name: null } : team,
        );
        return new HttpResponse(null, { status: 204 });
      }),
      http.post('/api/v1/staff/cartographer/route_plans/10/team_assignments/auto_assign', () => {
        teams = teams.map((team) =>
          team.id === 1 ? { ...team, route_id: 50, route_name: 'North Loop' } : team,
        );
        return HttpResponse.json({
          assigned_count: 1,
          clusters_placed: 1,
          route_counts: { '50': 2 },
          warnings: ['North Loop has 2 teams (estimated capacity: 1)'],
        });
      }),
      http.delete('/api/v1/staff/cartographer/route_plans/10/team_assignments/clear', () => {
        teams = teams.map((team) => ({ ...team, route_id: null, route_name: null }));
        return HttpResponse.json({ deleted_count: 1 });
      }),
    );

    renderBoard();
    const routeCard = await screen.findByTestId('route-column-50');

    // Distance & Path toggles.
    expect(within(routeCard).queryByText('2.75 mi')).not.toBeInTheDocument();
    expect(within(routeCard).queryByText('CL')).not.toBeInTheDocument();
    await toggleDisplayOption('Show route distance');
    expect(within(routeCard).getByText('2.75 mi')).toBeInTheDocument();
    await toggleDisplayOption('Show stop path');
    expect(within(routeCard).getByText('CL')).toHaveAttribute('title', 'Cobra Lounge');
    expect(within(routeCard).getByText('FSB')).toHaveAttribute('title', 'Five Star Bar');
    expect(within(routeCard).getByText('EB')).toHaveAttribute('title', 'Empty Bottle');

    // Inline edit route name & notes (success then 422 error).
    await userEvent.click(within(routeCard).getByRole('button', { name: 'Edit name' }));
    const nameInput = within(routeCard).getByLabelText('Edit name');
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, 'Renamed Loop');
    await userEvent.click(within(routeCard).getByRole('button', { name: 'Save' }));
    expect(await within(routeCard).findByRole('heading', { name: 'Renamed Loop' })).toBeInTheDocument();

    await userEvent.click(within(routeCard).getByRole('button', { name: 'Flat path' }));
    const notesInput = within(routeCard).getByLabelText('Add notes');
    await userEvent.clear(notesInput);
    await userEvent.type(notesInput, 'Curb alert');
    await userEvent.click(within(routeCard).getByRole('button', { name: 'Save' }));
    expect(await within(routeCard).findByRole('button', { name: 'Curb alert' })).toBeInTheDocument();

    await userEvent.click(within(routeCard).getByRole('button', { name: 'Curb alert' }));
    await userEvent.click(within(routeCard).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Route edit rejected');
    await userEvent.click(within(routeCard).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Could not update route.'));
    await userEvent.click(within(routeCard).getByRole('button', { name: 'Cancel' }));

    // Quick × unassign button on assigned team card.
    await userEvent.click(screen.getByRole('button', { name: 'Unassign Alpha Dogs' }));
    await waitFor(() =>
      expect(within(screen.getByTestId('unassigned-tray')).getByText('Alpha Dogs')).toBeInTheDocument(),
    );

    // Auto-assign displays warnings banner and clear-all dismisses it.
    await userEvent.click(screen.getByRole('button', { name: 'Auto-assign unassigned' }));
    expect(await screen.findByText('Auto-assign notices')).toBeInTheDocument();
    expect(screen.getByText('North Loop has 2 teams (estimated capacity: 1)')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Unassign all' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Unassign all' }));
    await waitFor(() => expect(screen.queryByText('Auto-assign notices')).not.toBeInTheDocument());
  });

  it('previews sequential bib numbers on Auto-fill hover/focus and applies via POST bibs/auto_fill', async () => {
    const plan = makeRoutePlan({ id: 10, race_id: 1, name: 'Main Plan' });
    const teams = [
      makeBoardTeam({ id: 1, name: 'Alpha Dogs', bib_number: null, assigned_team_number: 10 }),
      makeBoardTeam({ id: 2, name: 'Beta Pack', bib_number: 7, assigned_team_number: 11 }),
    ];
    let attempt = 0;

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/10/team_assignments', () =>
        HttpResponse.json(makeTeamAssignmentsResponse({ teams, routes: [] })),
      ),
      http.post('/api/v1/staff/cartographer/races/1/bibs/auto_fill', async ({ request }) => {
        attempt += 1;
        const body = (await request.json()) as { start_number: number; team_ids: number[] };
        if (attempt === 1) {
          return HttpResponse.json({ error: 'Collision detected' }, { status: 422 });
        }
        return HttpResponse.json({
          assigned_count: body.team_ids.length,
          assignments: { '1': body.start_number, '2': body.start_number + 1 },
        });
      }),
    );

    renderBoard();
    await userEvent.click(await screen.findByRole('button', { name: 'Assign bibs' }));

    const autoBtn = await screen.findByRole('button', { name: 'Auto-fill' });
    const startInput = screen.getByLabelText('Starting bib #');
    const alphaBib = screen.getByLabelText('Bib for Alpha Dogs');
    const betaBib = screen.getByLabelText('Bib for Beta Pack');

    expect(autoBtn).toBeDisabled();
    await userEvent.type(startInput, '0');
    expect(autoBtn).toBeDisabled();
    await userEvent.clear(startInput);
    await userEvent.type(startInput, 'abc');
    expect(autoBtn).toBeDisabled();

    await userEvent.clear(startInput);
    await userEvent.type(startInput, '101');
    expect(autoBtn).not.toBeDisabled();

    fireEvent.mouseEnter(autoBtn);
    expect(alphaBib).toHaveValue('101');
    expect(betaBib).toHaveValue('102');
    expect(alphaBib).toHaveAttribute('data-preview', 'true');

    fireEvent.mouseLeave(autoBtn);
    expect(alphaBib).toHaveValue('');
    expect(betaBib).toHaveValue('7');
    expect(alphaBib).not.toHaveAttribute('data-preview');

    fireEvent.focus(autoBtn);
    expect(alphaBib).toHaveValue('101');
    fireEvent.blur(autoBtn);
    expect(alphaBib).toHaveValue('');

    await userEvent.click(autoBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent('Collision detected');

    await userEvent.click(autoBtn);
    expect(await screen.findByText('Auto-filled 2 bib(s) starting at #101.')).toBeInTheDocument();
    expect(alphaBib).toHaveValue('101');
    expect(betaBib).toHaveValue('102');
  });
  it('auto-assigns from the drift banner in one click and toggles the split buddies pill', async () => {
    const plan = makeRoutePlan({ id: 10, race_id: 1, name: 'Main Plan' });
    let teams = [
      makeBoardTeam({ id: 1, name: 'Alpha Dogs', route_id: null, split_buddy_ids: [2] }),
      makeBoardTeam({ id: 2, name: 'Beta Pack', route_id: 50, route_name: 'North Loop', split_buddy_ids: [1] }),
      makeBoardTeam({ id: 3, name: 'Gamma Crew', route_id: null, split_buddy_ids: [] }),
    ];
    let autoCalls = 0;
    let releaseAuto!: () => void;

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/10/team_assignments', () =>
        HttpResponse.json(
          makeTeamAssignmentsResponse({
            teams,
            routes: [makeBoardRoute({ id: 50, name: 'North Loop', assigned_count: teams.filter((tm) => tm.route_id === 50).length })],
            summary: {
              total_teams: 3,
              finalized_teams: 3,
              unfinalized_teams: 0,
              assigned_teams: teams.filter((tm) => tm.route_id !== null).length,
              unassigned_finalized_teams: teams.filter((tm) => tm.route_id === null).length,
              assigned_unfinalized_teams: 0,
              rookie_teams: 0,
              split_buddy_teams: teams.filter((tm) => (tm.split_buddy_ids?.length ?? 0) > 0).length,
            },
          }),
        ),
      ),
      http.post('/api/v1/staff/cartographer/route_plans/10/team_assignments/auto_assign', async () => {
        autoCalls += 1;
        await new Promise<void>((resolve) => {
          releaseAuto = resolve;
        });
        teams = teams.map((tm) => ({ ...tm, route_id: 50, route_name: 'North Loop', split_buddy_ids: [] }));
        return HttpResponse.json({ assigned_count: 2, clusters_placed: 2, route_counts: { '50': 3 } });
      }),
    );

    renderBoard();
    const banner = await screen.findByTestId('drift-banner');
    expect(banner).toHaveAttribute('role', 'status');
    expect(within(banner).getByText('2 finalized team(s) are unassigned in this plan.')).toBeInTheDocument();

    // Split buddies pill toggles the split filter on and off through the URL.
    const pill = within(banner).getByRole('button', { name: '2 split buddies' });
    expect(pill).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(pill);
    expect(pill).toHaveAttribute('aria-pressed', 'true');
    expect(currentUrl()).toContain('show=split');
    expect(screen.queryByText('Gamma Crew')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Show teams')).toHaveValue('split');
    expect(screen.getByRole('button', { name: 'Remove filter Split buddies' })).toBeInTheDocument();
    await userEvent.click(pill);
    expect(pill).toHaveAttribute('aria-pressed', 'false');
    expect(currentUrl()).not.toContain('show=');
    expect(screen.getByText('Gamma Crew')).toBeInTheDocument();

    // One click in the banner auto-assigns the new teams, showing a pending state.
    const bannerButton = within(banner).getByRole('button', { name: 'Auto-assign 2 new team(s)' });
    await userEvent.click(bannerButton);
    await waitFor(() => expect(bannerButton).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Auto-assign unassigned' })).toBeDisabled();
    releaseAuto();
    expect(await screen.findByText('Placed 2 team(s) across 2 cluster(s).')).toBeInTheDocument();
    expect(autoCalls).toBe(1);
    await waitFor(() => expect(screen.queryByTestId('drift-banner')).not.toBeInTheDocument());
  });

  it('auto-assigns only finalized teams from the drift banner even when unfinalized teams are shown', async () => {
    const plan = makeRoutePlan({ id: 10, race_id: 1, name: 'Main Plan' });
    const teams = [
      makeBoardTeam({ id: 1, name: 'Alpha Dogs', route_id: null }),
      makeBoardTeam({ id: 2, name: 'Beta Pack', route_id: 50, route_name: 'North Loop' }),
    ];
    const bodies: { include_unfinalized?: boolean }[] = [];

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/10/team_assignments', () =>
        HttpResponse.json(
          makeTeamAssignmentsResponse({
            teams,
            routes: [makeBoardRoute({ id: 50, name: 'North Loop', assigned_count: 1 })],
            summary: {
              total_teams: 2,
              finalized_teams: 2,
              unfinalized_teams: 0,
              assigned_teams: 1,
              unassigned_finalized_teams: 1,
              assigned_unfinalized_teams: 0,
              rookie_teams: 0,
              split_buddy_teams: 0,
            },
          }),
        ),
      ),
      http.post('/api/v1/staff/cartographer/route_plans/10/team_assignments/auto_assign', async ({ request }) => {
        bodies.push((await request.json()) as { include_unfinalized?: boolean });
        return HttpResponse.json({ assigned_count: 1, clusters_placed: 1, route_counts: { '50': 2 } });
      }),
    );

    renderBoard();
    await screen.findByTestId('drift-banner');
    await toggleDisplayOption('Show unfinalized teams');
    await userEvent.click(within(await screen.findByTestId('drift-banner')).getByRole('button', { name: 'Auto-assign 1 new team(s)' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0].include_unfinalized).toBe(false);
  });

  it('syncs search, Show teams and race filters with the URL, with chips, Clear all and the mobile Filters sheet', async () => {
    const plan = makeRoutePlan({ id: 10, race_id: 1, name: 'Main Plan' });
    const teams = [
      makeBoardTeam({ id: 1, name: 'Alpha Dogs', new_team: true, route_id: null, filter_values: { cart_theme: 'Space', division: 'Open' } }),
      makeBoardTeam({ id: 2, name: 'Beta Pack', new_team: false, route_id: 50, route_name: 'North Loop', filter_values: { cart_theme: 'Pirates', division: 'Open' } }),
      makeBoardTeam({ id: 3, name: 'Gamma Crew', new_team: true, route_id: 50, route_name: 'North Loop', filter_values: { cart_theme: 'Space', division: 'Elite' } }),
    ];

    server.use(
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/10/team_assignments', () =>
        HttpResponse.json(
          makeTeamAssignmentsResponse({
            filter_fields: ['cart_theme', 'division'],
            teams,
            routes: [makeBoardRoute({ id: 50, name: 'North Loop', assigned_count: 2 })],
          }),
        ),
      ),
    );

    // Filters arrive from the URL; an unknown filter key and a junk show value are ignored.
    renderBoard('/staff/cartographer/plans/10/teams?show=rookies&f_cart_theme=Space&f_bogus=x');
    expect(await screen.findByText('Alpha Dogs')).toBeInTheDocument();
    expect(screen.getByText('Gamma Crew')).toBeInTheDocument();
    expect(screen.queryByText('Beta Pack')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Show teams')).toHaveValue('rookies');
    expect(screen.getByLabelText('cart_theme')).toHaveValue('Space');
    expect(screen.getByText('2 teams shown')).toBeInTheDocument();
    const chipList = screen.getByRole('list', { name: 'Active filters' });
    expect(within(chipList).getAllByRole('button').map((chip) => chip.textContent)).toEqual([
      'Rookies only×',
      'cart_theme: Space×',
    ]);

    // A race filter select writes f_<field>; division narrows to one team.
    await userEvent.selectOptions(screen.getByLabelText('division'), 'Elite');
    expect(currentUrl()).toContain('f_division=Elite');
    expect(screen.queryByText('Alpha Dogs')).not.toBeInTheDocument();
    expect(screen.getByText('1 team shown')).toBeInTheDocument();

    // Removing a chip drops just that key.
    await userEvent.click(screen.getByRole('button', { name: 'Remove filter division: Elite' }));
    expect(currentUrl()).not.toContain('f_division');
    expect(screen.getByText('Alpha Dogs')).toBeInTheDocument();

    // Search writes q and shows a chip.
    await userEvent.type(screen.getByLabelText('Search teams'), 'Gamma');
    await waitFor(() => expect(currentUrl()).toContain('q=Gamma'));
    expect(screen.queryByText('Alpha Dogs')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove filter Search: Gamma' })).toBeInTheDocument();

    // Clear all empties the query and the search box.
    await userEvent.click(within(chipList.parentElement!).getByRole('button', { name: 'Clear all' }));
    expect(currentUrl()).toBe('/staff/cartographer/plans/10/teams');
    expect(screen.getByLabelText('Search teams')).toHaveValue('');
    expect(screen.getByText('Beta Pack')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Active filters' })).not.toBeInTheDocument();

    // Unassigned only hides teams that have a route.
    await userEvent.selectOptions(screen.getByLabelText('Show teams'), 'unassigned');
    expect(screen.queryByText('Beta Pack')).not.toBeInTheDocument();
    expect(screen.getByText('Alpha Dogs')).toBeInTheDocument();
    expect(within(screen.getByTestId('route-column-50')).getByText(/Drop a team here/)).toBeInTheDocument();

    // Below sm the selects live in the Filters sheet, which carries the live count.
    await userEvent.click(screen.getByRole('button', { name: 'Filters (1)' }));
    const sheet = screen.getByRole('dialog', { name: 'Filter teams' });
    expect(within(sheet).getByText('1 team shown')).toBeInTheDocument();
    await userEvent.selectOptions(within(sheet).getByLabelText('Show teams'), '');
    await userEvent.selectOptions(within(sheet).getByLabelText('cart_theme'), 'Pirates');
    expect(currentUrl()).toContain('f_cart_theme=Pirates');
    expect(within(sheet).getByText('1 team shown')).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Clear all' }));
    expect(currentUrl()).toBe('/staff/cartographer/plans/10/teams');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog', { name: 'Filter teams' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
    expect(screen.getByText('3 teams shown')).toBeInTheDocument();
  });

  it('links route headings to the route page and shows capacity badges by tone', async () => {
    const plan = makeRoutePlan({ id: 10, race_id: 1, name: 'Main Plan' });
    server.use(
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/10/team_assignments', () =>
        HttpResponse.json(
          makeTeamAssignmentsResponse({
            teams: [],
            routes: [
              makeBoardRoute({ id: 50, name: 'Under Loop', assigned_count: 1, estimated_capacity: 3 }),
              makeBoardRoute({ id: 51, name: 'Full Loop', assigned_count: 3, estimated_capacity: 3 }),
              makeBoardRoute({ id: 52, name: 'Over Loop', assigned_count: 4, estimated_capacity: 3 }),
              makeBoardRoute({ id: 53, name: 'Unknown Loop', assigned_count: 2, estimated_capacity: null }),
              makeBoardRoute({ id: 54, name: 'Legacy Loop', assigned_count: 2, estimated_capacity: undefined }),
            ],
          }),
        ),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/10/routes/52', () =>
        HttpResponse.json({ error: 'not found' }, { status: 404 }),
      ),
    );

    renderBoard();
    const under = await screen.findByTestId('route-capacity-50');
    expect(under).toHaveTextContent('1/3 cap');
    expect(under).toHaveAttribute('title', '1 team(s) assigned; estimated capacity 3');
    expect(under.className).toContain('bg-flag/50');
    expect(screen.getByTestId('route-capacity-51')).toHaveTextContent('3/3 cap');
    expect(screen.getByTestId('route-capacity-51').className).toContain('bg-amber-100');
    expect(screen.getByTestId('route-capacity-52')).toHaveTextContent('4/3 cap');
    expect(screen.getByTestId('route-capacity-52').className).toContain('bg-red-100');
    expect(screen.queryByTestId('route-capacity-53')).not.toBeInTheDocument();
    expect(screen.queryByTestId('route-capacity-54')).not.toBeInTheDocument();

    const overColumn = screen.getByTestId('route-column-52');
    const link = within(within(overColumn).getByRole('heading', { name: 'Over Loop' })).getByRole('link', {
      name: 'Over Loop',
    });
    expect(link).toHaveAttribute('href', '/staff/cartographer/plans/10/routes/52');
    await userEvent.click(link);
    expect(currentUrl()).toBe('/staff/cartographer/plans/10/routes/52');
  });

  it('preserves active URL filter values missing from current options so users can see and clear them', async () => {
    const plan = makeRoutePlan({ id: 10, race_id: 1, name: 'Main Plan' });
    server.use(
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/10/team_assignments', () =>
        HttpResponse.json(
          makeTeamAssignmentsResponse({
            filter_fields: ['cart_theme'],
            teams: [
              makeBoardTeam({
                id: 1,
                name: 'Alpha Dogs',
                filter_values: { cart_theme: 'Pirates' },
              }),
            ],
            routes: [makeBoardRoute({ id: 50, name: 'North Loop', assigned_count: 0 })],
          }),
        ),
      ),
    );

    renderBoard('/staff/cartographer/plans/10/teams?f_cart_theme=MissingValue');

    const select = await screen.findByLabelText('cart_theme');
    expect(select).toHaveValue('MissingValue');
    expect(screen.getByText('0 teams shown')).toBeInTheDocument();
    expect(screen.queryByText('Alpha Dogs')).not.toBeInTheDocument();

    await userEvent.selectOptions(select, '');
    expect(currentUrl()).toBe('/staff/cartographer/plans/10/teams');
    expect(select).toHaveValue('');
    expect(screen.getByText('Alpha Dogs')).toBeInTheDocument();
    expect(screen.getByText('1 team shown')).toBeInTheDocument();
  });
});
