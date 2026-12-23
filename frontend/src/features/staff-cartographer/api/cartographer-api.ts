import { useEffect, useRef } from 'react';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { ApiError, apiFetch } from '@/lib/api-client';
import { meQueryKey, type User } from '@/features/auth/api/use-me';
import { staffRaceKey } from '@/features/staff-races/api/use-staff-races';
import type {
  CartographerExport,
  CartographerExportType,
  CartographerJob,
  CartographerJobStatus,
  CartographerLeg,
  CartographerLocation,
  CartographerLocationInput,
  CartographerLogoResponse,
  CartographerRace,
  CartographerRouteDetail,
  CartographerRoutePlan,
  CartographerRoutePlanInput,
  CartographerRouteSummary,
  CartographerStats,
  CartographerTeamAssignmentsResponse,
  GeocodeResult,
} from '../types';

export const cartographerKeys = {
  all: ['staff', 'cartographer'] as const,
  stats: () => [...cartographerKeys.all, 'stats'] as const,
  races: () => [...cartographerKeys.all, 'races'] as const,
  locations: () => [...cartographerKeys.all, 'locations'] as const,
  location: (id: number) => [...cartographerKeys.locations(), id] as const,
  routePlans: (raceId?: number) =>
    raceId
      ? ([...cartographerKeys.all, 'routePlans', { raceId }] as const)
      : ([...cartographerKeys.all, 'routePlans'] as const),
  routePlan: (id: number) => [...cartographerKeys.all, 'routePlan', id] as const,
  routes: (planId: number) => [...cartographerKeys.routePlan(planId), 'routes'] as const,
  route: (planId: number, routeId: number) =>
    [...cartographerKeys.routes(planId), routeId] as const,
  teamAssignments: (planId: number, includeUnfinalized?: boolean) =>
    includeUnfinalized === undefined
      ? ([...cartographerKeys.routePlan(planId), 'teamAssignments'] as const)
      : ([...cartographerKeys.routePlan(planId), 'teamAssignments', { includeUnfinalized }] as const),
  legs: (planId?: number) =>
    planId
      ? ([...cartographerKeys.all, 'legs', planId] as const)
      : ([...cartographerKeys.all, 'legs'] as const),
  exports: (planId: number) => [...cartographerKeys.routePlan(planId), 'exports'] as const,
  job: (id: number) => [...cartographerKeys.all, 'job', id] as const,
  jobs: (params?: { routePlanId?: number | null; activeOnly?: boolean }) =>
    [...cartographerKeys.all, 'jobs', params ?? {}] as const,
};

/** Dashboard readiness (workflow bar, next step, stat strip) reads these two queries. */
function invalidateReadiness(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: cartographerKeys.races() });
  qc.invalidateQueries({ queryKey: cartographerKeys.stats() });
}

/** Location detail shows which plans use a location (`used_in_route_plans`). */
function invalidateLocationUsage(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: cartographerKeys.locations() });
}

/**
 * The signed-in user that `RequireAuth` already loaded into the `['me']` cache.
 * Never fetches (`enabled: false`), so a Cartographer component rendered on its
 * own in a test does not ask an unmocked `GET /api/v1/me`.
 */
export function useCachedMe() {
  return useQuery<User>({
    queryKey: meQueryKey,
    queryFn: async () => {
      const { user } = await apiFetch<{ user: User }>('/me', { skipUnauthorized: true });
      return user;
    },
    enabled: false,
    retry: false,
  });
}

export function isJobActive(status: CartographerJobStatus): boolean {
  return status === 'pending' || status === 'running';
}

export function useCartographerStats() {
  return useQuery({
    queryKey: cartographerKeys.stats(),
    queryFn: () => apiFetch<CartographerStats>('/staff/cartographer/stats'),
  });
}

export function useCartographerRaces() {
  return useQuery({
    queryKey: cartographerKeys.races(),
    queryFn: () => apiFetch<{ races: CartographerRace[] }>('/staff/cartographer/races'),
  });
}

export function useLocations() {
  return useQuery({
    queryKey: cartographerKeys.locations(),
    queryFn: () => apiFetch<{ locations: CartographerLocation[] }>('/staff/cartographer/locations'),
  });
}

export function useLocation(id: number) {
  return useQuery({
    queryKey: cartographerKeys.location(id),
    queryFn: () => apiFetch<CartographerLocation>(`/staff/cartographer/locations/${id}`),
    enabled: Number.isFinite(id) && id > 0,
  });
}

export function useCreateLocation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (location: CartographerLocationInput) =>
      apiFetch<CartographerLocation>('/staff/cartographer/locations', {
        method: 'POST',
        json: { location },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: cartographerKeys.locations() });
      qc.invalidateQueries({ queryKey: cartographerKeys.stats() });
    },
  });
}

export function useUpdateLocation(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (location: CartographerLocationInput) =>
      apiFetch<CartographerLocation>(`/staff/cartographer/locations/${id}`, {
        method: 'PATCH',
        json: { location },
      }),
    onSuccess: (updated) => {
      qc.setQueryData(cartographerKeys.location(id), updated);
      // location(id) is already fresh from setQueryData; invalidate the list and other cached
      // locations (whose leg_count may change when unused legs are deleted on address/coord edits).
      qc.invalidateQueries({
        queryKey: cartographerKeys.locations(),
        predicate: (query) => query.queryKey[query.queryKey.length - 1] !== id,
      });
      qc.invalidateQueries({ queryKey: cartographerKeys.stats() });
      // Editing a location's address, coordinates, or capacities affects routePlan details,
      // route stop visuals/geocoded state, team board capacity estimates, and cached legs.
      qc.invalidateQueries({ queryKey: [...cartographerKeys.all, 'routePlan'] });
      qc.invalidateQueries({ queryKey: cartographerKeys.legs() });
    },
  });
}

export function useRefreshLocationImages(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<CartographerLocation>(`/staff/cartographer/locations/${id}/refresh_images`, {
        method: 'POST',
      }),
    onSuccess: (updated) => {
      qc.setQueryData(cartographerKeys.location(id), updated);
      // The list only needs a refetch for itself; location(id) is already fresh, so keep it out.
      qc.invalidateQueries({ queryKey: cartographerKeys.locations(), exact: true });
      // Route details carry per-stop image URLs (versioned), so they are stale now.
      qc.invalidateQueries({
        queryKey: [...cartographerKeys.all, 'routePlan'],
        predicate: (query) => query.queryKey.includes('routes'),
      });
    },
  });
}

export function useDeleteLocation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      apiFetch<void>(`/staff/cartographer/locations/${id}`, { method: 'DELETE' }),
    onSuccess: (_data, id) => {
      qc.removeQueries({ queryKey: cartographerKeys.location(id) });
      qc.invalidateQueries({ queryKey: cartographerKeys.locations() });
      qc.invalidateQueries({ queryKey: cartographerKeys.stats() });
    },
  });
}

export function geocodeSearch(query: string): Promise<GeocodeResult[]> {
  return apiFetch<{ results: GeocodeResult[] }>(
    `/staff/cartographer/geocode_search?query=${encodeURIComponent(query)}`,
  ).then((res) => res.results);
}

export function useStartGeocode() {
  return useMutation({
    mutationFn: (locationIds?: number[]) =>
      apiFetch<CartographerJob>('/staff/cartographer/operations/geocode', {
        method: 'POST',
        json: locationIds ? { location_ids: locationIds } : {},
      }),
  });
}

export function useStartGenerateLegs() {
  return useMutation({
    mutationFn: (routePlanId?: number) =>
      apiFetch<CartographerJob>('/staff/cartographer/operations/generate_legs', {
        method: 'POST',
        json: routePlanId ? { route_plan_id: routePlanId } : {},
      }),
  });
}

export function useCartographerJob(jobId: number | null) {
  const qc = useQueryClient();
  const lastStatusRef = useRef<CartographerJobStatus | null>(null);

  const query = useQuery({
    queryKey: jobId ? cartographerKeys.job(jobId) : [...cartographerKeys.all, 'job', 'none'],
    queryFn: () => apiFetch<CartographerJob>(`/staff/cartographer/jobs/${jobId}`),
    enabled: jobId !== null,
    refetchInterval: (q) => (q.state.data && isJobActive(q.state.data.status) ? 1500 : false),
  });

  const status = query.data?.status ?? null;
  useEffect(() => {
    const prev = lastStatusRef.current;
    lastStatusRef.current = status;
    if (status === 'completed' && prev !== 'completed') {
      qc.invalidateQueries({ queryKey: cartographerKeys.all });
    }
  }, [qc, status]);

  return query;
}

export function useRoutePlans(raceId?: number) {
  const qs = raceId ? `?race_id=${raceId}` : '';
  return useQuery({
    queryKey: cartographerKeys.routePlans(raceId),
    queryFn: () =>
      apiFetch<{ route_plans: CartographerRoutePlan[] }>(`/staff/cartographer/route_plans${qs}`),
  });
}

export function useRoutePlan(id: number) {
  return useQuery({
    queryKey: cartographerKeys.routePlan(id),
    queryFn: () => apiFetch<CartographerRoutePlan>(`/staff/cartographer/route_plans/${id}`),
    enabled: Number.isFinite(id) && id > 0,
  });
}

export function useCreateRoutePlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (routePlan: CartographerRoutePlanInput) =>
      apiFetch<CartographerRoutePlan>('/staff/cartographer/route_plans', {
        method: 'POST',
        json: { route_plan: routePlan },
      }),
    onSuccess: (created) => {
      qc.setQueryData(cartographerKeys.routePlan(created.id), created);
      qc.invalidateQueries({ queryKey: cartographerKeys.routePlans() });
      invalidateReadiness(qc);
      invalidateLocationUsage(qc);
    },
  });
}

export function useUpdateRoutePlan(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (routePlan: CartographerRoutePlanInput) =>
      apiFetch<CartographerRoutePlan>(`/staff/cartographer/route_plans/${id}`, {
        method: 'PATCH',
        json: { route_plan: routePlan },
      }),
    onSuccess: (updated) => {
      qc.setQueryData(cartographerKeys.routePlan(id), updated);
      qc.invalidateQueries({ queryKey: cartographerKeys.routePlans() });
      qc.invalidateQueries({ queryKey: cartographerKeys.routes(id) });
      qc.invalidateQueries({ queryKey: cartographerKeys.legs(id) });
      invalidateReadiness(qc);
      invalidateLocationUsage(qc);
    },
  });
}

export function useDeleteRoutePlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      apiFetch<void>(`/staff/cartographer/route_plans/${id}`, { method: 'DELETE' }),
    onSuccess: (_data, id) => {
      qc.removeQueries({ queryKey: cartographerKeys.routePlan(id) });
      qc.invalidateQueries({ queryKey: cartographerKeys.routePlans() });
      invalidateReadiness(qc);
      invalidateLocationUsage(qc);
    },
  });
}

export function useDuplicateRoutePlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      apiFetch<CartographerRoutePlan>(`/staff/cartographer/route_plans/${id}/duplicate`, {
        method: 'POST',
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: cartographerKeys.routePlans() });
      invalidateReadiness(qc);
      invalidateLocationUsage(qc);
    },
  });
}

export function useActivateRoutePlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      apiFetch<CartographerRoutePlan>(`/staff/cartographer/route_plans/${id}/activate`, {
        method: 'POST',
      }),
    onSuccess: (updated) => {
      qc.setQueryData(cartographerKeys.routePlan(updated.id), updated);
      qc.invalidateQueries({ queryKey: cartographerKeys.all });
    },
  });
}

export function useDeactivateRoutePlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      apiFetch<CartographerRoutePlan>(`/staff/cartographer/route_plans/${id}/deactivate`, {
        method: 'POST',
      }),
    onSuccess: (updated) => {
      qc.setQueryData(cartographerKeys.routePlan(updated.id), updated);
      qc.invalidateQueries({ queryKey: cartographerKeys.all });
    },
  });
}

function uploadLogoFile(path: string, file: File) {
  const formData = new FormData();
  formData.append('logo', file);
  return apiFetch<CartographerLogoResponse>(path, { method: 'PATCH', body: formData });
}

export function useUploadRoutePlanLogo(planId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => uploadLogoFile(`/staff/cartographer/route_plans/${planId}/logo`, file),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: cartographerKeys.routePlan(planId) });
      qc.invalidateQueries({ queryKey: cartographerKeys.routePlans() });
    },
  });
}

export function useDeleteRoutePlanLogo(planId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<void>(`/staff/cartographer/route_plans/${planId}/logo`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: cartographerKeys.routePlan(planId) });
      qc.invalidateQueries({ queryKey: cartographerKeys.routePlans() });
    },
  });
}

export function useUploadRaceLogo(raceId: number, _planId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => uploadLogoFile(`/staff/cartographer/races/${raceId}/logo`, file),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: cartographerKeys.all }),
        qc.invalidateQueries({ queryKey: staffRaceKey(raceId) }),
      ]),
  });
}

export function useDeleteRaceLogo(raceId: number, _planId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<void>(`/staff/cartographer/races/${raceId}/logo`, { method: 'DELETE' }),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: cartographerKeys.all }),
        qc.invalidateQueries({ queryKey: staffRaceKey(raceId) }),
      ]),
  });
}

export function usePlanLegs(planId: number, enabled = true) {
  return useQuery({
    queryKey: cartographerKeys.legs(planId),
    queryFn: () =>
      apiFetch<{ count: number; legs: CartographerLeg[] }>(
        `/staff/cartographer/legs?route_plan_id=${planId}`,
      ),
    enabled: enabled && Number.isFinite(planId) && planId > 0,
  });
}

export function useRoutes(planId: number) {
  return useQuery({
    queryKey: cartographerKeys.routes(planId),
    queryFn: () =>
      apiFetch<{ routes: CartographerRouteSummary[] }>(
        `/staff/cartographer/route_plans/${planId}/routes`,
      ),
    enabled: Number.isFinite(planId) && planId > 0,
  });
}

export function useRoute(planId: number, routeId: number) {
  return useQuery({
    queryKey: cartographerKeys.route(planId, routeId),
    queryFn: () =>
      apiFetch<CartographerRouteDetail>(
        `/staff/cartographer/route_plans/${planId}/routes/${routeId}`,
      ),
    enabled:
      Number.isFinite(planId) && planId > 0 && Number.isFinite(routeId) && routeId > 0,
  });
}

export function useCreateRoute(planId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name?: string; location_ids: number[]; selected?: boolean }) =>
      apiFetch<CartographerRouteDetail>(`/staff/cartographer/route_plans/${planId}/routes`, {
        method: 'POST',
        json: { route: input },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: cartographerKeys.routes(planId) });
      qc.invalidateQueries({ queryKey: cartographerKeys.routePlan(planId) });
      invalidateReadiness(qc);
    },
  });
}

export function useUpdateRoute(planId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      routeId,
      patch,
    }: {
      routeId: number;
      patch: { name?: string | null; notes?: string | null; selected?: boolean };
    }) =>
      apiFetch<CartographerRouteSummary>(
        `/staff/cartographer/route_plans/${planId}/routes/${routeId}`,
        {
          method: 'PATCH',
          json: { route: patch },
        },
      ),
    onMutate: async ({ routeId, patch }) => {
      if (patch.selected === undefined) return { previous: undefined };
      await qc.cancelQueries({ queryKey: cartographerKeys.routes(planId) });
      const previous = qc.getQueryData<{ routes: CartographerRouteSummary[] }>(
        cartographerKeys.routes(planId),
      );
      if (previous) {
        qc.setQueryData(cartographerKeys.routes(planId), {
          routes: previous.routes.map((route) =>
            route.id === routeId ? { ...route, ...patch } : route,
          ),
        });
      }
      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) {
        qc.setQueryData(cartographerKeys.routes(planId), context.previous);
      }
    },
    onSuccess: (_data, { routeId }) => {
      qc.invalidateQueries({ queryKey: cartographerKeys.route(planId, routeId) });
      qc.invalidateQueries({ queryKey: cartographerKeys.routePlan(planId) });
      invalidateReadiness(qc);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: cartographerKeys.routes(planId) });
    },
  });
}

export function useDeleteRoute(planId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (routeId: number) =>
      apiFetch<void>(`/staff/cartographer/route_plans/${planId}/routes/${routeId}`, {
        method: 'DELETE',
      }),
    onSuccess: (_data, routeId) => {
      qc.removeQueries({ queryKey: cartographerKeys.route(planId, routeId) });
      qc.invalidateQueries({ queryKey: cartographerKeys.routes(planId) });
      qc.invalidateQueries({ queryKey: cartographerKeys.routePlan(planId) });
      invalidateReadiness(qc);
    },
  });
}

export function useBulkSelectRoutes(planId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: number[]) =>
      apiFetch<{ selected_ids: number[] }>(
        `/staff/cartographer/route_plans/${planId}/routes/bulk_select`,
        {
          method: 'POST',
          json: { ids },
        },
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: cartographerKeys.routes(planId) });
      qc.invalidateQueries({ queryKey: cartographerKeys.routePlan(planId) });
      invalidateReadiness(qc);
    },
  });
}

export function useBulkDestroyRoutes(planId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { all: true } | { ids: number[] }) =>
      apiFetch<{ deleted_count: number }>(
        `/staff/cartographer/route_plans/${planId}/routes/bulk_destroy`,
        {
          method: 'DELETE',
          json: payload,
        },
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: cartographerKeys.routes(planId) });
      qc.invalidateQueries({ queryKey: cartographerKeys.routePlan(planId) });
      invalidateReadiness(qc);
    },
  });
}

export async function exportRoutesCsv(planId: number, ids: number[]): Promise<Blob> {
  const { token } = await apiFetch<{ token: string }>('/csrf', { skipUnauthorized: true });
  const response = await fetch(
    `/api/v1/staff/cartographer/route_plans/${planId}/routes/export_csv`,
    {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': token,
        Accept: 'text/csv, application/json',
      },
      body: JSON.stringify({ ids }),
    },
  );
  if (!response.ok) {
    const parsed = await response.json().catch(() => ({}));
    const message =
      parsed && typeof parsed === 'object' && 'error' in parsed && typeof parsed.error === 'string'
        ? parsed.error
        : `HTTP ${response.status}`;
    throw new ApiError(response.status, message);
  }
  return response.blob();
}

export function useStartGenerateRoutes(planId: number) {
  return useMutation({
    mutationFn: () =>
      apiFetch<CartographerJob>(
        `/staff/cartographer/route_plans/${planId}/operations/generate_routes`,
        { method: 'POST', json: {} },
      ),
  });
}

export function useStartRankRoutes(planId: number) {
  return useMutation({
    mutationFn: () =>
      apiFetch<CartographerJob>(
        `/staff/cartographer/route_plans/${planId}/operations/rank_routes`,
        { method: 'POST', json: {} },
      ),
  });
}

export function useAutoSelectRoutes(planId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (count: number) =>
      apiFetch<{ route_ids: number[] }>(
        `/staff/cartographer/route_plans/${planId}/operations/auto_select`,
        { method: 'POST', json: { count } },
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: cartographerKeys.routes(planId) });
      qc.invalidateQueries({ queryKey: cartographerKeys.routePlan(planId) });
      invalidateReadiness(qc);
    },
  });
}

export function useTeamAssignments(planId: number, includeUnfinalized: boolean) {
  return useQuery({
    queryKey: cartographerKeys.teamAssignments(planId, includeUnfinalized),
    queryFn: () =>
      apiFetch<CartographerTeamAssignmentsResponse>(
        `/staff/cartographer/route_plans/${planId}/team_assignments?include_unfinalized=${includeUnfinalized}`,
      ),
    enabled: Number.isFinite(planId) && planId > 0,
    // Toggling "Show unfinalized teams" changes the key: keep the board (and the open Display popover) mounted.
    placeholderData: keepPreviousData,
  });
}

export function useAssignTeam(planId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ teamId, routeId }: { teamId: number; routeId: number | null }) =>
      apiFetch(`/staff/cartographer/route_plans/${planId}/team_assignments/${teamId}`, {
        method: 'PUT',
        json: { route_id: routeId },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: cartographerKeys.routePlan(planId) });
      invalidateReadiness(qc);
    },
  });
}

export function useUnassignTeam(planId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (teamId: number) =>
      apiFetch<void>(`/staff/cartographer/route_plans/${planId}/team_assignments/${teamId}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: cartographerKeys.routePlan(planId) });
      invalidateReadiness(qc);
    },
  });
}

export function useBulkAssignTeams(planId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      assignments,
      replace = false,
    }: {
      assignments: { team_id: number; route_id: number | null }[];
      replace?: boolean;
    }) =>
      apiFetch<{ updated_count: number; assigned_teams: number }>(
        `/staff/cartographer/route_plans/${planId}/team_assignments/bulk`,
        {
          method: 'POST',
          json: { assignments, replace },
        },
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: cartographerKeys.routePlan(planId) });
      invalidateReadiness(qc);
    },
  });
}

export function useClearTeamAssignments(planId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<{ deleted_count: number }>(
        `/staff/cartographer/route_plans/${planId}/team_assignments/clear`,
        { method: 'DELETE' },
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: cartographerKeys.routePlan(planId) });
      invalidateReadiness(qc);
    },
  });
}

export function useUpdateTeamBib(raceId: number, _planId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ teamId, bibNumber }: { teamId: number; bibNumber: string }) =>
      apiFetch(`/staff/cartographer/races/${raceId}/teams/${teamId}/bib`, {
        method: 'PUT',
        json: { bib_number: bibNumber.trim() === '' ? null : bibNumber.trim() },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: cartographerKeys.all });
    },
  });
}

export function useClearRaceBibs(raceId: number, _planId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<{ cleared_count: number }>(`/staff/cartographer/races/${raceId}/bibs`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: cartographerKeys.all });
    },
  });
}

export function useAutoFillRaceBibs(raceId: number, _planId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ startNumber, teamIds }: { startNumber: number; teamIds: number[] }) =>
      apiFetch<{ assigned_count: number; assignments: Record<string, number> }>(
        `/staff/cartographer/races/${raceId}/bibs/auto_fill`,
        {
          method: 'POST',
          json: { start_number: startNumber, team_ids: teamIds },
        },
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: cartographerKeys.all });
    },
  });
}

export function useAutoAssignTeams(planId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (includeUnfinalized: boolean) =>
      apiFetch<{
        assigned_count: number;
        clusters_placed: number;
        route_counts: Record<string, number>;
        warnings?: string[];
      }>(
        `/staff/cartographer/route_plans/${planId}/team_assignments/auto_assign`,
        {
          method: 'POST',
          json: { include_unfinalized: includeUnfinalized },
        },
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: cartographerKeys.routePlan(planId) });
      invalidateReadiness(qc);
    },
  });
}

export function usePlanExports(planId: number) {
  return useQuery({
    queryKey: cartographerKeys.exports(planId),
    queryFn: () =>
      apiFetch<{ exports: CartographerExport[] }>(
        `/staff/cartographer/route_plans/${planId}/exports`,
      ),
    enabled: Number.isFinite(planId) && planId > 0,
  });
}

export function useCreateExport(planId: number) {
  return useMutation({
    mutationFn: (input: {
      export_type: CartographerExportType;
      route_ids?: number[];
      include_unfinalized?: boolean;
      name_mode?: 'natural' | 'library';
    }) =>
      apiFetch<CartographerJob>(`/staff/cartographer/route_plans/${planId}/exports`, {
        method: 'POST',
        json: input,
      }),
  });
}
