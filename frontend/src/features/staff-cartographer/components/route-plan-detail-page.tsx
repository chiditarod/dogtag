import { useId, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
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

type PlanTab = 'routes' | 'setup' | 'exports';

const TABS: PlanTab[] = ['routes', 'setup', 'exports'];

const TAB_LABELS: Record<PlanTab, Parameters<typeof t>[0]> = {
  routes: 'staff.cartographer.plans.tabs.routes',
  setup: 'staff.cartographer.plans.tabs.setup',
  exports: 'staff.cartographer.plans.tabs.exports',
};

function isPlanTab(value: string | null): value is PlanTab {
  return value !== null && (TABS as string[]).includes(value);
}

function locationLink(loc: { id: number; name: string } | undefined): ReactNode {
  if (!loc) return '—';
  return (
    <Link to={`/staff/cartographer/locations/${loc.id}`} className="text-link hover:underline">
      {loc.name}
    </Link>
  );
}

export function RoutePlanDetailPage() {
  const { planId } = useParams();
  const id = Number(planId);
  const navigate = useNavigate();
  const dialogTitleId = useId();
  const tabsId = useId();
  const [searchParams, setSearchParams] = useSearchParams();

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

  // Without ?tab, a plan opens on Setup & Pool when it has no routes and on Routes & Balance
  // otherwise. That choice is made once per plan, so generating or deleting every route does not
  // move the page to another tab under the user.
  const [defaultTab, setDefaultTab] = useState<{ planId: number; tab: PlanTab } | null>(null);
  const loadedDefault: PlanTab = routes.length === 0 ? 'setup' : 'routes';
  if (planQuery.isSuccess && routesQuery.isSuccess && defaultTab?.planId !== id) {
    setDefaultTab({ planId: id, tab: loadedDefault });
  }
  const requestedTab = searchParams.get('tab');
  const tab: PlanTab = isPlanTab(requestedTab)
    ? requestedTab
    : defaultTab?.planId === id
      ? defaultTab.tab
      : loadedDefault;

  const selectTab = (next: PlanTab) => {
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        params.set('tab', next);
        return params;
      },
      { replace: true },
    );
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length];
    selectTab(next);
    document.getElementById(`${tabsId}-${next}`)?.focus();
  };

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

  const summaryItems: { label: string; value: ReactNode }[] = [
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
    { label: t('staff.cartographer.plans.summary.start'), value: locationLink(plan.start) },
    { label: t('staff.cartographer.plans.summary.finish'), value: locationLink(plan.finish) },
    { label: t('staff.cartographer.plans.summary.legs'), value: plan.leg_count ?? 0 },
    { label: t('staff.cartographer.plans.summary.routes'), value: plan.complete_route_count },
  ];

  const assignedTeams = plan.assigned_team_count ?? 0;
  const ungeocodedCount = (plan.locations ?? []).filter((loc) => !loc.geocoded).length;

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
          <ButtonLink to={`/staff/cartographer/plans/${plan.id}/teams`} variant="primary">
            {t('staff.cartographer.plans.teamAssignmentsLink')}
          </ButtonLink>
          {!plan.active && (
            <Button
              variant="secondary"
              loading={activatePlan.isPending}
              onClick={() => void handleActivate()}
            >
              {t('staff.cartographer.plans.activate')}
            </Button>
          )}
          <ButtonLink to={`/staff/cartographer/plans/${plan.id}/edit`} variant="secondary">
            {t('staff.cartographer.plans.edit')}
          </ButtonLink>
        </div>
      </div>

      {actionError && (
        <p role="alert" className="text-sm text-starText">
          {actionError}
        </p>
      )}

      <div>
        <div
          role="tablist"
          aria-label={t('staff.cartographer.plans.tabs.label')}
          className="flex overflow-x-auto border-b-2 border-flag"
        >
          {TABS.map((key) => {
            const selected = key === tab;
            return (
              <button
                key={key}
                id={`${tabsId}-${key}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`${tabsId}-panel`}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectTab(key)}
                onKeyDown={onTabKeyDown}
                className={`-mb-0.5 min-h-11 shrink-0 whitespace-nowrap px-3 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-link sm:px-4 ${
                  selected
                    ? 'border-b-4 border-star text-navy'
                    : 'border-b-4 border-transparent text-navy/70 hover:text-navy'
                }`}
              >
                {t(TAB_LABELS[key])}
              </button>
            );
          })}
        </div>

        <div
          role="tabpanel"
          id={`${tabsId}-panel`}
          aria-labelledby={`${tabsId}-${tab}`}
          className="space-y-4 pt-4"
        >
          {tab === 'routes' && (
            <>
              <OperationPanel plan={plan} generatedRouteCount={generatedRouteCount} />
              <div className="bg-page/95 py-1 backdrop-blur-sm lg:sticky lg:top-0 lg:z-20">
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
                onCreateCustom={() => setCreateModalOpen(true)}
              />
            </>
          )}

          {tab === 'setup' && (
            <>
              <Card className="space-y-4">
                <h3 className="font-display text-base font-semibold text-navy">
                  {t('staff.cartographer.plans.rulesHeading')}
                </h3>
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
                    <ul className="flex flex-wrap gap-1.5">
                      {plan.locations.map((loc) => (
                        <li key={loc.id}>
                          <Link
                            to={`/staff/cartographer/locations/${loc.id}`}
                            aria-label={
                              loc.geocoded
                                ? loc.name
                                : t('staff.cartographer.plans.poolNotGeocodedLabel', {
                                    name: loc.name,
                                  })
                            }
                            className="inline-flex rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-link hover:opacity-80"
                          >
                            <Badge className={locationColorMap.get(loc.id) ?? ''}>
                              {loc.name}
                              {!loc.geocoded && (
                                <span
                                  aria-hidden="true"
                                  title={t('staff.cartographer.plans.poolNotGeocoded')}
                                  className="ml-1 font-bold text-starText"
                                >
                                  ⚠
                                </span>
                              )}
                            </Badge>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-navy/70">
                      {t('staff.cartographer.plans.noLocationsSelected')}
                    </p>
                  )}
                  {ungeocodedCount > 0 && (
                    <p className="text-xs text-navy/70">
                      {t('staff.cartographer.plans.poolUngeocodedNote', {
                        count: ungeocodedCount,
                      })}
                    </p>
                  )}
                </div>
              </Card>

              <RoutePlanLogoCard plan={plan} />

              <Card className="space-y-3">
                <h3 className="font-display text-base font-semibold text-navy">
                  {t('staff.cartographer.plans.actionsHeading')}
                </h3>
                <div className="flex flex-wrap gap-2">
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
              </Card>
            </>
          )}

          {tab === 'exports' && (
            <>
              <Card className="space-y-3">
                <h3 className="font-display text-base font-semibold text-navy">
                  {t('staff.cartographer.plans.readiness.heading')}
                </h3>
                <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
                  <div className="min-w-0">
                    <dt className="text-xs font-semibold uppercase tracking-wide text-navy/60">
                      {t('staff.cartographer.plans.readiness.selectedRoutes')}
                    </dt>
                    <dd className="font-semibold text-navy">
                      {selectedIds.size > 0 ? (
                        selectedIds.size
                      ) : (
                        <button
                          type="button"
                          onClick={() => selectTab('routes')}
                          className="text-link hover:underline"
                        >
                          {t('staff.cartographer.plans.readiness.noneSelected')}
                        </button>
                      )}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs font-semibold uppercase tracking-wide text-navy/60">
                      {t('staff.cartographer.plans.readiness.assignedTeams')}
                    </dt>
                    <dd className="font-semibold text-navy">
                      {assignedTeams}{' '}
                      <Link
                        to={`/staff/cartographer/plans/${plan.id}/teams`}
                        className="text-sm font-semibold text-link hover:underline"
                      >
                        {t('staff.cartographer.plans.readiness.assignLink')}
                      </Link>
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs font-semibold uppercase tracking-wide text-navy/60">
                      {t('staff.cartographer.plans.readiness.printImage')}
                    </dt>
                    <dd className="font-semibold text-navy">
                      {plan.has_logo ? (
                        t('staff.cartographer.plans.readiness.imageReady')
                      ) : (
                        <button
                          type="button"
                          onClick={() => selectTab('setup')}
                          className="text-link hover:underline"
                        >
                          {t('staff.cartographer.plans.readiness.imageMissing')}
                        </button>
                      )}
                    </dd>
                  </div>
                </dl>
              </Card>
              <ExportsCard planId={plan.id} />
            </>
          )}
        </div>
      </div>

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
