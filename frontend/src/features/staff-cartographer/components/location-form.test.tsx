import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { FieldErrors } from '@/lib/api-client';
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

    // Editing: Save stays disabled until something changes.
    const save = screen.getByRole('button', { name: 'Save changes' });
    expect(save).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/staff/cartographer/locations/1');
    await userEvent.type(screen.getByLabelText('Name'), ' Two');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    // Editing the field answers its server complaint.
    expect(screen.queryByText('has already been taken')).not.toBeInTheDocument();
    expect(save).toBeEnabled();
    await userEvent.click(save);
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Cobra Lounge Two', lat: null, lng: null, zip: '60607' }),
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

  it('blocks a save with client problems and focuses the first invalid field', async () => {
    const onSubmit = vi.fn();
    renderWithRouter(<LocationForm onSubmit={onSubmit} isSubmitting={false} cancelTo="/staff/cartographer" />);

    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/staff/cartographer');
    expect(screen.getByRole('button', { name: 'Create location' })).toBeEnabled();
    await userEvent.type(screen.getByLabelText('Latitude'), '95');
    await userEvent.clear(screen.getByLabelText('Max capacity'));
    await userEvent.type(screen.getByLabelText('Max capacity'), '2.5');
    await userEvent.click(screen.getByRole('button', { name: 'Create location' }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('Enter a name.')).toBeInTheDocument();
    expect(screen.getByText('Enter a latitude between -90 and 90.')).toBeInTheDocument();
    expect(screen.getByText('Enter a whole number, 0 or more.')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Check the highlighted fields.');
    expect(screen.getByLabelText('Name')).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveFocus());

    // Fixing the name moves the focus to the next problem on the next try.
    await userEvent.type(screen.getByLabelText('Name'), 'Spot');
    await userEvent.click(screen.getByRole('button', { name: 'Create location' }));
    await waitFor(() => expect(screen.getByLabelText('Latitude')).toHaveFocus());
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('focuses the first field the server refused', async () => {
    function Harness() {
      const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
      return (
        <LocationForm
          initialData={makeLocation({ id: 4 })}
          onSubmit={() => setFieldErrors({ ideal_capacity: ['must be less than or equal to 400'] })}
          isSubmitting={false}
          fieldErrors={fieldErrors}
        />
      );
    }
    renderWithRouter(<Harness />);

    await userEvent.clear(screen.getByLabelText('Ideal capacity'));
    await userEvent.type(screen.getByLabelText('Ideal capacity'), '900');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('must be less than or equal to 400')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Ideal capacity')).toHaveFocus());
    expect(screen.getByLabelText('Ideal capacity')).toHaveAttribute('aria-invalid', 'true');
  });

  it('explains max and ideal capacity in InfoTips', async () => {
    renderWithRouter(<LocationForm onSubmit={vi.fn()} isSubmitting={false} />);

    await userEvent.click(screen.getByRole('button', { name: 'About max capacity' }));
    expect(await screen.findByText(/The most people the venue can hold at once/)).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'About ideal capacity' }));
    expect(await screen.findByText(/How many people the venue holds comfortably/)).toBeInTheDocument();
  });
});
