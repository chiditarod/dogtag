import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { queryConfig } from '@/lib/react-query';
import { server } from '@/test/server';
import { CartographerShellRoute } from '../routes/cartographer-shell-route';
import { makeJob, makeLocation, makeStats } from '../test-fixtures';

function renderShell(initialPath: string) {
  const qc = new QueryClient({ defaultOptions: queryConfig });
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

function listRows() {
  const table = screen.getByRole('table', { name: 'Locations' });
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.getAttribute('data-location-id'));
}

describe('Cartographer Locations pages and shell', () => {
  it('filters with the URL-synced search and Status select, shows chips, and starts geocode missing', async () => {
    const loc1 = makeLocation({ id: 1, name: 'Cobra Lounge', geocoded: true });
    const loc2 = makeLocation({
      id: 2,
      name: 'Unmapped Bar',
      full_address: '999 W Grand Ave Chicago IL 60622',
      lat: null,
      lng: null,
      geocoded: false,
    });
    let geocodeBody: unknown;

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/locations', () => HttpResponse.json({ locations: [loc1, loc2] })),
      http.post('/api/v1/staff/cartographer/operations/geocode', async ({ request }) => {
        geocodeBody = await request.json();
        return HttpResponse.json(makeJob({ id: 3, status: 'completed', message: 'Geocoded 1 location' }), {
          status: 202,
        });
      }),
      http.get('/api/v1/staff/cartographer/jobs/3', () =>
        HttpResponse.json(makeJob({ id: 3, status: 'completed', message: 'Geocoded 1 location' })),
      ),
    );

    const router = renderShell('/staff/cartographer/locations');

    expect(await screen.findByRole('table', { name: 'Locations' })).toBeInTheDocument();
    expect(listRows()).toEqual(['1', '2']);
    expect(screen.getByText('2 locations')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View Cobra Lounge' })).toHaveAttribute(
      'href',
      '/staff/cartographer/locations/1',
    );

    // Status select narrows the list, writes the URL and adds a removable chip.
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'missing');
    expect(listRows()).toEqual(['2']);
    expect(router.state.location.search).toBe('?status=missing');
    expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('list', { name: 'Active filters' })).getByRole('button', {
        name: 'Remove filter Needs geocoding',
      }),
    ).toBeInTheDocument();

    // Search waits for a pause in typing, then filters and writes q.
    await userEvent.type(screen.getByLabelText('Search locations'), 'zzz');
    expect(await screen.findByText('No locations match your filters.')).toBeInTheDocument();
    expect(new URLSearchParams(router.state.location.search).get('q')).toBe('zzz');

    // Removing the search chip empties the box and restores the list.
    await userEvent.click(screen.getByRole('button', { name: 'Remove filter Search: zzz' }));
    expect(screen.getByLabelText('Search locations')).toHaveValue('');
    expect(listRows()).toEqual(['2']);

    // Clear all drops every filter.
    await userEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(router.state.location.search).toBe('');
    expect(screen.getByLabelText('Status')).toHaveValue('');
    expect(listRows()).toEqual(['1', '2']);
    expect(screen.queryByRole('list', { name: 'Active filters' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Geocode missing' }));
    expect(await screen.findByText('Geocoded 1 location')).toBeInTheDocument();
    expect(geocodeBody).toEqual({});
  });

  it('reads filters from the URL and offers Geocode missing only when a location lacks coordinates', async () => {
    const locations = [
      makeLocation({ id: 1, name: 'Cobra Lounge' }),
      makeLocation({ id: 2, name: 'Empty Bottle', full_address: '1035 N Western Ave Chicago IL' }),
    ];
    server.use(http.get('/api/v1/staff/cartographer/locations', () => HttpResponse.json({ locations })));

    renderShell('/staff/cartographer/locations?status=geocoded&q=western');

    expect(await screen.findByRole('table', { name: 'Locations' })).toBeInTheDocument();
    expect(listRows()).toEqual(['2']);
    expect(screen.getByLabelText('Search locations')).toHaveValue('western');
    expect(screen.getByLabelText('Status')).toHaveValue('geocoded');
    expect(screen.getByText('1 location')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove filter Search: western' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove filter Geocoded' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Geocode missing' })).not.toBeInTheDocument();
  });

  it('filters from the mobile Filters sheet', async () => {
    const locations = [
      makeLocation({ id: 1, name: 'Cobra Lounge' }),
      makeLocation({ id: 2, name: 'Unmapped Bar', lat: null, lng: null, geocoded: false }),
    ];
    server.use(http.get('/api/v1/staff/cartographer/locations', () => HttpResponse.json({ locations })));

    const router = renderShell('/staff/cartographer/locations');
    await userEvent.click(await screen.findByRole('button', { name: 'Filters' }));
    const sheet = screen.getByRole('dialog', { name: 'Filter locations' });
    await userEvent.selectOptions(within(sheet).getByLabelText('Status'), 'missing');
    expect(within(sheet).getByRole('status')).toHaveTextContent('1 location');
    expect(router.state.location.search).toBe('?status=missing');

    // Clear all inside the sheet, then set it again and close with Done.
    await userEvent.click(within(sheet).getByRole('button', { name: 'Clear all' }));
    expect(router.state.location.search).toBe('');
    await userEvent.selectOptions(within(sheet).getByLabelText('Status'), 'geocoded');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeInTheDocument();
    expect(listRows()).toEqual(['1']);
  });

  it('summarizes where a location is used and geocodes it with Geocode now', async () => {
    let loc = makeLocation({
      id: 12,
      name: 'Unmapped Bar',
      lat: null,
      lng: null,
      geocoded: false,
      used_in_route_plans: [
        { id: 10, name: 'Alpha Plan', race_name: 'CHIditarod XXII', active: true },
        { id: 11, name: 'Beta Plan', race_name: 'Winter Classic', active: false },
      ],
      leg_count: 12,
    });
    let geocodeBody: unknown;
    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/locations/12', () => HttpResponse.json(loc)),
      http.post('/api/v1/staff/cartographer/operations/geocode', async ({ request }) => {
        geocodeBody = await request.json();
        loc = { ...loc, lat: 41.9, lng: -87.7, geocoded: true };
        return HttpResponse.json(makeJob({ id: 21, status: 'completed', message: 'Geocoded 1 location' }), {
          status: 202,
        });
      }),
      http.get('/api/v1/staff/cartographer/jobs/21', () =>
        HttpResponse.json(makeJob({ id: 21, status: 'completed', message: 'Geocoded 1 location' })),
      ),
    );

    renderShell('/staff/cartographer/locations/12');
    const usage = await screen.findByRole('region', { name: 'Where it is used' });
    const plans = within(usage).getByRole('list', { name: 'Route plans using this location' });
    const alpha = within(plans).getByRole('link', { name: /Alpha Plan/ });
    expect(alpha).toHaveAttribute('href', '/staff/cartographer/plans/10');
    expect(alpha).toHaveTextContent('CHIditarod XXII');
    expect(within(alpha).getByText('Active')).toBeInTheDocument();
    const beta = within(plans).getByRole('link', { name: /Beta Plan/ });
    expect(beta).toHaveAttribute('href', '/staff/cartographer/plans/11');
    expect(within(beta).queryByText('Active')).not.toBeInTheDocument();
    expect(within(usage).getByText('12 walking legs measured')).toBeInTheDocument();
    // The visuals showcase stays in place.
    expect(screen.getByRole('heading', { name: 'Location visuals' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Geocode now' }));
    expect(await screen.findByText('Geocoded 1 location')).toBeInTheDocument();
    expect(geocodeBody).toEqual({ location_ids: [12] });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Geocode now' })).not.toBeInTheDocument());
    expect(screen.getByText('41.9, -87.7')).toBeInTheDocument();
  });

  it('says when a geocoded location is in no route plan, without Geocode now', async () => {
    const loc = makeLocation({ id: 13, name: 'Lonely Tap', used_in_route_plans: [], leg_count: 1 });
    server.use(http.get('/api/v1/staff/cartographer/locations/13', () => HttpResponse.json(loc)));

    renderShell('/staff/cartographer/locations/13');
    const usage = await screen.findByRole('region', { name: 'Where it is used' });
    expect(within(usage).getByText('Not in any route plan yet.')).toBeInTheDocument();
    expect(within(usage).getByText('1 walking leg measured')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Geocode now' })).not.toBeInTheDocument();
  });

  it('creates a location and shows validation errors on 422', async () => {
    const created = makeLocation({ id: 42, name: 'New Stop' });
    let fail = true;

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.post('/api/v1/staff/cartographer/locations', () => {
        if (fail) {
          fail = false;
          return HttpResponse.json({ error: 'invalid', errors: { name: ['has already been taken'] } }, { status: 422 });
        }
        return HttpResponse.json(created, { status: 201 });
      }),
      http.get('/api/v1/staff/cartographer/locations/42', () => HttpResponse.json(created)),
    );

    renderShell('/staff/cartographer/locations/new');
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/staff/cartographer/locations');
    await userEvent.type(screen.getByLabelText('Name'), 'New Stop');
    await userEvent.click(screen.getByRole('button', { name: 'Create location' }));

    expect(await screen.findByText('has already been taken')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveFocus());
    expect(screen.getByRole('alert')).toHaveTextContent('Check the highlighted fields.');

    await userEvent.click(screen.getByRole('button', { name: 'Create location' }));
    expect(await screen.findByRole('heading', { name: 'New Stop' })).toBeInTheDocument();
  });

  it('edits a location and handles 422 in-use refusal then successful deletion', async () => {
    let loc = makeLocation({ id: 5, name: 'Five Star' });
    let blockDelete = true;

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/locations/5', () => HttpResponse.json(loc)),
      http.get('/api/v1/staff/cartographer/locations', () => HttpResponse.json({ locations: [] })),
      http.get('/api/v1/staff/cartographer/stats', () => HttpResponse.json(makeStats())),
      http.patch('/api/v1/staff/cartographer/locations/5', async ({ request }) => {
        const body = (await request.json()) as { location: { name: string } };
        loc = { ...loc, name: body.location.name };
        return HttpResponse.json(loc);
      }),
      http.delete('/api/v1/staff/cartographer/locations/5', () => {
        if (blockDelete) {
          blockDelete = false;
          return HttpResponse.json({ error: 'in use', code: 'in_use' }, { status: 422 });
        }
        return new HttpResponse(null, { status: 204 });
      }),
    );

    renderShell('/staff/cartographer/locations/5/edit');
    const nameInput = await screen.findByLabelText('Name');
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/staff/cartographer/locations/5');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, 'Five Star Bar');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('heading', { name: 'Five Star Bar' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Delete location' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This location is still used by legs or route plans and cannot be deleted.',
    );

    await userEvent.click(screen.getByRole('button', { name: 'Delete location' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(screen.getByText('No locations yet. Add a location to get started.')).toBeInTheDocument(),
    );
  });

  it('shows area map and Street View previews on location detail and refreshes them', async () => {
    let loc = makeLocation({ id: 7, name: 'Cobra Lounge' });
    let refreshCalls = 0;
    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/locations/7', () => HttpResponse.json(loc)),
      http.post('/api/v1/staff/cartographer/locations/7/refresh_images', () => {
        refreshCalls += 1;
        loc = {
          ...loc,
          images_version: 1766200000,
          map_image_url: '/api/v1/staff/cartographer/locations/7/map_image?v=1766200000',
          street_view_image_url:
            '/api/v1/staff/cartographer/locations/7/street_view_image?v=1766200000',
        };
        return HttpResponse.json(loc);
      }),
    );

    renderShell('/staff/cartographer/locations/7');

    const map = await screen.findByAltText('Area map of Cobra Lounge');
    const streetView = screen.getByAltText('Street View of Cobra Lounge');
    expect(map).toHaveAttribute(
      'src',
      '/api/v1/staff/cartographer/locations/7/map_image?v=1766102400',
    );
    expect(streetView).toHaveAttribute(
      'src',
      '/api/v1/staff/cartographer/locations/7/street_view_image?v=1766102400',
    );

    await userEvent.click(screen.getByRole('button', { name: 'Refresh previews' }));
    await waitFor(() =>
      expect(screen.getByAltText('Area map of Cobra Lounge')).toHaveAttribute(
        'src',
        '/api/v1/staff/cartographer/locations/7/map_image?v=1766200000',
      ),
    );
    expect(screen.getByAltText('Street View of Cobra Lounge')).toHaveAttribute(
      'src',
      '/api/v1/staff/cartographer/locations/7/street_view_image?v=1766200000',
    );
    expect(refreshCalls).toBe(1);
  });

  it('shows the server message when refreshing previews fails', async () => {
    const loc = makeLocation({ id: 8, name: 'Five Star Bar' });
    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/locations/8', () => HttpResponse.json(loc)),
      http.post('/api/v1/staff/cartographer/locations/8/refresh_images', () =>
        HttpResponse.json({ error: 'Google quota exceeded' }, { status: 502 }),
      ),
    );

    renderShell('/staff/cartographer/locations/8');
    await userEvent.click(await screen.findByRole('button', { name: 'Refresh previews' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Google quota exceeded');
    expect(screen.getByAltText('Area map of Five Star Bar')).toBeInTheDocument();
  });

  it('shows the not geocoded state without a Refresh button or images', async () => {
    const loc = makeLocation({ id: 9, name: 'Unmapped Bar', lat: null, lng: null, geocoded: false });
    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/locations/9', () => HttpResponse.json(loc)),
    );

    renderShell('/staff/cartographer/locations/9');
    expect(
      await screen.findByText(/Add coordinates or geocode this location/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Refresh previews' })).not.toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('renders NotFound for unknown cartographer subroutes', () => {
    renderShell('/staff/cartographer/unknown-subroute');
    expect(screen.getByRole('heading', { name: /not found/i })).toBeInTheDocument();
  });
});
