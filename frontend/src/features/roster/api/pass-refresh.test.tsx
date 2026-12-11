import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { meQueryKey } from '@/features/auth/api/use-me';
import { useAddPerson, type PersonPayload } from '@/features/roster/api/use-person-mutations';
import { useSetCaptain } from '@/features/roster/api/use-set-captain';
import { clearCsrfToken } from '@/lib/api-client';
import { buildChecklist, buildPerson, buildRace, buildTeam } from '@/test/fixtures';
import { server } from '@/test/server';

afterEach(() => clearCsrfToken());

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const spy = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  server.use(http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })));
  return { spy, wrapper };
}

const fullRaceTeam = () =>
  buildTeam({ race: buildRace({ registration_status: 'full', open_for_registration: false, full: true }) });

describe('pass counts refresh after a team edit', () => {
  it('invalidates me after adding a racer', async () => {
    const { spy, wrapper } = setup();
    const person = buildPerson({ id: 5 });
    server.use(
      http.post('/api/v1/teams/9/people', () =>
        HttpResponse.json({ person, checklist: buildChecklist(), captain_id: null }),
      ),
    );
    const { result } = renderHook(() => useAddPerson(9), { wrapper });
    result.current.mutate({ first_name: 'A', last_name: 'B', email: 'a@example.com' } as PersonPayload);
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: meQueryKey }));
  });

  it('invalidates me after setting the captain', async () => {
    const { spy, wrapper } = setup();
    server.use(http.put('/api/v1/teams/9/captain', () => HttpResponse.json({ team: fullRaceTeam() })));
    const { result } = renderHook(() => useSetCaptain(9), { wrapper });
    result.current.mutate(5);
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: meQueryKey }));
  });
});
