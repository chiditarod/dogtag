import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { raceProgress } from '@/features/staff-races/test-fixtures';

// Handlers are added per-test (server.use) or by later feature tasks. The staff race overview always
// asks for the registration pace, so every test that renders it gets a quiet default.
export const server = setupServer(
  http.get('/api/v1/staff/races/:id/progress', () => HttpResponse.json({ progress: raceProgress() })),
  http.get('/api/v1/staff/cartographer/jobs', () => HttpResponse.json({ jobs: [] })),
);
