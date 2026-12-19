import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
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

function renderBoard(path = '/staff/cartographer/plans/10/teams') {
  const qc = new QueryClient({ defaultOptions: queryConfig });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/staff/cartographer/*" element={<CartographerShellRoute />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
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

    // Toggle unfinalized teams on.
    await userEvent.click(screen.getByLabelText('Show unfinalized teams'));
    expect(await screen.findByText('Gamma Crew')).toBeInTheDocument();

    // Search filters by name.
    await userEvent.type(screen.getByLabelText('Search teams'), 'Beta');
    expect(screen.queryByText('Alpha Dogs')).not.toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Search teams'));

    // Move Beta Pack to unassigned via select, then drag Alpha Dogs onto North Loop.
    await userEvent.selectOptions(screen.getByLabelText('Assign route for Beta Pack'), '');
    await waitFor(() =>
      expect(within(screen.getByTestId('unassigned-tray')).getByText('Beta Pack')).toBeInTheDocument(),
    );

    const alphaCard = within(screen.getByTestId('unassigned-tray')).getByText('Alpha Dogs').closest('li')!;
    fireEvent.dragStart(alphaCard);
    fireEvent.dragOver(screen.getByTestId('route-column-50'));
    fireEvent.drop(screen.getByTestId('route-column-50'));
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
});
