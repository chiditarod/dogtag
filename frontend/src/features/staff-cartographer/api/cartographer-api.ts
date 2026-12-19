import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import type {
  CartographerJob,
  CartographerJobStatus,
  CartographerLocation,
  CartographerLocationInput,
  CartographerRace,
  CartographerStats,
  GeocodeResult,
} from '../types';

export const cartographerKeys = {
  all: ['staff', 'cartographer'] as const,
  stats: () => [...cartographerKeys.all, 'stats'] as const,
  races: () => [...cartographerKeys.all, 'races'] as const,
  locations: () => [...cartographerKeys.all, 'locations'] as const,
  location: (id: number) => [...cartographerKeys.locations(), id] as const,
  job: (id: number) => [...cartographerKeys.all, 'job', id] as const,
  jobs: (params?: { routePlanId?: number | null; activeOnly?: boolean }) =>
    [...cartographerKeys.all, 'jobs', params ?? {}] as const,
};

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
      qc.invalidateQueries({ queryKey: cartographerKeys.locations() });
      qc.invalidateQueries({ queryKey: cartographerKeys.stats() });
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
      qc.invalidateQueries({ queryKey: cartographerKeys.stats() });
      qc.invalidateQueries({ queryKey: cartographerKeys.locations() });
    }
  }, [qc, status]);

  return query;
}
