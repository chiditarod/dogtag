import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, apiFetch } from '@/lib/api-client';
import { t } from '@/locales/en';
import { cartographerKeys, isJobActive, useCartographerJob } from '../api/cartographer-api';
import type { CartographerJob } from '../types';

export interface UseJobRunnerOptions {
  fallbackErrorKey?: Parameters<typeof t>[0];
  routePlanId?: number | null;
  jobTypes?: readonly string[];
}

export function useJobRunner(
  optionsOrKey: Parameters<typeof t>[0] | UseJobRunnerOptions = 'staff.cartographer.ops.error',
) {
  const qc = useQueryClient();
  const options: UseJobRunnerOptions =
    typeof optionsOrKey === 'string' ? { fallbackErrorKey: optionsOrKey } : optionsOrKey;
  const { fallbackErrorKey = 'staff.cartographer.ops.error', routePlanId, jobTypes } = options;
  const jobTypesKey = jobTypes?.join(',') ?? '';

  const [activeJobId, setActiveJobId] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (activeJobId !== null || !jobTypesKey) return;
    let cancelled = false;
    const search = new URLSearchParams({ active: 'true' });
    if (routePlanId !== undefined) {
      search.set('route_plan_id', routePlanId === null ? 'none' : String(routePlanId));
    }
    const allowed = new Set(jobTypesKey.split(','));
    void qc
      .fetchQuery({
        queryKey: cartographerKeys.jobs({ routePlanId, activeOnly: true }),
        queryFn: () =>
          apiFetch<{ jobs: CartographerJob[] }>(`/staff/cartographer/jobs?${search.toString()}`),
      })
      .then((data) => {
        if (cancelled) return;
        const match = data.jobs.find(
          (candidate) => isJobActive(candidate.status) && allowed.has(candidate.job_type),
        );
        if (match) setActiveJobId((prev) => prev ?? match.id);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeJobId, jobTypesKey, qc, routePlanId]);

  const jobQuery = useCartographerJob(activeJobId);
  const job = jobQuery.data;
  const jobRunning = job ? isJobActive(job.status) : false;

  const runJob = async (runner: () => Promise<{ id: number }>) => {
    setNotice(null);
    setError(null);
    try {
      const created = await runner();
      setActiveJobId(created.id);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const conflictId = err.body.active_job_id;
        if (typeof conflictId === 'number') setActiveJobId(conflictId);
        setNotice(t('staff.cartographer.ops.conflict'));
      } else {
        setError(err instanceof ApiError ? err.message : t(fallbackErrorKey));
      }
    }
  };

  return {
    activeJobId,
    setActiveJobId,
    job,
    jobRunning,
    notice,
    setNotice,
    error,
    setError,
    runJob,
  };
}
