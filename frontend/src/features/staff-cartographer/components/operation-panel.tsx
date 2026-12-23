import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/field';
import { InfoTip } from '@/components/ui/info-tip';
import { ApiError } from '@/lib/api-client';
import { t } from '@/locales/en';
import { useAutoSelectRoutes, useStartGenerateRoutes } from '../api/cartographer-api';
import { useJobRunner } from '../hooks/use-job-runner';
import type { CartographerRoutePlan } from '../types';
import { JobProgress } from './job-progress';

interface OperationPanelProps {
  plan: CartographerRoutePlan;
  generatedRouteCount: number;
}

type SuggestPlan = Pick<
  CartographerRoutePlan,
  'locations' | 'start_id' | 'finish_id' | 'max_teams' | 'people_per_team'
>;

/**
 * How many balanced routes to pick by default: enough that the busiest checkpoint (the one with the
 * smallest capacity) can hold every team, given each route spreads teams over its own checkpoints.
 * Without capacities or a team limit it falls back to `min(generatedRouteCount, 8)`. Always between 1
 * and the number of generated routes.
 */
export function computeSuggestedBalancedCount(
  plan: SuggestPlan,
  generatedRouteCount: number,
): number {
  const pool = plan.locations ?? [];
  const checkpoints = pool.filter((l) => l.id !== plan.start_id && l.id !== plan.finish_id);
  const candidates = checkpoints.length > 0 ? checkpoints : pool;
  const positiveCaps = candidates
    .map((l) =>
      l.ideal_capacity && l.ideal_capacity > 0
        ? l.ideal_capacity
        : l.max_capacity && l.max_capacity > 0
          ? l.max_capacity
          : 0,
    )
    .filter((cap) => cap > 0);

  let suggested: number;
  if (positiveCaps.length > 0 && plan.max_teams && plan.max_teams > 0) {
    const minCap = Math.min(...positiveCaps);
    const peoplePerTeam = Math.max(plan.people_per_team ?? 5, 1);
    const bottleneckTeamCap = Math.max(Math.floor(minCap / peoplePerTeam), 1);
    suggested = Math.ceil(plan.max_teams / bottleneckTeamCap);
  } else {
    suggested = Math.min(generatedRouteCount, 8);
  }
  return Math.min(Math.max(suggested, 1), Math.max(generatedRouteCount, 1));
}

export function OperationPanel({ plan, generatedRouteCount }: OperationPanelProps) {
  const startGenerate = useStartGenerateRoutes(plan.id);
  const autoSelect = useAutoSelectRoutes(plan.id);
  const suggestedCount = computeSuggestedBalancedCount(plan, generatedRouteCount);
  // Untouched, the box follows the suggestion (which moves as routes are generated).
  const [editedCount, setEditedCount] = useState<string | null>(null);
  const autoCount = editedCount ?? String(suggestedCount);
  const { job, jobRunning, notice, setNotice, error, setError, runJob } = useJobRunner({
    routePlanId: plan.id,
    // Legs and ranking jobs started elsewhere still resume here.
    jobTypes: ['generate_routes', 'generate_legs', 'rank_routes'],
  });
  const truncated = job?.status === 'completed' && job.metadata?.truncated === true;
  const inputId = `auto-select-${plan.id}`;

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
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <h3 className="font-display text-base font-semibold text-navy">
            {t('staff.cartographer.plans.ops.heading')}
          </h3>
          <p className="text-xs text-navy/70">{t('staff.cartographer.plans.ops.generateHelp')}</p>
        </div>
        <Button
          variant="primary"
          loading={startGenerate.isPending}
          disabled={jobRunning}
          onClick={() => void runJob(() => startGenerate.mutateAsync())}
        >
          {t('staff.cartographer.plans.ops.generate')}
        </Button>
      </div>

      {generatedRouteCount > 0 && (
        <form
          noValidate
          onSubmit={(event) => void handleAutoSelect(event)}
          className="flex flex-wrap items-end gap-2 border-t border-flag/40 pt-3"
        >
          <div className="w-28">
            <div className="mb-1 flex items-center gap-1">
              <label
                htmlFor={inputId}
                className="block text-xs font-semibold uppercase tracking-wide text-navy/70"
              >
                {t('staff.cartographer.plans.ops.autoSelectLabel')}
              </label>
              <InfoTip label={t('staff.cartographer.plans.ops.autoSelectInfoLabel')}>
                {t('staff.cartographer.plans.ops.autoSelectInfo', { count: suggestedCount })}
              </InfoTip>
            </div>
            <Input
              id={inputId}
              type="number"
              min={1}
              max={generatedRouteCount}
              value={autoCount}
              onChange={(event) => setEditedCount(event.target.value)}
            />
          </div>
          <Button type="submit" variant="secondary" loading={autoSelect.isPending}>
            {t('staff.cartographer.plans.ops.autoSelect', { count: autoCount || '…' })}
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

      <JobProgress job={job} isStarting={startGenerate.isPending} />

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
