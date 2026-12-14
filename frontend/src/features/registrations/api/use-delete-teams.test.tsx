import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, clearCsrfToken } from '@/lib/api-client';
import { server } from '@/test/server';
import { blockedTeams, useDeleteTeams } from './use-delete-teams';

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const view = renderHook(() => useDeleteTeams(7), { wrapper });
  return { ...view, invalidate };
}

const variables = {
  teamIds: [11, 12],
  reviewed: { '11': 0, '12': 3 },
  confirmation: 'DELETE 2 TEAMS',
};

afterEach(() => clearCsrfToken());

describe('useDeleteTeams', () => {
  it('posts the race, teams, reviewed counts and phrase, then refreshes the list and the races', async () => {
    let body: unknown;
    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.post('/api/v1/staff/team_deletions', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ deleted: [{ id: 11, name: 'A' }, { id: 12, name: 'B' }] });
      }),
    );
    const { result, invalidate } = setup();

    let deleted: unknown;
    await act(async () => {
      deleted = await result.current.mutateAsync(variables);
    });

    expect(body).toEqual({
      race_id: 7,
      team_ids: [11, 12],
      reviewed: { '11': 0, '12': 3 },
      confirmation: 'DELETE 2 TEAMS',
    });
    expect(deleted).toEqual({ deleted: [{ id: 11, name: 'A' }, { id: 12, name: 'B' }] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['registrations', 7] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['races'] });
  });

  it('rejects with the code, the lines and the blocked teams, and refreshes the list', async () => {
    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.post('/api/v1/staff/team_deletions', () =>
        HttpResponse.json(
          {
            error: 'Team 12 "B" has an unrefunded $75 payment.',
            errors: { team_ids: ['Team 12 "B" has an unrefunded $75 payment.'] },
            code: 'teams_have_unrefunded_payments',
            blocked_teams: [{ id: 12, payments_path: '/staff/payments?race_id=7&team_id=12&status=paid' }],
          },
          { status: 422 },
        ),
      ),
    );
    const { result, invalidate } = setup();

    act(() => result.current.mutate(variables));
    await waitFor(() => expect(result.current.isError).toBe(true));

    const error = result.current.error;
    expect(error).toBeInstanceOf(ApiError);
    expect(error?.code).toBe('teams_have_unrefunded_payments');
    expect(error?.errors.team_ids).toEqual(['Team 12 "B" has an unrefunded $75 payment.']);
    expect(blockedTeams(error)).toEqual([{ id: 12, payments_path: '/staff/payments?race_id=7&team_id=12&status=paid' }]);
    // The list is stale (a payment landed), so it is fetched again for the next review.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['registrations', 7] });
  });
});

describe('blockedTeams', () => {
  it('is empty for other errors and for a malformed body', () => {
    expect(blockedTeams(null)).toEqual([]);
    expect(blockedTeams(new Error('x'))).toEqual([]);
    expect(blockedTeams(new ApiError(409, 'changed', {}, 'selection_changed'))).toEqual([]);
    expect(
      blockedTeams(new ApiError(422, 'x', {}, 'teams_have_unrefunded_payments', { blocked_teams: 'nope' })),
    ).toEqual([]);
    expect(
      blockedTeams(
        new ApiError(422, 'x', {}, 'teams_have_unrefunded_payments', {
          blocked_teams: [{ id: 3, payments_path: '/staff/payments?team_id=3' }, { id: 'x' }, null],
        }),
      ),
    ).toEqual([{ id: 3, payments_path: '/staff/payments?team_id=3' }]);
  });
});
