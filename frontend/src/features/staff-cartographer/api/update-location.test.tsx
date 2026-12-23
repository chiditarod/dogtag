import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { queryConfig } from '@/lib/react-query';
import { server } from '@/test/server';
import { makeLocation } from '../test-fixtures';
import { cartographerKeys, useUpdateLocation } from './cartographer-api';

describe('useUpdateLocation', () => {
  it('writes the location cache and invalidates lists, stats and route details', async () => {
    const updated = makeLocation({ id: 5, images_version: 1766200000 });
    let locationGets = 0;
    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.patch('/api/v1/staff/cartographer/locations/5', () => HttpResponse.json(updated)),
      http.get('/api/v1/staff/cartographer/locations/5', () => {
        locationGets += 1;
        return HttpResponse.json(updated);
      }),
    );
    const qc = new QueryClient({ defaultOptions: queryConfig });
    qc.setQueryData(cartographerKeys.location(5), makeLocation({ id: 5 }));
    qc.setQueryData(cartographerKeys.locations(), { locations: [] });
    qc.setQueryData(cartographerKeys.route(10, 50), { id: 50 });
    qc.setQueryData(cartographerKeys.stats(), { locations: 1 });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useUpdateLocation(5), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ name: 'Moved' } as never);
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(qc.getQueryData(cartographerKeys.location(5))).toEqual(updated);
    expect(qc.getQueryState(cartographerKeys.locations())?.isInvalidated).toBe(true);
    expect(qc.getQueryState(cartographerKeys.route(10, 50))?.isInvalidated).toBe(true);
    expect(qc.getQueryState(cartographerKeys.stats())?.isInvalidated).toBe(true);
    expect(qc.getQueryState(cartographerKeys.location(5))?.isInvalidated).toBe(false);
    expect(locationGets).toBe(0);
  });
});
