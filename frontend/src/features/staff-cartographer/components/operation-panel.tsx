import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/field';
import { ApiError } from '@/lib/api-client';
import { t } from '@/locales/en';
import {
  useAutoSelectRoutes,
  useStartGenerateLegs,
  useStartGenerateRoutes,
  useStartRankRoutes,
} from '../api/cartographer-api';
import { useJobRunner } from '../hooks/use-job-runner';
import type { CartographerRoutePlan } from '../types';
import { JobProgress } from './job-progress';

interface OperationPanelProps {
  plan: CartographerRoutePlan;
  generatedRouteCount: number;
}

export function OperationPanel({ plan, generatedRouteCount }: OperationPanelProps) {
  const startLegs = useStartGenerateLegs();
  const startGenerate = useStartGenerateRoutes(plan.id);
  const startRank = useStartRankRoutes(plan.id);
  const autoSelect = useAutoSelectRoutes(plan.id);
  const [autoCount, setAutoCount] = useState(() =>
    String(Math.max(1, Math.min(generatedRouteCount || 1, plan.max_teams ?? 10))),
  );
  const { job, jobRunning, notice, setNotice, error, setError, runJob } = useJobRunner({
    routePlanId: plan.id,
    jobTypes: ['generate_legs', 'generate_routes', 'rank_routes'],
  });
  const truncated = job?.status === 'completed' && job.metadata?.truncated === true;
  const anyStarting = startLegs.isPending || startGenerate.isPending || startRank.isPending;

  const handleAutoSelect = async (event: React.FormEvent) => {
    event.preventDefault();
    setNotice(null);
    setError(null);
    const parsed = Number.parseInt(autoCount, 10);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > generatedRouteCount) {
      setError(t('staff.cartographer.plans.ops.invalidCount', { max: generatedRouteCount }));
      return;
    }
    try {
      const result = await autoSelect.mutateAsync(parsed);
      setNotice(
        t('staff.cartographer.plans.ops.autoSelected', { count: result.route_ids.length }),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('staff.cartographer.ops.error'));
    }
  };

  return (
    <Card className="space-y-4">
      <h3 className="font-display text-base font-semibold text-navy">
        {t('staff.cartographer.plans.ops.heading')}
      </h3>

      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          loading={startLegs.isPending}
          disabled={jobRunning || startGenerate.isPending || startRank.isPending}
          onClick={() => void runJob(() => startLegs.mutateAsync(plan.id))}
        >
          {t('staff.cartographer.plans.ops.generateLegs')}
        </Button>
        <Button
          variant="primary"
          loading={startGenerate.isPending}
          disabled={jobRunning || startLegs.isPending || startRank.isPending}
          onClick={() => void runJob(() => startGenerate.mutateAsync())}
        >
          {t('staff.cartographer.plans.ops.generate')}
        </Button>
        <Button
          variant="secondary"
          loading={startRank.isPending}
          disabled={jobRunning || startLegs.isPending || startGenerate.isPending || plan.complete_route_count === 0}
          onClick={() => void runJob(() => startRank.mutateAsync())}
        >
          {t('staff.cartographer.plans.ops.rank')}
        </Button>
      </div>

      {generatedRouteCount > 0 && (
        <form noValidate onSubmit={(event) => void handleAutoSelect(event)} className="flex flex-wrap items-end gap-2">
          <div className="w-28">
            <label
              htmlFor={`auto-select-${plan.id}`}
              className="mb-1 block text-xs font-semibold uppercase tracking-wide text-navy/70"
            >
              {t('staff.cartographer.plans.ops.autoSelectLabel')}
            </label>
            <Input
              id={`auto-select-${plan.id}`}
              type="number"
              min={1}
              max={generatedRouteCount}
              value={autoCount}
              onChange={(event) => setAutoCount(event.target.value)}
            />
          </div>
          <Button type="submit" variant="secondary" loading={autoSelect.isPending}>
            {t('staff.cartographer.plans.ops.autoSelect')}
          </Button>
        </form>
      )}

      {notice && (
        <p role="status" className="text-sm text-navy/80">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-starText">
          {error}
        </p>
      )}

      <JobProgress job={job} isStarting={anyStarting} />

      {truncated && (
        <p
          role="status"
          className="rounded-md border border-amber-400/70 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-600/70 dark:bg-amber-950/40 dark:text-amber-200"
        >
          {t('staff.cartographer.plans.ops.truncated')}
        </p>
      )}
    </Card>
  );
}
