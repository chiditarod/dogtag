import { useId, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ButtonLink } from '@/components/ui/button-link';
import { Card } from '@/components/ui/card';
import { DialogSheet } from '@/components/ui/dialog-sheet';
import { QueryError, QueryLoading } from '@/components/ui/query-state';
import { ApiError } from '@/lib/api-client';
import { t } from '@/locales/en';
import {
  useActivateRoutePlan,
  useDeleteRoutePlan,
  useDuplicateRoutePlan,
  useRoutePlan,
  useRoutes,
} from '../api/cartographer-api';
import { buildLocationColorMap } from '../utils/location-badges';
import { CreateRouteModal } from './create-route-modal';
import { ExportsCard } from './exports-card';
import { OperationPanel } from './operation-panel';
import { RoutePlanLogoCard } from './route-plan-logo-card';
import { RoutesList } from './routes-list';
import { SelectionFrequencyMatrix } from './selection-frequency-matrix';

export function RoutePlanDetailPage() {
  const { planId } = useParams();
  const id = Number(planId);
  const navigate = useNavigate();
  const dialogTitleId = useId();

  const planQuery = useRoutePlan(id);
  const routesQuery = useRoutes(id);
  const activatePlan = useActivateRoutePlan();
  const duplicatePlan = useDuplicateRoutePlan();
  const deletePlan = useDeleteRoutePlan();

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const plan = planQuery.data;
  const routes = useMemo(() => routesQuery.data?.routes ?? [], [routesQuery.data]);
  const selectedIds = useMemo(
    () => new Set(routes.filter((route) => route.selected).map((route) => route.id)),
    [routes],
  );
  const generatedRouteCount = useMemo(
    () => routes.filter((route) => !route.custom).length,
    [routes],
  );
  const locationColorMap = useMemo(
    () => buildLocationColorMap(plan?.location_ids ?? []),
    [plan?.location_ids],
  );

  if (planQuery.isLoading || routesQuery.isLoading) return <QueryLoading />;
  if (planQuery.isError || !plan || routesQuery.isError) {
    return (
      <QueryError
        onRetry={() => {
          void planQuery.refetch();
          void routesQuery.refetch();
        }}
      />
    );
  }

  const handleActivate = async () => {
    setActionError(null);
    try {
      await activatePlan.mutateAsync(plan.id);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : t('staff.cartographer.plans.actionError'),
      );
    }
  };

  const handleDuplicate = async () => {
    setActionError(null);
    try {
      const copy = await duplicatePlan.mutateAsync(plan.id);
      navigate(`/staff/cartographer/plans/${copy.id}`);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : t('staff.cartographer.plans.actionError'),
      );
    }
  };

  const handleDelete = async () => {
    setActionError(null);
    try {
      await deletePlan.mutateAsync(plan.id);
      setConfirmDelete(false);
      navigate('/staff/cartographer/plans');
    } catch (err) {
      setConfirmDelete(false);
      setActionError(
        err instanceof ApiError ? err.message : t('staff.cartographer.plans.actionError'),
      );
    }
  };

  const summaryItems: { label: string; value: string | number }[] = [
    { label: t('staff.cartographer.plans.summary.stops'), value: plan.num_stops },
    { label: t('staff.cartographer.plans.summary.maxTeams'), value: plan.max_teams ?? '—' },
    { label: t('staff.cartographer.plans.summary.perTeam'), value: plan.people_per_team ?? '—' },
    {
      label: t('staff.cartographer.plans.summary.totalDist'),
      value: `${plan.min_total_distance}–${plan.max_total_distance} ${plan.distance_unit}`,
    },
    {
      label: t('staff.cartographer.plans.summary.legDist'),
      value: `${plan.min_leg_distance}–${plan.max_leg_distance} ${plan.distance_unit}`,
    },
    { label: t('staff.cartographer.plans.summary.start'), value: plan.start?.name ?? '—' },
    { label: t('staff.cartographer.plans.summary.finish'), value: plan.finish?.name ?? '—' },
    { label: t('staff.cartographer.plans.summary.legs'), value: plan.leg_count ?? 0 },
    { label: t('staff.cartographer.plans.summary.routes'), value: plan.complete_route_count },
  ];

  return (
    <div className="space-y-4">
      <Link
        to="/staff/cartographer/plans"
        className="inline-block text-sm font-semibold text-link hover:underline"
      >
        {t('staff.cartographer.plans.back')}
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="break-words font-display text-xl font-semibold text-navy">
              {plan.name}
            </h2>
            <Badge tone={plan.active ? 'success' : 'neutral'}>
              {plan.active
                ? t('staff.cartographer.plans.active')
                : t('staff.cartographer.plans.inactive')}
            </Badge>
          </div>
          <p className="text-sm text-navy/70">{plan.race_name}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          {!plan.active && (
            <Button
              variant="primary"
              loading={activatePlan.isPending}
              onClick={() => void handleActivate()}
            >
              {t('staff.cartographer.plans.activate')}
            </Button>
          )}
          <ButtonLink to={`/staff/cartographer/plans/${plan.id}/teams`} variant="secondary">
            {t('staff.cartographer.teams.openBoard')}
          </ButtonLink>
          <ButtonLink to={`/staff/cartographer/plans/${plan.id}/edit`} variant="secondary">
            {t('staff.cartographer.plans.edit')}
          </ButtonLink>
          <Button
            variant="secondary"
            loading={duplicatePlan.isPending}
            onClick={() => void handleDuplicate()}
          >
            {t('staff.cartographer.plans.duplicate')}
          </Button>
          <Button variant="secondary" onClick={() => setConfirmDelete(true)}>
            {t('staff.cartographer.plans.delete')}
          </Button>
        </div>
      </div>

      {actionError && (
        <p role="alert" className="text-sm text-starText">
          {actionError}
        </p>
      )}

      <Card className="space-y-4">
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 lg:grid-cols-5">
          {summaryItems.map((item) => (
            <div key={item.label} className="min-w-0">
              <dt className="text-xs font-semibold uppercase tracking-wide text-navy/60">
                {item.label}
              </dt>
              <dd className="break-words font-semibold text-navy">{item.value}</dd>
            </div>
          ))}
        </dl>

        <div className="space-y-1.5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-navy/60">
            {t('staff.cartographer.plans.locationPool')}
          </h3>
          {plan.locations && plan.locations.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {plan.locations.map((loc) => (
                <Badge key={loc.id} className={locationColorMap.get(loc.id) ?? ''}>
                  {loc.name}
                </Badge>
              ))}
            </div>
          ) : (
            <p className="text-sm text-navy/70">
              {t('staff.cartographer.plans.noLocationsSelected')}
            </p>
          )}
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <OperationPanel plan={plan} generatedRouteCount={generatedRouteCount} />
        <RoutePlanLogoCard plan={plan} />
      </div>

      <ExportsCard planId={plan.id} />

      <div className="lg:sticky lg:top-0 lg:z-20 bg-page/95 py-1 backdrop-blur-sm">
        <SelectionFrequencyMatrix
          plan={plan}
          routes={routes}
          selectedRouteIds={selectedIds}
          locationColorMap={locationColorMap}
        />
      </div>

      <RoutesList
        planId={plan.id}
        routes={routes}
        locationColorMap={locationColorMap}
        selectedIds={selectedIds}
        canCreateCustom={(plan.leg_count ?? 1) > 0}
        onCreateCustom={() => setCreateModalOpen(true)}
      />

      {createModalOpen && (
        <CreateRouteModal
          plan={plan}
          locationColorMap={locationColorMap}
          onClose={() => setCreateModalOpen(false)}
        />
      )}

      {confirmDelete && (
        <DialogSheet
          labelledBy={dialogTitleId}
          onClose={() => setConfirmDelete(false)}
          closeOnBackdrop
        >
          <div className="space-y-4 p-5">
            <h3 id={dialogTitleId} className="font-display text-lg font-semibold text-navy">
              {t('staff.cartographer.plans.deleteConfirmTitle')}
            </h3>
            <p className="text-sm text-navy/80">
              {t('staff.cartographer.plans.deleteConfirmBody', { name: plan.name })}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
                {t('staff.cartographer.plans.deleteCancel')}
              </Button>
              <Button
                variant="primary"
                loading={deletePlan.isPending}
                onClick={() => void handleDelete()}
              >
                {t('staff.cartographer.plans.deleteConfirm')}
              </Button>
            </div>
          </div>
        </DialogSheet>
      )}
    </div>
  );
}
