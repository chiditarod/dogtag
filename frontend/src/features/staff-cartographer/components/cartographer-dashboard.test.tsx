import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { queryConfig } from '@/lib/react-query';
import { server } from '@/test/server';
import { makeJob, makeRace, makeStats } from '../test-fixtures';
import { CartographerDashboard } from './cartographer-dashboard';

function renderDashboard() {
  const qc = new QueryClient({ defaultOptions: queryConfig });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <CartographerDashboard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return qc;
}

describe('CartographerDashboard', () => {
  it('renders live stats, races (including nullable archival fields), and runs geocode/leg jobs', async () => {
    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/stats', () => HttpResponse.json(makeStats())),
      http.get('/api/v1/staff/cartographer/races', () =>
        HttpResponse.json({
          races: [
            makeRace(),
            makeRace({ id: 2, name: 'Archival Race', race_datetime: null, max_teams: null, finalized_team_count: 10, team_count: 12 }),
          ],
        }),
      ),
      http.post('/api/v1/staff/cartographer/operations/geocode', () =>
        HttpResponse.json(makeJob({ id: 9, status: 'completed', progress: 1, total: 1, percent_complete: 100, message: 'Geocoded 1 location' }), { status: 202 }),
      ),
      http.get('/api/v1/staff/cartographer/jobs/9', () =>
        HttpResponse.json(makeJob({ id: 9, status: 'completed', progress: 1, total: 1, percent_complete: 100, message: 'Geocoded 1 location' })),
      ),
    );

    renderDashboard();

    expect(await screen.findByText('CHIditarod XXII')).toBeInTheDocument();
    expect(screen.getByText('Archival Race')).toBeInTheDocument();
    expect(screen.getByText(/No date set/)).toBeInTheDocument();
    expect(screen.getByText(/No limit/)).toBeInTheDocument();
    expect(screen.getByText('95 finalized of 120 teams')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Geocode missing locations' }));
    expect(await screen.findByText('Geocoded 1 location')).toBeInTheDocument();
  });

  it('attaches to active job on 409 conflict and shows errors on 422/network failure', async () => {
    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.get('/api/v1/staff/cartographer/stats', () => HttpResponse.json(makeStats())),
      http.get('/api/v1/staff/cartographer/races', () => HttpResponse.json({ races: [] })),
      http.post('/api/v1/staff/cartographer/operations/generate_legs', () =>
        HttpResponse.json(
          { error: 'Already running', code: 'job_already_running', active_job_id: 12 },
          { status: 409 },
        ),
      ),
      http.get('/api/v1/staff/cartographer/jobs/12', () =>
        HttpResponse.json(makeJob({ id: 12, status: 'completed', message: 'Legs done' })),
      ),
      http.post('/api/v1/staff/cartographer/operations/geocode', () =>
        HttpResponse.json({ error: 'No locations need geocoding' }, { status: 422 }),
      ),
    );

    renderDashboard();
    expect(await screen.findByText('No races found.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Generate missing legs' }));
    await userEvent.click(screen.getByRole('button', { name: 'Generate legs' }));
    expect(await screen.findByText('A job is already running. Showing its progress.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Legs done')).toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: 'Geocode missing locations' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No locations need geocoding');
  });

  it('renders error state when queries fail', async () => {
    server.use(
      http.get('/api/v1/staff/cartographer/stats', () => HttpResponse.json({ error: 'boom' }, { status: 500 })),
      http.get('/api/v1/staff/cartographer/races', () => HttpResponse.json({ races: [] })),
    );

    renderDashboard();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('resumes an active global job on mount via GET /jobs', async () => {
    server.use(
      http.get('/api/v1/staff/cartographer/stats', () => HttpResponse.json(makeStats())),
      http.get('/api/v1/staff/cartographer/races', () => HttpResponse.json({ races: [] })),
      http.get('/api/v1/staff/cartographer/jobs', () =>
        HttpResponse.json({
          jobs: [
            makeJob({
              id: 77,
              route_plan_id: null,
              job_type: 'geocode_locations',
              status: 'running',
              message: 'Resumed geocode job',
            }),
          ],
        }),
      ),
      http.get('/api/v1/staff/cartographer/jobs/77', () =>
        HttpResponse.json(
          makeJob({
            id: 77,
            route_plan_id: null,
            job_type: 'geocode_locations',
            status: 'completed',
            progress: 2,
            total: 2,
            percent_complete: 100,
            message: 'Resumed geocode finished',
          }),
        ),
      ),
    );

    renderDashboard();
    expect(await screen.findByText('Resumed geocode finished')).toBeInTheDocument();
  });
});
