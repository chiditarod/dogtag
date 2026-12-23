import { useId, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DialogSheet } from '@/components/ui/dialog-sheet';
import { Input } from '@/components/ui/field';
import { ApiError } from '@/lib/api-client';
import { t } from '@/locales/en';
import { useCreateRoute, usePlanLegs, useStartGenerateLegs } from '../api/cartographer-api';
import { useJobRunner } from '../hooks/use-job-runner';
import type { CartographerLeg, CartographerRoutePlan } from '../types';
import { abbreviateLocation, formatMeters } from '../utils/location-badges';
import { JobProgress } from './job-progress';

interface CreateRouteModalProps {
  plan: CartographerRoutePlan;
  locationColorMap: Map<number, string>;
  onClose: () => void;
}

export function CreateRouteModal({
  plan,
  locationColorMap,
  onClose,
}: CreateRouteModalProps) {
  const titleId = useId();
  const [name, setName] = useState('');
  const [checkpoints, setCheckpoints] = useState<number[]>([]);
  const [selectOnCreate, setSelectOnCreate] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const legsQuery = usePlanLegs(plan.id, true);
  const createRoute = useCreateRoute(plan.id);
  const legs = useMemo(() => legsQuery.data?.legs ?? [], [legsQuery.data]);
  const startLegs = useStartGenerateLegs();
  const prepare = useJobRunner({ routePlanId: plan.id, jobTypes: ['generate_legs'] });
  const prepareDone = prepare.job?.status === 'completed';

  // Every ordered pair of pool locations is a walking leg. Fewer valid legs than that can mean some
  // were never measured; one click measures the rest (cached pairs cost nothing).
  const poolCount = plan.location_ids.length;
  const expectedLegs = poolCount > 1 ? poolCount * (poolCount - 1) : 0;
  const missingLegs =
    legsQuery.isSuccess &&
    ((expectedLegs > 0 && legs.length < expectedLegs) || (legs.length === 0 && poolCount >= 2));
  const showPrepare = missingLegs && (!prepareDone || legs.length === 0);

  const adjacency = useMemo(() => {
    const map = new Map<number, CartographerLeg[]>();
    for (const leg of legs) {
      const list = map.get(leg.start.id) ?? [];
      list.push(leg);
      map.set(leg.start.id, list);
    }
    return map;
  }, [legs]);

  const currentTail = checkpoints.length > 0 ? checkpoints[checkpoints.length - 1] : plan.start_id;
  const tailLegs = useMemo(() => adjacency.get(currentTail) ?? [], [adjacency, currentTail]);

  const canFinish = useMemo(
    () => tailLegs.some((leg) => leg.finish.id === plan.finish_id),
    [tailLegs, plan.finish_id],
  );

  const nextOptions = useMemo(() => {
    const visited = new Set([plan.start_id, ...checkpoints]);
    return tailLegs.filter((leg) => !visited.has(leg.finish.id) && leg.finish.id !== plan.finish_id);
  }, [tailLegs, plan.start_id, plan.finish_id, checkpoints]);

  const fullSequence = useMemo(() => {
    const ids = [plan.start_id, ...checkpoints];
    if (canFinish && (plan.start_id !== plan.finish_id || checkpoints.length > 0)) {
      ids.push(plan.finish_id);
    }
    return ids;
  }, [plan.start_id, plan.finish_id, checkpoints, canFinish]);

  const totalDistanceMeters = useMemo(() => {
    let total = 0;
    for (let i = 0; i < fullSequence.length - 1; i += 1) {
      const leg = (adjacency.get(fullSequence[i]) ?? []).find(
        (candidate) => candidate.finish.id === fullSequence[i + 1],
      );
      if (leg) total += leg.distance;
    }
    return total;
  }, [fullSequence, adjacency]);

  const locationName = (id: number) =>
    plan.locations?.find((loc) => loc.id === id)?.name ?? `#${id}`;

  const canSubmit =
    canFinish && (plan.start_id !== plan.finish_id || checkpoints.length > 0);

  const handleSubmit = async () => {
    setError(null);
    try {
      await createRoute.mutateAsync({
        name: name.trim() || undefined,
        location_ids: checkpoints,
        selected: selectOnCreate,
      });
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('staff.cartographer.routes.modal.error'));
    }
  };

  return (
    <DialogSheet labelledBy={titleId} onClose={onClose} closeOnBackdrop>
      <div className="space-y-4 overflow-y-auto p-5">
        <h3 id={titleId} className="font-display text-lg font-semibold text-navy">
          {t('staff.cartographer.routes.modal.title')}
        </h3>

        {(showPrepare || prepare.job) && (
          <div
            role="region"
            aria-label={t('staff.cartographer.routes.modal.prepareRegion')}
            className="space-y-2 rounded-md border border-amber-400/70 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-600/70 dark:bg-amber-950/40 dark:text-amber-200"
          >
            {showPrepare && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="min-w-0 flex-1">
                  {legs.length === 0
                    ? t('staff.cartographer.routes.modal.noLegs')
                    : t('staff.cartographer.routes.modal.missingLegs', {
                        count: legs.length,
                        expected: expectedLegs,
                      })}
                </p>
                <Button
                  variant="secondary"
                  loading={startLegs.isPending}
                  disabled={prepare.jobRunning}
                  onClick={() => void prepare.runJob(() => startLegs.mutateAsync(plan.id))}
                >
                  {t('staff.cartographer.routes.modal.prepare')}
                </Button>
              </div>
            )}
            {prepare.notice && <p role="status">{prepare.notice}</p>}
            {prepare.error && (
              <p role="alert" className="text-starText">
                {prepare.error}
              </p>
            )}
            <JobProgress job={prepare.job} isStarting={startLegs.isPending} />
          </div>
        )}

        <div className="space-y-1">
          <label htmlFor="custom-route-name" className="text-sm font-semibold text-navy">
            {t('staff.cartographer.routes.modal.name')}
          </label>
          <Input
            id="custom-route-name"
            type="text"
            value={name}
            placeholder={t('staff.cartographer.routes.modal.namePlaceholder')}
            onChange={(event) => setName(event.target.value)}
          />
        </div>

        <div className="space-y-2">
          <p className="text-sm font-semibold text-navy">
            {t('staff.cartographer.routes.modal.path')}
          </p>
          <div className="flex flex-wrap items-center gap-1 rounded-md border border-flag/60 bg-page p-3">
            {fullSequence.map((locId, index) => (
              <span key={`${locId}-${index}`} className="flex items-center gap-1">
                {index > 0 && <span className="text-xs text-navy/60">→</span>}
                <Badge className={locationColorMap.get(locId) ?? ''}>
                  {abbreviateLocation(locationName(locId))}
                  {index === 0 ? ` ${t('staff.cartographer.routes.modal.startTag')}` : ''}
                  {index === fullSequence.length - 1 && canSubmit
                    ? ` ${t('staff.cartographer.routes.modal.finishTag')}`
                    : ''}
                </Badge>
              </span>
            ))}
          </div>
          {totalDistanceMeters > 0 && (
            <p className="text-xs text-navy/70">
              {t('staff.cartographer.routes.modal.totalDistance', {
                distance: formatMeters(totalDistanceMeters, plan.distance_unit),
              })}
            </p>
          )}
          {canFinish && checkpoints.length === 0 && plan.start_id !== plan.finish_id && (
            <p className="text-xs text-navy/80">
              {t('staff.cartographer.routes.modal.directReady')}
            </p>
          )}
          {plan.start_id === plan.finish_id && checkpoints.length === 0 && (
            <p className="text-xs text-navy/80">
              {t('staff.cartographer.routes.modal.needCheckpoint')}
            </p>
          )}
        </div>

        <div className="space-y-1">
          <label htmlFor="custom-route-checkpoint" className="text-sm font-semibold text-navy">
            {t('staff.cartographer.routes.modal.addCheckpoint')}
          </label>
          <div className="flex flex-wrap gap-2">
            <select
              id="custom-route-checkpoint"
              value=""
              disabled={nextOptions.length === 0}
              onChange={(event) => {
                if (event.target.value) {
                  setCheckpoints((prev) => [...prev, Number(event.target.value)]);
                }
              }}
              className="block min-h-11 min-w-0 flex-1 rounded-md border border-flag bg-card px-3 py-2 text-sm text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-link disabled:opacity-60"
            >
              <option value="">
                {nextOptions.length === 0
                  ? t('staff.cartographer.routes.modal.noneReachable')
                  : t('staff.cartographer.routes.modal.selectNext')}
              </option>
              {nextOptions.map((leg) => (
                <option key={leg.id} value={leg.finish.id}>
                  {leg.finish.name} ({formatMeters(leg.distance, plan.distance_unit)})
                </option>
              ))}
            </select>
            <Button
              variant="secondary"
              disabled={checkpoints.length === 0}
              onClick={() => setCheckpoints((prev) => prev.slice(0, -1))}
            >
              {t('staff.cartographer.routes.modal.undo')}
            </Button>
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-sm text-navy">
          <input
            type="checkbox"
            checked={selectOnCreate}
            onChange={(event) => setSelectOnCreate(event.target.checked)}
            className="h-4 w-4 rounded border-flag"
          />
          {t('staff.cartographer.routes.modal.selectOnCreate')}
        </label>

        {error && (
          <p role="alert" className="text-sm text-starText">
            {error}
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            loading={createRoute.isPending}
            disabled={!canSubmit}
            onClick={() => void handleSubmit()}
          >
            {t('staff.cartographer.routes.modal.submit')}
          </Button>
        </div>
      </div>
    </DialogSheet>
  );
}
