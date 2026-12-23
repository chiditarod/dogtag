import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { server } from '@/test/server';
import { LocationVisuals } from './location-visuals';
import type { LocationVisualsProps } from './location-visuals';

const MAP = '/api/v1/staff/cartographer/locations/1/map_image?v=1';
const STREET = '/api/v1/staff/cartographer/locations/1/street_view_image?v=1';

function renderVisuals(props: Partial<LocationVisualsProps> = {}) {
  const view = render(
    <LocationVisuals
      locationName="Cobra Lounge"
      geocoded
      mapImageUrl={MAP}
      streetViewImageUrl={STREET}
      {...props}
    />,
  );
  const rerenderWith = (next: Partial<LocationVisualsProps>) =>
    view.rerender(
      <LocationVisuals
        locationName="Cobra Lounge"
        geocoded
        mapImageUrl={MAP}
        streetViewImageUrl={STREET}
        {...props}
        {...next}
      />,
    );
  return { ...view, rerenderWith };
}

describe('LocationVisuals', () => {
  it('renders both lazy images side by side and clears the loading placeholders on load', () => {
    renderVisuals();
    const map = screen.getByAltText('Area map of Cobra Lounge');
    const street = screen.getByAltText('Street View of Cobra Lounge');
    expect(map).toHaveAttribute('src', MAP);
    expect(map).toHaveAttribute('loading', 'lazy');
    expect(street).toHaveAttribute('src', STREET);
    expect(street).toHaveAttribute('loading', 'lazy');
    expect(screen.getByRole('heading', { name: 'Location visuals' })).toBeInTheDocument();
    expect(screen.getByText('Loading area map…')).toBeInTheDocument();
    expect(screen.getByText('Loading Street View…')).toBeInTheDocument();
    expect(map.closest('.grid')).toHaveClass('grid-cols-1', 'md:grid-cols-2');

    fireEvent.load(map);
    fireEvent.load(street);
    expect(screen.queryByText('Loading area map…')).not.toBeInTheDocument();
    expect(screen.queryByText('Loading Street View…')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows a neutral empty state without images or Refresh when not geocoded', () => {
    renderVisuals({ geocoded: false, allowRefresh: true, onRefresh: vi.fn() });
    expect(screen.getByText('Not geocoded yet')).toBeInTheDocument();
    expect(screen.getByText(/Add coordinates or geocode/)).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Refresh previews' })).not.toBeInTheDocument();
  });

  it('shows the empty state when a geocoded location has no image URLs', () => {
    renderVisuals({ mapImageUrl: null, streetViewImageUrl: undefined });
    expect(screen.getByText('Not geocoded yet')).toBeInTheDocument();
  });

  it('explains a missing single image without an alert', () => {
    renderVisuals({ streetViewImageUrl: null });
    expect(screen.getByAltText('Area map of Cobra Lounge')).toBeInTheDocument();
    expect(screen.queryByAltText('Street View of Cobra Lounge')).not.toBeInTheDocument();
    expect(
      screen.getByText('No Street View imagery available near this location.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows a neutral message when Street View has no imagery (404)', async () => {
    server.use(
      http.get('/api/v1/staff/cartographer/locations/1/street_view_image', () =>
        HttpResponse.json({ error: 'none', code: 'street_view_unavailable' }, { status: 404 }),
      ),
    );
    renderVisuals();
    fireEvent.error(screen.getByAltText('Street View of Cobra Lounge'));

    expect(
      await screen.findByText('No Street View imagery available near this location.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(screen.getByAltText('Area map of Cobra Lounge')).toBeInTheDocument();
  });

  it('treats a 404 with an unreadable body as unavailable', async () => {
    server.use(
      http.get('/api/v1/staff/cartographer/locations/1/street_view_image', () =>
        new HttpResponse('nope', { status: 404 }),
      ),
    );
    renderVisuals();
    fireEvent.error(screen.getByAltText('Street View of Cobra Lounge'));
    expect(
      await screen.findByText('No Street View imagery available near this location.'),
    ).toBeInTheDocument();
  });

  it('shows an alert with Retry for a Street View 502 and a different 404 code, and Retry reloads', async () => {
    server.use(
      http.get('/api/v1/staff/cartographer/locations/1/street_view_image', () =>
        HttpResponse.json({ error: 'boom', code: 'upstream_failed' }, { status: 502 }),
      ),
    );
    const user = userEvent.setup();
    renderVisuals();
    fireEvent.error(screen.getByAltText('Street View of Cobra Lounge'));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load Street View.');
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    const img = screen.getByAltText('Street View of Cobra Lounge');
    expect(img).toHaveAttribute('src', `${STREET}&retry=1`);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    server.use(
      http.get('/api/v1/staff/cartographer/locations/1/street_view_image', () =>
        HttpResponse.json({ error: 'x', code: 'other' }, { status: 404 }),
      ),
    );
    fireEvent.error(img);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load Street View.');
  });

  it('shows an alert when the probe itself fails (network error)', async () => {
    server.use(
      http.get('/api/v1/staff/cartographer/locations/1/street_view_image', () =>
        HttpResponse.error(),
      ),
    );
    renderVisuals();
    fireEvent.error(screen.getByAltText('Street View of Cobra Lounge'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load Street View.');
  });

  it('does not touch state after unmount while the probe is in flight', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get('/api/v1/staff/cartographer/locations/1/street_view_image', async () => {
        await gate;
        return HttpResponse.json({ code: 'street_view_unavailable' }, { status: 404 });
      }),
    );
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { unmount } = renderVisuals();
    fireEvent.error(screen.getByAltText('Street View of Cobra Lounge'));
    unmount();
    release();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('shows an alert immediately for an Area map error and Retry appends retry=1', async () => {
    const user = userEvent.setup();
    renderVisuals();
    fireEvent.error(screen.getByAltText('Area map of Cobra Lounge'));

    expect(screen.getByRole('alert')).toHaveTextContent('Could not load area map.');
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(screen.getByAltText('Area map of Cobra Lounge')).toHaveAttribute(
      'src',
      `${MAP}&retry=1`,
    );

    fireEvent.error(screen.getByAltText('Area map of Cobra Lounge'));
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(screen.getByAltText('Area map of Cobra Lounge')).toHaveAttribute(
      'src',
      `${MAP}&retry=2`,
    );
  });

  it('starts the retry query string with ? when the URL has none', async () => {
    const user = userEvent.setup();
    renderVisuals({ mapImageUrl: '/plain.png' });
    fireEvent.error(screen.getByAltText('Area map of Cobra Lounge'));
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(screen.getByAltText('Area map of Cobra Lounge')).toHaveAttribute(
      'src',
      '/plain.png?retry=1',
    );
  });

  it('resets frames and retries when the URLs change', () => {
    const { rerenderWith } = renderVisuals();
    fireEvent.error(screen.getByAltText('Area map of Cobra Lounge'));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    fireEvent.load(screen.getByAltText('Area map of Cobra Lounge'));

    rerenderWith({ mapImageUrl: '/api/v1/staff/cartographer/locations/1/map_image?v=2' });
    const map = screen.getByAltText('Area map of Cobra Lounge');
    expect(map).toHaveAttribute('src', '/api/v1/staff/cartographer/locations/1/map_image?v=2');
    expect(screen.getByText('Loading area map…')).toBeInTheDocument();
  });

  it('refreshes previews, disables while refreshing and shows the refresh error', async () => {
    const onRefresh = vi.fn();
    const user = userEvent.setup();
    const { rerenderWith } = renderVisuals({ allowRefresh: true, onRefresh });
    await user.click(screen.getByRole('button', { name: 'Refresh previews' }));
    expect(onRefresh).toHaveBeenCalledTimes(1);

    rerenderWith({
      isRefreshing: true,
      refreshError: 'Could not refresh previews. Please try again.',
      heading: 'Stop visuals',
      headerAction: <a href="/venue">View location details</a>,
    });
    expect(screen.getByRole('button', { name: 'Refresh previews' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Could not refresh previews');
    expect(screen.getByRole('heading', { name: 'Stop visuals' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View location details' })).toBeInTheDocument();
  });

  it('hides Refresh unless allowed and given a handler', () => {
    const { rerenderWith } = renderVisuals({ onRefresh: vi.fn() });
    expect(screen.queryByRole('button', { name: 'Refresh previews' })).not.toBeInTheDocument();
    rerenderWith({ allowRefresh: true, onRefresh: undefined });
    expect(screen.queryByRole('button', { name: 'Refresh previews' })).not.toBeInTheDocument();
  });

  it('waits for the probe before settling', async () => {
    server.use(
      http.get('/api/v1/staff/cartographer/locations/1/street_view_image', () =>
        HttpResponse.json({ code: 'street_view_unavailable' }, { status: 404 }),
      ),
    );
    renderVisuals();
    fireEvent.error(screen.getByAltText('Street View of Cobra Lounge'));
    await waitFor(() => expect(screen.queryByAltText('Street View of Cobra Lounge')).toBeNull());
  });
});
