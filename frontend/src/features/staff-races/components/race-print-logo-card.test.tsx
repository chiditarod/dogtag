import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { queryConfig } from '@/lib/react-query';
import { server } from '@/test/server';
import { staffRace } from '../test-fixtures';
import { RacePrintLogoCard } from './race-print-logo-card';

describe('RacePrintLogoCard', () => {
  it('validates MIME type, uploads PNG, handles API/network errors, and removes logo', async () => {
    let race = staffRace({ id: 7, name: 'CHIditarod XXII', has_print_logo: false, print_logo_url: null });
    let patchCount = 0;
    let deleteCount = 0;

    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.patch('/api/v1/staff/races/7/logo', () => {
        patchCount += 1;
        if (patchCount === 1) return HttpResponse.json({ error: 'Invalid PNG' }, { status: 422 });
        if (patchCount === 2) return HttpResponse.error();
        race = { ...race, has_print_logo: true, print_logo_url: '/api/v1/staff/races/7/logo' };
        return HttpResponse.json({
          has_logo: true,
          filename: 'crest.png',
          content_type: 'image/png',
          byte_size: 42,
        });
      }),
      http.delete('/api/v1/staff/races/7/logo', () => {
        deleteCount += 1;
        if (deleteCount === 1) return HttpResponse.json({ error: 'Cannot remove' }, { status: 422 });
        if (deleteCount === 2) return HttpResponse.error();
        race = { ...race, has_print_logo: false, print_logo_url: null };
        return new HttpResponse(null, { status: 204 });
      }),
    );

    const qc = new QueryClient({ defaultOptions: queryConfig });
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <RacePrintLogoCard race={race} />
      </QueryClientProvider>,
    );

    const input = screen.getByLabelText('Upload print image');
    fireEvent.change(input, { target: { files: [new File(['x'], 'bad.gif', { type: 'image/gif' })] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a PNG or JPEG image.');

    fireEvent.change(input, { target: { files: [] } });
    const png = new File(['png'], 'crest.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [png] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid PNG');

    fireEvent.change(input, { target: { files: [png] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not update print image.');

    fireEvent.change(input, { target: { files: [png] } });
    await waitFor(() => expect(patchCount).toBe(3));

    rerender(
      <QueryClientProvider client={qc}>
        <RacePrintLogoCard race={race} />
      </QueryClientProvider>,
    );
    expect(screen.getByAltText('CHIditarod XXII print image')).toBeInTheDocument();

    const removeBtn = screen.getByRole('button', { name: 'Remove print image' });
    await userEvent.click(removeBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot remove');
    await userEvent.click(removeBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not update print image.');
    await userEvent.click(removeBtn);
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });
});
