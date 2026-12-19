import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DialogSheet } from '@/components/ui/dialog-sheet';
import { QueryError, QueryLoading } from '@/components/ui/query-state';
import { t } from '@/locales/en';
import {
  useCartographerRaces,
  useCartographerStats,
  useStartGenerateLegs,
  useStartGeocode,
} from '../api/cartographer-api';
import { useJobRunner } from '../hooks/use-job-runner';
import { JobProgress } from './job-progress';

export function CartographerDashboard() {
  const statsQuery = useCartographerStats();
  const racesQuery = useCartographerRaces();
  const startGeocode = useStartGeocode();
  const startGenerateLegs = useStartGenerateLegs();
  const { job, jobRunning, notice: opNotice, error: opError, runJob: handleStart } = useJobRunner({
    routePlanId: null,
    jobTypes: ['geocode_locations', 'generate_legs'],
  });
  const [confirmLegs, setConfirmLegs] = useState(false);
  const confirmTitleId = useId();

  if (statsQuery.isLoading || racesQuery.isLoading) return <QueryLoading />;
  if (statsQuery.isError || racesQuery.isError) {
    return (
      <QueryError
        onRetry={() => {
          void statsQuery.refetch();
          void racesQuery.refetch();
        }}
      />
    );
  }

  const stats = statsQuery.data;
  const races = racesQuery.data?.races ?? [];
  const locationCount = stats?.locations ?? 0;
  const estimatedPairs = locationCount > 1 ? locationCount * (locationCount - 1) : 0;

  const statItems = [
    { label: t('staff.cartographer.stats.locations'), value: stats?.locations ?? 0 },
    { label: t('staff.cartographer.stats.ungeocoded'), value: stats?.ungeocoded_locations ?? 0 },
    { label: t('staff.cartographer.stats.legs'), value: stats?.legs ?? 0 },
    { label: t('staff.cartographer.stats.routePlans'), value: stats?.route_plans ?? 0 },
    { label: t('staff.cartographer.stats.completeRoutes'), value: stats?.complete_routes ?? 0 },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {statItems.map((item) => (
          <Card key={item.label} className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-navy/70">{item.label}</p>
            <p className="mt-1 font-display text-2xl font-bold text-navy">{item.value}</p>
          </Card>
        ))}
      </div>

      <Card className="space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-semibold text-navy">{t('staff.cartographer.ops.heading')}</h2>
          <p className="text-sm text-navy/80">{t('staff.cartographer.ops.description')}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            loading={startGeocode.isPending}
            disabled={jobRunning || startGenerateLegs.isPending}
            onClick={() => void handleStart(() => startGeocode.mutateAsync(undefined))}
          >
            {t('staff.cartographer.ops.geocode')}
          </Button>
          <Button
            variant="secondary"
            loading={startGenerateLegs.isPending}
            disabled={jobRunning || startGeocode.isPending}
            onClick={() => setConfirmLegs(true)}
          >
            {t('staff.cartographer.ops.generateLegs')}
          </Button>
        </div>

        {opNotice && <p className="text-sm text-navy/80">{opNotice}</p>}
        {opError && (
          <p role="alert" className="text-sm text-starText">
            {opError}
          </p>
        )}

        <JobProgress job={job} isStarting={startGeocode.isPending || startGenerateLegs.isPending} />
      </Card>

      {confirmLegs && (
        <DialogSheet
          labelledBy={confirmTitleId}
          onClose={() => setConfirmLegs(false)}
          closeOnBackdrop
        >
          <div className="space-y-4 p-5">
            <h3 id={confirmTitleId} className="font-display text-lg font-semibold text-navy">
              {t('staff.cartographer.ops.generateLegsConfirmTitle')}
            </h3>
            <p className="text-sm text-navy/80">
              {t('staff.cartographer.ops.generateLegsConfirmBody', {
                locations: locationCount,
                pairs: estimatedPairs,
              })}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirmLegs(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  setConfirmLegs(false);
                  void handleStart(() => startGenerateLegs.mutateAsync(undefined));
                }}
              >
                {t('staff.cartographer.ops.generateLegsConfirmSubmit')}
              </Button>
            </div>
          </div>
        </DialogSheet>
      )}

      <Card className="space-y-3">
        <h2 className="font-display text-lg font-semibold text-navy">{t('staff.cartographer.races.heading')}</h2>
        {races.length === 0 ? (
          <p className="text-sm text-navy/70">{t('staff.cartographer.races.empty')}</p>
        ) : (
          <ul className="divide-y divide-flag/40">
            {races.map((race) => (
              <li key={race.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="break-words font-semibold text-navy">{race.name}</p>
                  <p className="text-xs text-navy/70">
                    {race.race_datetime ? race.race_datetime.slice(0, 10) : t('staff.cartographer.races.noDate')}
                    {' · '}
                    {race.max_teams ?? t('staff.cartographer.races.noLimit')}
                  </p>
                </div>
                <div className="text-right text-sm text-navy/80">
                  <p>
                    {t('staff.cartographer.races.teams', {
                      finalized: race.finalized_team_count,
                      total: race.team_count,
                    })}
                  </p>
                  <p className="text-xs text-navy/70">
                    {t('staff.cartographer.races.plans', { count: race.route_plan_count })}
                  </p>
                  <div className="mt-1 flex flex-wrap justify-end gap-3 text-xs">
                    <Link
                      to={`/staff/cartographer/plans?race_id=${race.id}`}
                      className="font-semibold text-link hover:underline"
                    >
                      {t('staff.cartographer.races.viewPlans')}
                    </Link>
                    {race.active_route_plan_id && (
                      <Link
                        to={`/staff/cartographer/plans/${race.active_route_plan_id}`}
                        className="font-semibold text-link hover:underline"
                      >
                        {t('staff.cartographer.races.activePlan')}
                      </Link>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
