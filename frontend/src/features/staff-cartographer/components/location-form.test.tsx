import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { server } from '@/test/server';
import { makeLocation } from '../test-fixtures';
import { LocationForm } from './location-form';

function renderWithRouter(element: React.ReactNode) {
  const router = createMemoryRouter([{ path: '/', element }], { initialEntries: ['/'] });
  return render(<RouterProvider router={router} />);
}

describe('LocationForm', () => {
  it('fills fields from PlaceSearch and submits zip as string and numbers parsed', async () => {
    const onSubmit = vi.fn();
    server.use(
      http.get('/api/v1/staff/cartographer/geocode_search', () =>
        HttpResponse.json({
          results: [
            {
              formatted_address: '1924 W Chicago Ave, Chicago, IL 60622, USA',
              name: 'Roots',
              street_address: '1924 W Chicago Ave',
              city: 'Chicago',
              state: 'IL',
              zip: '60622',
              country: 'US',
              lat: 41.896,
              lng: -87.6775,
            },
          ],
        }),
      ),
    );

    renderWithRouter(<LocationForm onSubmit={onSubmit} isSubmitting={false} />);
    await userEvent.type(screen.getByLabelText('Search address'), 'Roots{Enter}');
    await userEvent.click(await screen.findByRole('button', { name: /1924 W Chicago Ave/ }));

    expect(screen.getByLabelText('Name')).toHaveValue('Roots');
    expect(screen.getByLabelText('ZIP code')).toHaveValue('60622');

    await userEvent.clear(screen.getByLabelText('Max capacity'));
    await userEvent.type(screen.getByLabelText('Max capacity'), '300');
    await userEvent.click(screen.getByRole('button', { name: 'Create location' }));

    expect(onSubmit).toHaveBeenCalledWith(
      {
        name: 'Roots',
        street_address: '1924 W Chicago Ave',
        city: 'Chicago',
        state: 'IL',
        zip: '60622',
        country: 'US',
        lat: 41.896,
        lng: -87.6775,
        max_capacity: 300,
        ideal_capacity: 0,
      },
      expect.any(Function),
    );
  });

  it('displays server error and base/field errors and keeps existing name when editing', async () => {
    const onSubmit = vi.fn();
    renderWithRouter(
      <LocationForm
        initialData={makeLocation({ lat: null, lng: null, geocoded: false })}
        onSubmit={onSubmit}
        isSubmitting={false}
        error="Save failed"
        fieldErrors={{ base: ['Address or coordinates required'], name: ['has already been taken'] }}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Save failed');
    expect(screen.getByRole('alert')).toHaveTextContent('Address or coordinates required');
    expect(screen.getByText('has already been taken')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ lat: null, lng: null, zip: '60607' }),
      expect.any(Function),
    );
  });

  it('handles sparse geocode results, blank numeric capacities, and dirty-navigation discard guard', async () => {
    const onSubmit = vi.fn();
    server.use(
      http.get('/api/v1/staff/cartographer/geocode_search', () =>
        HttpResponse.json({
          results: [
            {
              formatted_address: 'Mystery Spot',
              name: null,
              street_address: null,
              city: null,
              state: null,
              zip: null,
              country: null,
              lat: null,
              lng: null,
            },
          ],
        }),
      ),
    );

    const router = createMemoryRouter(
      [
        { path: '/', element: <LocationForm onSubmit={onSubmit} isSubmitting={false} /> },
        { path: '/elsewhere', element: <p>Elsewhere</p> },
      ],
      { initialEntries: ['/'] },
    );
    render(<RouterProvider router={router} />);

    await userEvent.type(screen.getByLabelText('Search address'), 'Mystery{Enter}');
    await userEvent.click(await screen.findByRole('button', { name: /Mystery Spot/ }));

    await userEvent.clear(screen.getByLabelText('Max capacity'));
    await userEvent.clear(screen.getByLabelText('Ideal capacity'));
    await userEvent.type(screen.getByLabelText('Name'), 'Empty Spot');
    await userEvent.click(screen.getByRole('button', { name: 'Create location' }));

    expect(onSubmit).toHaveBeenCalledWith(
      {
        name: 'Empty Spot',
        street_address: null,
        city: null,
        state: null,
        zip: null,
        country: null,
        lat: null,
        lng: null,
        max_capacity: 0,
        ideal_capacity: 0,
      },
      expect.any(Function),
    );

    // Dirty navigation triggers DiscardDialog; keep stays, discard proceeds.
    await router.navigate('/elsewhere');
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText('Name')).toBeInTheDocument();

    await router.navigate('/elsewhere');
    await userEvent.click(await screen.findByRole('button', { name: 'Discard changes' }));
    expect(await screen.findByText('Elsewhere')).toBeInTheDocument();
  });
});
