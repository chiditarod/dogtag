import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { CartographerPlanLocation } from '../types';
import { queryConfig } from '@/lib/react-query';
import { server } from '@/test/server';
import { CartographerShellRoute } from '../routes/cartographer-shell-route';
import { computeSuggestedBalancedCount } from './operation-panel';
import {
  makeJob,
  makeLeg,
  makeRouteDetail,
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

describe('Cartographer Routes workspace and Help page', () => {
  it('sorts routes, toggles proportional legs, syncs selection, edits name/notes, creates a 1-leg custom route, and bulk deletes', async () => {
    const plan = makeRoutePlan({ id: 10, start_id: 1, finish_id: 4 });
    let routes = [
      makeRouteSummary({ id: 50, name: 'Zulu', distance: 5, rarity_score: 0.2, selected: false }),
      makeRouteSummary({ id: 51, name: null, distance: 2, rarity_score: null, selected: true }),
    ];

    let createdPayload: { name?: string; location_ids: number[]; selected?: boolean } | null = null;
    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/routes', () =>
        HttpResponse.json({ routes }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
      http.get('/api/v1/staff/cartographer/legs', () =>
        HttpResponse.json({
          count: 2,
          legs: [
            makeLeg({ id: 1, start: { id: 1, name: 'Cobra Lounge' }, finish: { id: 4, name: 'Empty Bottle' }, distance: 1609 }),
            makeLeg({ id: 2, start: { id: 1, name: 'Cobra Lounge' }, finish: { id: 2, name: 'Five Star Bar' }, distance: 800 }),
          ],
        }),
      ),
      http.post('/api/v1/staff/cartographer/route_plans/10/routes/bulk_select', async ({ request }) => {
        const { ids } = (await request.json()) as { ids: number[] };
        const idSet = new Set(ids);
        routes = routes.map((r) => ({ ...r, selected: idSet.has(r.id) }));
        return HttpResponse.json({ selected_ids: ids });
      }),
      http.patch('/api/v1/staff/cartographer/route_plans/10/routes/:routeId', async ({ params, request }) => {
        const routeId = Number(params.routeId);
        const { route } = (await request.json()) as {
          route: { name?: string | null; notes?: string | null; selected?: boolean };
        };
        routes = routes.map((r) => (r.id === routeId ? { ...r, ...route } : r));
        return HttpResponse.json(routes.find((r) => r.id === routeId));
      }),
      http.post('/api/v1/staff/cartographer/route_plans/10/routes', async ({ request }) => {
        const body = (await request.json()) as {
          route: { name?: string; location_ids: number[]; selected?: boolean };
        };
        createdPayload = body.route;
        const created = makeRouteDetail({
          id: 99,
          name: 'Shortcut',
          custom: true,
          selected: body.route.selected ?? false,
        });
        routes = [...routes, created];
        return HttpResponse.json(created, { status: 201 });
      }),
      http.delete('/api/v1/staff/cartographer/route_plans/10/routes/bulk_destroy', async ({ request }) => {
        const body = (await request.json()) as { all?: boolean; ids?: number[] };
        if (body.all) {
          routes = [];
        } else {
          const remove = new Set(body.ids ?? []);
          routes = routes.filter((r) => !remove.has(r.id));
        }
        return HttpResponse.json({ deleted_count: 1 });
      }),
    );

    renderShell('/staff/cartographer/plans/10');
    expect(await screen.findByText('Zulu')).toBeInTheDocument();

    // Sort by selected, name, distance, rarity.
    await userEvent.click(screen.getByRole('button', { name: 'Sort by selected' }));
    await userEvent.click(screen.getByRole('button', { name: 'Name' }));
    await userEvent.click(screen.getByRole('button', { name: 'Name' }));
    await userEvent.click(screen.getByRole('button', { name: 'Distance' }));
    await userEvent.click(screen.getByRole('button', { name: 'Rarity' }));

    // Proportional legs is a labeled checkbox.
    const proportional = screen.getByLabelText('Proportional legs');
    expect(proportional).not.toBeChecked();
    await userEvent.click(proportional);
    expect(proportional).toBeChecked();
    expect(screen.getAllByText('1.00 mi').length).toBeGreaterThan(0);

    // Inline edit notes cancel and save on first row.
    const noteButtons = screen.getAllByRole('button', { name: 'Add notes' });
    await userEvent.click(noteButtons[0]);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Add notes' })[0]);
    await userEvent.type(screen.getByLabelText('Add notes'), 'Flat stretch');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Flat stretch')).toBeInTheDocument();

    // Toggle individual route checkbox (route 51 starts selected, so Zulu makes 2), cancel delete, then toggle all off/on/off.
    await userEvent.click(screen.getByLabelText('Select Zulu'));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Delete selected (2)' })).toBeInTheDocument(),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Delete selected (2)' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByLabelText('Select all routes'));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Delete selected/ })).not.toBeInTheDocument(),
    );
    await userEvent.click(screen.getByLabelText('Select all routes'));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Delete selected (2)' })).toBeInTheDocument(),
    );
    await userEvent.click(screen.getByLabelText('Select all routes'));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Delete selected/ })).not.toBeInTheDocument(),
    );

    // Create custom route: add checkpoint, undo, verify select-on-create toggle, then submit 1-leg direct route.
    await userEvent.click(screen.getByRole('button', { name: 'Create custom route' }));
    expect(await screen.findByText('Direct start-to-finish leg available.')).toBeInTheDocument();
    const selectCheckbox = screen.getByLabelText('Select route for team assignments');
    expect(selectCheckbox).toBeChecked();
    await userEvent.click(selectCheckbox);
    expect(selectCheckbox).not.toBeChecked();
    await userEvent.click(selectCheckbox);
    expect(selectCheckbox).toBeChecked();
    await userEvent.selectOptions(screen.getByLabelText('Add checkpoint'), '2');
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await userEvent.type(screen.getByLabelText('Route name (optional)'), 'Shortcut');
    await userEvent.click(screen.getByRole('button', { name: 'Create route' }));
    expect(await screen.findByText('Shortcut')).toBeInTheDocument();
    expect(createdPayload).toEqual({ name: 'Shortcut', location_ids: [], selected: true });

    // Bulk delete all.
    await userEvent.click(screen.getByRole('button', { name: 'Delete all' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText(/No complete routes yet/)).toBeInTheDocument();
  });

  it('shows route detail with zoomable map error fallback, CSV download, inline edit, and delete', async () => {
    const plan = makeRoutePlan({ id: 10, name: 'Main Plan' });
    let route = makeRouteDetail({ id: 50, name: 'Alpha Route', notes: 'Easy start' });

    const createObjectURL = vi.fn(() => 'blob:route-csv');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
    let exportAttempt = 0;

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/routes/50', () => HttpResponse.json(route)),
      http.get('/api/v1/staff/cartographer/route_plans/10/routes', () => HttpResponse.json({ routes: [] })),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () => HttpResponse.json({ exports: [] })),
      http.post('/api/v1/staff/cartographer/route_plans/10/exports', () => {
        exportAttempt += 1;
        if (exportAttempt === 1) {
          return HttpResponse.json({ error: 'PDF failed' }, { status: 422 });
        }
        return HttpResponse.json(
          makeJob({
            id: 41,
            status: 'completed',
            message: 'Generated route-50.pdf',
            metadata: { export_id: 31, filename: 'route-50.pdf' },
          }),
          { status: 202 },
        );
      }),
      http.get('/api/v1/staff/cartographer/jobs/41', () =>
        HttpResponse.json(
          makeJob({
            id: 41,
            status: 'completed',
            message: 'Generated route-50.pdf',
            metadata: { export_id: 31, filename: 'route-50.pdf' },
          }),
        ),
      ),
      http.patch('/api/v1/staff/cartographer/route_plans/10/routes/50', async ({ request }) => {
        const body = (await request.json()) as { route: { name?: string | null; notes?: string | null } };
        route = { ...route, ...body.route };
        return HttpResponse.json(route);
      }),
      http.delete('/api/v1/staff/cartographer/route_plans/10/routes/50', () =>
        new HttpResponse(null, { status: 204 }),
      ),
    );

    renderShell('/staff/cartographer/plans/10/routes/50');
    expect(await screen.findByRole('heading', { name: 'Alpha Route' })).toBeInTheDocument();

    // Each leg's From and To venues link to their location pages.
    expect(screen.getByRole('link', { name: 'Cobra Lounge' })).toHaveAttribute(
      'href',
      '/staff/cartographer/locations/1',
    );
    const fiveStar = screen.getAllByRole('link', { name: 'Five Star Bar' });
    expect(fiveStar).toHaveLength(2);
    for (const link of fiveStar) {
      expect(link).toHaveAttribute('href', '/staff/cartographer/locations/2');
    }
    expect(screen.getByRole('link', { name: 'Empty Bottle' })).toHaveAttribute(
      'href',
      '/staff/cartographer/locations/4',
    );
    // The map and Stop visuals filmstrip are still there.
    expect(screen.getByRole('heading', { name: 'Stop visuals' })).toBeInTheDocument();

    // Map defaults to auto-fit (no zoom param); +/- step from 14, Auto resets, error shows fallback.
    const mapImg = screen.getByAltText('Map of Alpha Route');
    expect(mapImg).toHaveAttribute(
      'src',
      '/api/v1/staff/cartographer/route_plans/10/routes/50/map_image',
    );
    expect(screen.getByText('Auto fit')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(mapImg).toHaveAttribute('src', expect.stringContaining('zoom=15'));
    await userEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(mapImg).toHaveAttribute('src', expect.stringContaining('zoom=14'));
    await userEvent.click(screen.getByRole('button', { name: 'Auto' }));
    expect(mapImg.getAttribute('src')).not.toContain('zoom=');
    fireEvent.error(mapImg);
    expect(await screen.findByRole('alert')).toHaveTextContent('Map preview could not be loaded.');

    // Download PDF handles 422 error then completed export link.
    await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(await screen.findByText('PDF failed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(await screen.findByRole('link', { name: 'Download route-50.pdf' })).toHaveAttribute(
      'href',
      '/api/v1/staff/cartographer/exports/31/download',
    );

    // CSV download links directly to the server export endpoint.
    expect(screen.getByRole('link', { name: 'Download CSV' })).toHaveAttribute(
      'href',
      '/api/v1/staff/cartographer/route_plans/10/routes/export_csv?ids=50',
    );

    // Inline name and notes update.
    await userEvent.click(screen.getByRole('button', { name: 'Edit name' }));
    const input = screen.getByLabelText('Edit name');
    await userEvent.clear(input);
    await userEvent.type(input, 'Renamed Route');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('heading', { name: 'Renamed Route' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Easy start' }));
    const notesInput = screen.getByLabelText('Add notes');
    await userEvent.clear(notesInput);
    await userEvent.type(notesInput, 'Updated note');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('button', { name: 'Updated note' })).toBeInTheDocument();

    // Delete route (Cancel first, then confirm) navigates back to plan.
    await userEvent.click(screen.getByRole('button', { name: 'Delete route' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete route' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('heading', { name: 'Main Plan' })).toBeInTheDocument();
  });

  it('lazily previews stops from the Stop visuals filmstrip', async () => {
    const plan = makeRoutePlan({ id: 10, name: 'Main Plan' });
    const base = makeRouteDetail({ id: 50, name: 'Alpha Route' });
    const legs = base.legs.map((leg, index) =>
      index === 2
        ? {
            ...leg,
            finish: {
              ...leg.finish,
              geocoded: false,
              lat: null,
              lng: null,
              map_image_url: null,
              street_view_image_url: null,
            },
          }
        : leg,
    );
    const route = { ...base, legs };

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/routes/50', () => HttpResponse.json(route)),
    );

    renderShell('/staff/cartographer/plans/10/routes/50');
    expect(await screen.findByRole('heading', { name: 'Stop visuals' })).toBeInTheDocument();

    const start = screen.getByRole('button', { name: /^S\s*Cobra Lounge/ });
    const cp1 = screen.getByRole('button', { name: /^CP1\s*Five Star Bar/ });
    expect(screen.getByRole('button', { name: /^CP2\s*Phyllis Musical Inn/ })).toBeInTheDocument();
    const finish = screen.getByRole('button', { name: /^F\s*Empty Bottle/ });

    // Collapsed: prompt only, no stop previews mounted.
    expect(
      screen.getByText('Select a stop above to preview its map and Street View.'),
    ).toBeInTheDocument();
    expect(screen.queryByAltText(/^Area map of /)).not.toBeInTheDocument();
    expect(screen.queryByAltText(/^Street View of /)).not.toBeInTheDocument();
    expect(start).toHaveAttribute('aria-pressed', 'false');

    // Selecting a stop mounts its visuals and a link to the venue.
    await userEvent.click(start);
    expect(start).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByAltText('Area map of Cobra Lounge')).toHaveAttribute(
      'src',
      '/api/v1/staff/cartographer/locations/1/map_image?v=1766102400',
    );
    expect(screen.getByAltText('Street View of Cobra Lounge')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View location details' })).toHaveAttribute(
      'href',
      '/staff/cartographer/locations/1',
    );
    expect(
      screen.queryByText('Select a stop above to preview its map and Street View.'),
    ).not.toBeInTheDocument();

    // Another stop replaces it.
    await userEvent.click(cp1);
    expect(start).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByAltText('Area map of Cobra Lounge')).not.toBeInTheDocument();
    expect(screen.getByAltText('Area map of Five Star Bar')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View location details' })).toHaveAttribute(
      'href',
      '/staff/cartographer/locations/2',
    );

    // An ungeocoded stop shows the neutral card.
    await userEvent.click(finish);
    expect(screen.getByText('Not geocoded yet')).toBeInTheDocument();
    expect(screen.queryByAltText('Area map of Empty Bottle')).not.toBeInTheDocument();

    // Clicking the active pill collapses back to the prompt.
    await userEvent.click(finish);
    expect(
      screen.getByText('Select a stop above to preview its map and Street View.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Not geocoded yet')).not.toBeInTheDocument();
  });

  it('keeps Start and Finish apart in the filmstrip of a loop route', async () => {
    const plan = makeRoutePlan({ id: 10, name: 'Main Plan' });
    const base = makeRouteDetail({ id: 50, name: 'Loop Route' });
    const home = base.legs[0].start;
    const route = {
      ...base,
      legs: [
        { ...base.legs[0] },
        { ...base.legs[1], finish: home },
      ],
    };

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/routes/50', () => HttpResponse.json(route)),
    );

    renderShell('/staff/cartographer/plans/10/routes/50');
    const start = await screen.findByRole('button', { name: /^S\s*Cobra Lounge/ });
    const finish = screen.getByRole('button', { name: /^F\s*Cobra Lounge/ });

    await userEvent.click(start);
    expect(start).toHaveAttribute('aria-pressed', 'true');
    expect(finish).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(finish);
    expect(start).toHaveAttribute('aria-pressed', 'false');
    expect(finish).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: 'F: Cobra Lounge' })).toBeInTheDocument();

    await userEvent.click(finish);
    expect(finish).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByAltText('Area map of Cobra Lounge')).not.toBeInTheDocument();
  });

  it('requires at least one checkpoint for a loop custom route and handles detail error retry', async () => {
    const loopPlan = makeRoutePlan({ id: 20, start_id: 1, finish_id: 1 });
    server.use(
      http.get('/api/v1/staff/cartographer/route_plans/20', () => HttpResponse.json(loopPlan)),
      http.get('/api/v1/staff/cartographer/route_plans/20/routes', () =>
        HttpResponse.json({ routes: [] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/20/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
      http.get('/api/v1/staff/cartographer/legs', () => HttpResponse.json({ count: 0, legs: [] })),
      http.get('/api/v1/staff/cartographer/route_plans/20/routes/99', () =>
        HttpResponse.json({ error: 'boom' }, { status: 500 }),
      ),
    );

    const loop = renderShell('/staff/cartographer/plans/20?tab=routes');
    await userEvent.click(await screen.findByRole('button', { name: 'Create custom route' }));
    expect(
      await screen.findByText('Add at least one checkpoint to return to the start location.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create route' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    loop.unmount();

    renderShell('/staff/cartographer/plans/20/routes/99');
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('optimistically toggles route selection and rolls back plus refetches when PATCH fails', async () => {
    const plan = makeRoutePlan({ id: 10, start_id: 1, finish_id: 4 });
    const routes = [
      makeRouteSummary({ id: 50, name: 'Zulu', distance: 5, rarity_score: 0.2, selected: false }),
    ];
    let getCount = 0;
    let rejectPatch!: () => void;

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/routes', () => {
        getCount += 1;
        return HttpResponse.json({ routes });
      }),
      http.get('/api/v1/staff/cartographer/legs', () => HttpResponse.json({ legs: [] })),
      http.get('/api/v1/staff/cartographer/locations', () => HttpResponse.json({ locations: [] })),
      http.patch('/api/v1/staff/cartographer/route_plans/10/routes/50', async () => {
        await new Promise<void>((resolve) => {
          rejectPatch = resolve;
        });
        return HttpResponse.json({ error: 'save failed' }, { status: 500 });
      }),
    );

    renderShell('/staff/cartographer/plans/10');
    const checkbox = await screen.findByLabelText('Select Zulu');
    expect(checkbox).not.toBeChecked();
    const initialGets = getCount;

    await userEvent.click(checkbox);
    await waitFor(() => expect(checkbox).toBeChecked());

    rejectPatch();
    await waitFor(() => expect(checkbox).not.toBeChecked());
    await waitFor(() => expect(getCount).toBeGreaterThan(initialGets));
  });

  it('renders the converged Dogtag Help page without CSV upload instructions', async () => {
    renderShell('/staff/cartographer/help');
    expect(
      await screen.findByRole('heading', { name: 'Getting started with Cartographer' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/no spreadsheet exports or CSV uploads required/i)).toBeInTheDocument();
  });

  it('exports partial selected routes via POST export_csv and surfaces errors', async () => {
    const plan = makeRoutePlan({ id: 10, start_id: 1, finish_id: 4 });
    const routes = [
      makeRouteSummary({ id: 50, name: 'Zulu', selected: true }),
      makeRouteSummary({ id: 51, name: 'Yankee', selected: false }),
    ];
    let postedIds: number[] | null = null;
    let attempt = 0;

    const createObjectURL = vi.fn(() => 'blob:partial-csv');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/routes', () =>
        HttpResponse.json({ routes }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
      http.post('/api/v1/staff/cartographer/route_plans/10/routes/export_csv', async ({ request }) => {
        attempt += 1;
        const body = (await request.json()) as { ids: number[] };
        postedIds = body.ids;
        if (attempt === 1) {
          return new HttpResponse('Route ID,Name\n50,Zulu\n', {
            status: 200,
            headers: { 'Content-Type': 'text/csv' },
          });
        }
        return HttpResponse.json({ error: 'CSV failed' }, { status: 422 });
      }),
    );

    renderShell('/staff/cartographer/plans/10');
    const exportBtn = await screen.findByRole('button', { name: 'Export CSV' });
    await userEvent.click(exportBtn);
    await waitFor(() => expect(postedIds).toEqual([50]));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:partial-csv');

    await userEvent.click(exportBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent('CSV failed');
    clickSpy.mockRestore();
  });

  it('handles fast consecutive route selection toggles and rolls back when a PATCH fails', async () => {
    const plan = makeRoutePlan({ id: 10, start_id: 1, finish_id: 4 });
    const routes = [
      makeRouteSummary({ id: 50, name: 'Zulu', selected: false }),
      makeRouteSummary({ id: 51, name: 'Yankee', selected: false }),
    ];
    let resolveFirst!: () => void;
    let rejectSecond!: () => void;
    let getCount = 0;

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/routes', () => {
        getCount += 1;
        return HttpResponse.json({ routes });
      }),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
      http.patch('/api/v1/staff/cartographer/route_plans/10/routes/50', async () => {
        await new Promise<void>((resolve) => {
          resolveFirst = resolve;
        });
        return HttpResponse.json({ ...routes[0], selected: true });
      }),
      http.patch('/api/v1/staff/cartographer/route_plans/10/routes/51', async () => {
        await new Promise<void>((resolve) => {
          rejectSecond = resolve;
        });
        return HttpResponse.json({ error: 'second failed' }, { status: 500 });
      }),
    );

    renderShell('/staff/cartographer/plans/10');
    const zulu = await screen.findByLabelText('Select Zulu');
    const yankee = screen.getByLabelText('Select Yankee');
    const initialGets = getCount;

    await userEvent.click(zulu);
    await userEvent.click(yankee);
    await waitFor(() => {
      expect(zulu).toBeChecked();
      expect(yankee).toBeChecked();
    });

    rejectSecond();
    resolveFirst();
    await waitFor(() => expect(getCount).toBeGreaterThan(initialGets));
    await waitFor(() => expect(yankee).not.toBeChecked());
  });

  it('loads more than 500 legs in CreateRouteModal without truncating checkpoints', async () => {
    const plan = makeRoutePlan({
      id: 10,
      start_id: 1,
      finish_id: 4,
      locations: [
        { id: 1, name: 'Cobra Lounge', street_address: '235 N Ashland', geocoded: true },
        { id: 4, name: 'Empty Bottle', street_address: '1035 N Western', geocoded: true },
        { id: 649, name: 'Far Checkpoint', street_address: '999 N Far', geocoded: true },
      ],
    });
    const manyLegs = Array.from({ length: 550 }, (_, idx) => {
      const stopId = idx + 100;
      return makeLeg({
        id: idx + 1,
        start: { id: 1, name: 'Cobra Lounge' },
        finish: { id: stopId, name: stopId === 649 ? 'Far Checkpoint' : `Checkpoint ${stopId}` },
        distance: 500 + idx,
      });
    });

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/routes', () =>
        HttpResponse.json({ routes: [] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
      http.get('/api/v1/staff/cartographer/legs', ({ request }) => {
        const planParam = new URL(request.url).searchParams.get('route_plan_id');
        expect(planParam).toBe('10');
        return HttpResponse.json({ count: manyLegs.length, legs: manyLegs });
      }),
    );

    renderShell('/staff/cartographer/plans/10?tab=routes');
    await userEvent.click(await screen.findByRole('button', { name: 'Create custom route' }));
    const select = await screen.findByLabelText('Add checkpoint');
    await waitFor(() =>
      expect(screen.getByRole('option', { name: /Far Checkpoint/ })).toBeInTheDocument(),
    );
    await userEvent.selectOptions(select, '649');
    expect(screen.getByText('FC')).toBeInTheDocument();
  });

  it('resumes an active plan operation job on mount via GET /jobs', async () => {
    const plan = makeRoutePlan({ id: 10, start_id: 1, finish_id: 4 });
    server.use(
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/routes', () =>
        HttpResponse.json({ routes: [] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
      http.get('/api/v1/staff/cartographer/jobs', ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get('route_plan_id') === '10') {
          return HttpResponse.json({
            jobs: [
              makeJob({
                id: 88,
                route_plan_id: 10,
                job_type: 'generate_routes',
                status: 'running',
                message: 'Generating routes in background',
              }),
            ],
          });
        }
        return HttpResponse.json({ jobs: [] });
      }),
      http.get('/api/v1/staff/cartographer/jobs/88', () =>
        HttpResponse.json(
          makeJob({
            id: 88,
            route_plan_id: 10,
            job_type: 'generate_routes',
            status: 'running',
            progress: 2,
            total: 10,
            percent_complete: 20,
            message: 'Generating routes in background',
          }),
        ),
      ),
    );

    renderShell('/staff/cartographer/plans/10?tab=routes');
    expect(await screen.findByText('Generating routes in background')).toBeInTheDocument();
  });
  it('suggests a balanced route count from the team limit and the smallest checkpoint capacity', () => {
    const loc = (id: number, caps: Partial<CartographerPlanLocation> = {}): CartographerPlanLocation => ({
      id,
      name: `Loc ${id}`,
      street_address: null,
      geocoded: true,
      ...caps,
    });
    const base = { start_id: 1, finish_id: 4, max_teams: 150, people_per_team: 5 };

    // Checkpoints 2 and 3 (start/finish skipped): smallest ideal 100 -> 20 teams -> 150/20 = 8.
    const plan = {
      ...base,
      locations: [
        loc(1, { ideal_capacity: 10 }),
        loc(2, { ideal_capacity: 100, max_capacity: 400 }),
        loc(3, { ideal_capacity: 250 }),
        loc(4, { ideal_capacity: 10 }),
      ],
    };
    expect(computeSuggestedBalancedCount(plan, 40)).toBe(8);
    // Clamped to the generated routes.
    expect(computeSuggestedBalancedCount(plan, 5)).toBe(5);
    // Never below 1, even with nothing generated.
    expect(computeSuggestedBalancedCount(plan, 0)).toBe(1);

    // Max capacity stands in when ideal is missing or zero; people_per_team defaults to 5.
    expect(
      computeSuggestedBalancedCount(
        { ...base, people_per_team: null, locations: [loc(1), loc(2, { ideal_capacity: 0, max_capacity: 50 }), loc(4)] },
        40,
      ),
    ).toBe(15);

    // A capacity smaller than one team still holds one team.
    expect(
      computeSuggestedBalancedCount({ ...base, max_teams: 3, locations: [loc(2, { max_capacity: 2 })] }, 40),
    ).toBe(3);

    // Only start/finish in the pool: they count as the checkpoints.
    expect(
      computeSuggestedBalancedCount(
        { ...base, locations: [loc(1, { ideal_capacity: 500 }), loc(4, { ideal_capacity: 750 })] },
        40,
      ),
    ).toBe(2);

    // No capacities, or no team limit: min(generated, 8).
    expect(computeSuggestedBalancedCount({ ...base, locations: [loc(2), loc(3)] }, 20)).toBe(8);
    expect(computeSuggestedBalancedCount({ ...base, locations: [loc(2), loc(3)] }, 3)).toBe(3);
    expect(
      computeSuggestedBalancedCount({ ...base, max_teams: null, locations: plan.locations }, 20),
    ).toBe(8);
    expect(computeSuggestedBalancedCount({ ...base, locations: undefined }, 0)).toBe(1);
  });

  it('searches routes by name, notes or stop, narrows with Show, and explains rarity', async () => {
    const plan = makeRoutePlan({ id: 10, start_id: 1, finish_id: 4 });
    const routes = [
      makeRouteSummary({ id: 50, name: 'Zulu', notes: 'Hilly', selected: true }),
      makeRouteSummary({
        id: 51,
        name: 'Yankee',
        selected: false,
        location_sequence: [
          { id: 1, name: 'Cobra Lounge' },
          { id: 7, name: 'Hideout' },
          { id: 4, name: 'Empty Bottle' },
        ],
      }),
      makeRouteSummary({ id: 52, name: 'Xray', custom: true, selected: false }),
    ];
    server.use(
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/routes', () =>
        HttpResponse.json({ routes }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
    );

    renderShell('/staff/cartographer/plans/10');
    expect(await screen.findByText('Zulu')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'About rarity' })).toBeInTheDocument();

    // A stop name matches (debounced search).
    await userEvent.type(screen.getByLabelText('Search routes'), 'hideout');
    await waitFor(() => expect(screen.queryByText('Zulu')).not.toBeInTheDocument());
    expect(screen.getByText('Yankee')).toBeInTheDocument();
    expect(screen.getAllByText('Showing 1 of 3 routes').length).toBeGreaterThan(0);

    // Notes match too; a miss says so.
    await userEvent.clear(screen.getByLabelText('Search routes'));
    await userEvent.type(screen.getByLabelText('Search routes'), 'hilly');
    await waitFor(() => expect(screen.queryByText('Yankee')).not.toBeInTheDocument());
    expect(screen.getByText('Zulu')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Search routes'));
    await userEvent.type(screen.getByLabelText('Search routes'), 'nowhere');
    expect(await screen.findByText('No routes match this search.')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Search routes'));
    await waitFor(() => expect(screen.getByText('Yankee')).toBeInTheDocument());

    // Show: selected only, custom only, all.
    const show = screen.getByLabelText('Show');
    await userEvent.selectOptions(show, 'selected');
    expect(screen.getByText('Zulu')).toBeInTheDocument();
    expect(screen.queryByText('Yankee')).not.toBeInTheDocument();
    expect(screen.queryByText('Xray')).not.toBeInTheDocument();
    await userEvent.selectOptions(show, 'custom');
    expect(screen.getByText('Xray')).toBeInTheDocument();
    expect(screen.queryByText('Zulu')).not.toBeInTheDocument();
    await userEvent.selectOptions(show, 'all');
    expect(screen.getByText('Yankee')).toBeInTheDocument();
    expect(screen.queryByText(/Showing \d+ of/)).not.toBeInTheDocument();
  });

  it('selects and clears only the routes the current filter shows', async () => {
    const plan = makeRoutePlan({ id: 10, start_id: 1, finish_id: 4 });
    const routes = [
      makeRouteSummary({ id: 50, name: 'Zulu', selected: false }),
      makeRouteSummary({ id: 51, name: 'Yankee', selected: false }),
      makeRouteSummary({ id: 52, name: 'Xray', custom: true, selected: false }),
    ];
    const posted: number[][] = [];
    server.use(
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/routes', () =>
        HttpResponse.json({ routes }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
      http.post('/api/v1/staff/cartographer/route_plans/10/routes/bulk_select', async ({ request }) => {
        const body = (await request.json()) as { ids: number[] };
        posted.push(body.ids);
        return HttpResponse.json({ selected_ids: body.ids });
      }),
    );

    renderShell('/staff/cartographer/plans/10');
    expect(await screen.findByText('Zulu')).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Show'), 'custom');
    expect(screen.queryByText('Zulu')).not.toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Select all routes'));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual([52]);
  });

  it('prepares missing walking distances from inside Create custom route', async () => {
    const plan = makeRoutePlan({ id: 10, start_id: 1, finish_id: 4 });
    let legsReady = false;
    let postedBody: unknown = null;
    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/routes', () =>
        HttpResponse.json({ routes: [] }),
      ),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
      http.get('/api/v1/staff/cartographer/legs', () =>
        HttpResponse.json(
          legsReady
            ? {
                count: 1,
                legs: [
                  makeLeg({
                    id: 1,
                    start: { id: 1, name: 'Cobra Lounge' },
                    finish: { id: 2, name: 'Five Star Bar' },
                    distance: 800,
                  }),
                ],
              }
            : { count: 0, legs: [] },
        ),
      ),
      http.post('/api/v1/staff/cartographer/operations/generate_legs', async ({ request }) => {
        postedBody = await request.json();
        legsReady = true;
        return HttpResponse.json(
          makeJob({ id: 61, job_type: 'generate_legs', route_plan_id: 10, status: 'completed', message: 'Measured 12 legs' }),
          { status: 202 },
        );
      }),
      http.get('/api/v1/staff/cartographer/jobs/61', () =>
        HttpResponse.json(
          makeJob({ id: 61, job_type: 'generate_legs', route_plan_id: 10, status: 'completed', message: 'Measured 12 legs' }),
        ),
      ),
    );

    renderShell('/staff/cartographer/plans/10?tab=routes');
    const create = await screen.findByRole('button', { name: 'Create custom route' });
    expect(create).toBeEnabled();
    await userEvent.click(create);

    expect(
      await screen.findByText(/No walking distances are measured for this pool yet/),
    ).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'No reachable checkpoints' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Prepare distances' }));
    expect(await screen.findByText('Measured 12 legs')).toBeInTheDocument();
    expect(postedBody).toEqual({ route_plan_id: 10 });

    // The finished job refreshes the legs in the open modal; the prompt goes away.
    expect(await screen.findByRole('option', { name: /Five Star Bar/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Prepare distances' })).not.toBeInTheDocument();
  });

  it('offers Prepare distances when only some of the pool legs are usable', async () => {
    const plan = makeRoutePlan({ id: 10, start_id: 1, finish_id: 4 });
    server.use(
      http.get('/api/v1/staff/cartographer/route_plans/10', () => HttpResponse.json(plan)),
      http.get('/api/v1/staff/cartographer/route_plans/10/routes', () =>
        HttpResponse.json({ routes: [] }),
      ),
      http.get('/api/v1/staff/cartographer/legs', () =>
        HttpResponse.json({
          count: 1,
          legs: [makeLeg({ id: 1, start: { id: 1, name: 'Cobra Lounge' }, finish: { id: 4, name: 'Empty Bottle' } })],
        }),
      ),
    );

    renderShell('/staff/cartographer/plans/10?tab=routes');
    await userEvent.click(await screen.findByRole('button', { name: 'Create custom route' }));
    expect(
      await screen.findByText('1 of 12 walking legs are usable. Some distances may not be measured yet.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Prepare distances' })).toBeInTheDocument();
    // Custom route creation still works with what is there.
    expect(screen.getByText('Direct start-to-finish leg available.')).toBeInTheDocument();
  });
});
