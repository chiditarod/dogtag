import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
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
}

describe('Cartographer Locations pages and shell', () => {
  it('filters locations, starts geocode missing, and handles empty state', async () => {
    const loc1 = makeLocation({ id: 1, name: 'Cobra Lounge', geocoded: true });
    const loc2 = makeLocation({
      id: 2,
      name: 'Unmapped Bar',
      full_address: '999 W Grand Ave Chicago IL 60622',
      lat: null,
      lng: null,
      geocoded: false,
    });

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/locations', () => HttpResponse.json({ locations: [loc1, loc2] })),
      http.post('/api/v1/staff/cartographer/operations/geocode', () =>
        HttpResponse.json(makeJob({ id: 3, status: 'completed', message: 'Geocoded 1 location' }), { status: 202 }),
      ),
      http.get('/api/v1/staff/cartographer/jobs/3', () =>
        HttpResponse.json(makeJob({ id: 3, status: 'completed', message: 'Geocoded 1 location' })),
      ),
    );

    renderShell('/staff/cartographer/locations');

    expect((await screen.findAllByText('Cobra Lounge')).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'Needs geocoding' }));
    expect(screen.queryByText('Cobra Lounge')).not.toBeInTheDocument();
    expect(screen.getAllByText('Unmapped Bar').length).toBeGreaterThan(0);

    await userEvent.click(screen.getByRole('button', { name: 'All' }));
    await userEvent.type(screen.getByLabelText('Filter locations'), 'zzz');
    expect(screen.getByText('No locations match your filters.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Geocode missing' }));
    expect(await screen.findByText('Geocoded 1 location')).toBeInTheDocument();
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
    await userEvent.type(screen.getByLabelText('Name'), 'New Stop');
    await userEvent.click(screen.getByRole('button', { name: 'Create location' }));

    expect(await screen.findByText('has already been taken')).toBeInTheDocument();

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
