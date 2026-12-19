import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { server } from '@/test/server';
import { PlaceSearch } from './place-search';

describe('PlaceSearch', () => {
  it('searches via Enter or click, selects a result, and closes on outside click', async () => {
    const onSelect = vi.fn();
    server.use(
      http.get('/api/v1/staff/cartographer/geocode_search', () =>
        HttpResponse.json({
          results: [
            {
              formatted_address: '235 N Ashland Ave, Chicago, IL 60607, USA',
              name: '235 N Ashland Ave',
              street_address: '235 N Ashland Ave',
              city: 'Chicago',
              state: 'IL',
              zip: '60607',
              country: 'US',
              lat: 41.8863,
              lng: -87.6668,
            },
          ],
        }),
      ),
    );

    render(<PlaceSearch onSelect={onSelect} />);
    const input = screen.getByLabelText('Search address');
    await userEvent.type(input, 'Cobra{Enter}');

    const option = await screen.findByRole('button', { name: /235 N Ashland Ave/ });
    expect(option).toHaveTextContent('41.886300, -87.666800');

    await userEvent.click(option);
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ zip: '60607' }));
    expect(input).toHaveValue('');

    // Re-open and dismiss with outside mousedown.
    await userEvent.type(input, 'Cobra');
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByRole('button', { name: /235 N Ashland Ave/ })).toBeInTheDocument();
    await userEvent.click(document.body);
    expect(screen.queryByRole('button', { name: /235 N Ashland Ave/ })).not.toBeInTheDocument();
  });

  it('shows empty and error messages', async () => {
    server.use(
      http.get('/api/v1/staff/cartographer/geocode_search', () => HttpResponse.json({ results: [] })),
    );
    render(<PlaceSearch onSelect={vi.fn()} />);

    const input = screen.getByLabelText('Search address');
    await userEvent.type(input, 'Nowhere{Enter}');
    expect(await screen.findByText('No results found. Try a different search.')).toBeInTheDocument();

    server.use(
      http.get('/api/v1/staff/cartographer/geocode_search', () =>
        HttpResponse.json({ error: 'boom' }, { status: 502 }),
      ),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('Address search failed. Please try again.')).toBeInTheDocument();
  });
});
