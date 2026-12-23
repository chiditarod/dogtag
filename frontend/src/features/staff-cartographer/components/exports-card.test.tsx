import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { queryConfig } from '@/lib/react-query';
import { server } from '@/test/server';
import { makeExport, makeJob } from '../test-fixtures';
import { ExportsCard } from './exports-card';

function renderCard() {
  const qc = new QueryClient({ defaultOptions: queryConfig });
  return render(
    <QueryClientProvider client={qc}>
      <ExportsCard planId={10} />
    </QueryClientProvider>,
  );
}

describe('ExportsCard', () => {
  it('lists active exports, starts PDF generation, handles 409 conflict and completed download link', async () => {
    let attempt = 0;
    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () =>
        HttpResponse.json({
          exports: [
            makeExport({ id: 21, filename: 'small.pdf', byte_size: 512 }),
            makeExport({ id: 23, filename: 'mid.pdf', byte_size: 2048 }),
            makeExport({ id: 22, filename: 'big.pdf', byte_size: 2 * 1024 * 1024 }),
          ],
        }),
      ),
      http.post('/api/v1/staff/cartographer/route_plans/10/exports', () => {
        attempt += 1;
        if (attempt === 1) {
          return HttpResponse.json({ error: 'busy', active_job_id: 9 }, { status: 409 });
        }
        if (attempt === 2) {
          return HttpResponse.json({ error: 'boom' }, { status: 422 });
        }
        if (attempt === 3) {
          return HttpResponse.error();
        }
        return HttpResponse.json(
          makeJob({
            id: 10,
            status: 'completed',
            message: 'Generated route-plan-10-routes.pdf',
            metadata: { export_id: 21, filename: 'route-plan-10-routes.pdf' },
          }),
          { status: 202 },
        );
      }),
      http.get('/api/v1/staff/cartographer/jobs/9', () =>
        HttpResponse.json(makeJob({ id: 9, status: 'completed', message: 'Prior export finished' })),
      ),
      http.get('/api/v1/staff/cartographer/jobs/10', () =>
        HttpResponse.json(
          makeJob({
            id: 10,
            status: 'completed',
            message: 'Generated route-plan-10-routes.pdf',
            metadata: { export_id: 21, filename: 'route-plan-10-routes.pdf' },
          }),
        ),
      ),
    );

    renderCard();
    expect(await screen.findByRole('link', { name: 'small.pdf' })).toHaveAttribute(
      'href',
      '/api/v1/staff/cartographer/exports/21/download',
    );
    expect(screen.getByText('512 B')).toBeInTheDocument();
    expect(screen.getByText('2.0 KB')).toBeInTheDocument();
    expect(screen.getByText('2.0 MB')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Route sheets PDF' }));
    expect(await screen.findByText('Prior export finished')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Timecards PDF' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('boom');

    await userEvent.click(screen.getByRole('button', { name: 'Route sheets PDF' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not start PDF export.');

    await userEvent.click(screen.getByRole('button', { name: 'Check-in cards PDF' }));
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Download route-plan-10-routes.pdf' })).toHaveAttribute(
        'href',
        '/api/v1/staff/cartographer/exports/21/download',
      ),
    );
  });

  it('defaults team name format to natural, toggles to library, hides it for route-only exports, and resumes active export jobs', async () => {
    const payloads: { export_type: string; name_mode?: string }[] = [];
    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/route_plans/10/exports', () =>
        HttpResponse.json({ exports: [] }),
      ),
      http.post('/api/v1/staff/cartographer/route_plans/10/exports', async ({ request }) => {
        const body = (await request.json()) as { export_type: string; name_mode?: string };
        payloads.push(body);
        return HttpResponse.json(makeJob({ id: 55, status: 'completed', message: 'Done' }), { status: 202 });
      }),
      http.get('/api/v1/staff/cartographer/jobs/55', () =>
        HttpResponse.json(makeJob({ id: 55, status: 'completed', message: 'Done' })),
      ),
    );

    const view = renderCard();
    const select = await screen.findByLabelText('Team name format');
    expect(select).toHaveValue('natural');

    // The InfoTip explains Natural vs Library.
    await userEvent.click(screen.getByRole('button', { name: 'About team name format' }));
    expect(await screen.findByText(/Library moves a leading "The" to the end/)).toBeInTheDocument();
    expect(screen.getByText(/"Flying Carts, The"\) so a stack of cards sorts/)).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');

    await userEvent.click(screen.getByRole('button', { name: 'Timecards PDF' }));
    await waitFor(() => expect(payloads[0]).toMatchObject({ export_type: 'timecard_pdf', name_mode: 'natural' }));

    await userEvent.selectOptions(select, 'library');
    await userEvent.click(screen.getByRole('button', { name: 'Check-in cards PDF' }));
    await waitFor(() =>
      expect(payloads[1]).toMatchObject({ export_type: 'checkin_card_pdf', name_mode: 'library' }),
    );
    view.unmount();

    const routeOnlyQc = new QueryClient({ defaultOptions: queryConfig });
    const routeOnly = render(
      <QueryClientProvider client={routeOnlyQc}>
        <ExportsCard planId={10} exportTypes={['route_pdf']} />
      </QueryClientProvider>,
    );
    expect(screen.queryByLabelText('Team name format')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'About team name format' })).not.toBeInTheDocument();
    routeOnly.unmount();

    server.use(
      http.get('/api/v1/staff/cartographer/jobs', () =>
        HttpResponse.json({
          jobs: [
            makeJob({
              id: 91,
              route_plan_id: 10,
              job_type: 'export_timecard_pdf',
              status: 'running',
              message: 'Rendering timecards',
            }),
          ],
        }),
      ),
      http.get('/api/v1/staff/cartographer/jobs/91', () =>
        HttpResponse.json(
          makeJob({
            id: 91,
            route_plan_id: 10,
            job_type: 'export_timecard_pdf',
            status: 'running',
            message: 'Rendering timecards',
          }),
        ),
      ),
    );
    renderCard();
    expect(await screen.findByText('Rendering timecards')).toBeInTheDocument();
  });
});
