import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { FilterChips } from '@/components/list/filter-chips';
import { ListCell, ListRow, ListTable } from '@/components/list/list-table';
import { useUrlFilters } from '@/components/list/use-url-filters';
import { Badge } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button-link';
import { Card } from '@/components/ui/card';
import { QueryError, QueryLoading } from '@/components/ui/query-state';
import { t } from '@/locales/en';
import { useCartographerRaces, useRoutePlans } from '../api/cartographer-api';
import { CartographerListFilters, FilterSelect } from './cartographer-list-filters';

export type PlanStatus = '' | 'active' | 'inactive';

export function parsePlanStatus(value: string | null): PlanStatus {
  return value === 'active' || value === 'inactive' ? value : '';
}

/** A positive whole race id from the URL, else undefined (a junk id is treated as absent). */
export function parseRaceId(value: string | null): number | undefined {
  if (!value) return undefined;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

const STATUS_LABELS: Record<Exclude<PlanStatus, ''>, Parameters<typeof t>[0]> = {
  active: 'staff.cartographer.plans.active',
  inactive: 'staff.cartographer.plans.inactive',
};

export function RoutePlansPage() {
  const { params, setParams, clearParams } = useUrlFilters();
  const raceFilter = parseRaceId(params.get('race_id'));
  const q = params.get('q') ?? '';
  const status = parsePlanStatus(params.get('status'));

  const plansQuery = useRoutePlans(raceFilter);
  const racesQuery = useCartographerRaces();

  const plans = useMemo(() => plansQuery.data?.route_plans ?? [], [plansQuery.data]);
  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return plans.filter((plan) => {
      if (status === 'active' && !plan.active) return false;
      if (status === 'inactive' && plan.active) return false;
      if (!query) return true;
      return plan.name.toLowerCase().includes(query) || plan.race_name.toLowerCase().includes(query);
    });
  }, [plans, q, status]);

  // Only the races gate the page: a race filter change refetches the plans under the filters,
  // so the search box and selects stay mounted (and keep focus).
  if (racesQuery.isLoading) return <QueryLoading />;
  if (racesQuery.isError) return <QueryError onRetry={() => void racesQuery.refetch()} />;

  const races = racesQuery.data?.races ?? [];
  const raceName = raceFilter
    ? (races.find((race) => race.id === raceFilter)?.name ?? t('staff.cartographer.plans.filter.raceNotFound'))
    : undefined;
  const newPath = raceFilter
    ? `/staff/cartographer/plans/new?race_id=${raceFilter}`
    : '/staff/cartographer/plans/new';
  const anyFilter = Boolean(raceFilter || q || status);

  const chips = [
    ...(q ? [{ key: 'q', label: t('staff.cartographer.list.searchChip', { q }) }] : []),
    ...(raceName ? [{ key: 'race_id', label: raceName }] : []),
    ...(status ? [{ key: 'status', label: t(STATUS_LABELS[status]) }] : []),
  ];
  const countMessage = t(`staff.cartographer.plans.count_${filtered.length === 1 ? 'one' : 'other'}`, {
    n: filtered.length,
  });
  const raceOptions = [
    { value: '', label: t('staff.cartographer.plans.allRaces') },
    ...(raceFilter && !races.some((race) => race.id === raceFilter)
      ? [{ value: String(raceFilter), label: t('staff.cartographer.plans.filter.raceNotFound') }]
      : []),
    ...races.map((race) => ({ value: String(race.id), label: race.name })),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-semibold text-navy">
          {t('staff.cartographer.plans.heading')}
        </h2>
        <ButtonLink to={newPath} variant="primary">
          {t('staff.cartographer.plans.new')}
        </ButtonLink>
      </div>

      <Card className="min-w-0 space-y-4">
        <CartographerListFilters
          q={q}
          onSearch={(next) => setParams({ q: next })}
          searchLabel={t('staff.cartographer.plans.searchLabel')}
          searchPlaceholder={t('staff.cartographer.plans.searchPlaceholder')}
          sheetTitle={t('staff.cartographer.plans.filtersTitle')}
          activeCount={(raceFilter ? 1 : 0) + (status ? 1 : 0)}
          countMessage={plansQuery.data ? countMessage : undefined}
          onClearAll={() => clearParams()}
        >
          {(idPrefix) => (
            <>
              <FilterSelect
                id={`${idPrefix}-plan-race`}
                label={t('staff.cartographer.plans.filter.race')}
                value={raceFilter ? String(raceFilter) : ''}
                onChange={(value) => setParams({ race_id: value })}
                options={raceOptions}
              />
              <FilterSelect
                id={`${idPrefix}-plan-status`}
                label={t('staff.cartographer.plans.filter.status')}
                value={status}
                onChange={(value) => setParams({ status: value })}
                options={[
                  { value: '', label: t('staff.cartographer.plans.filter.all') },
                  { value: 'active', label: t(STATUS_LABELS.active) },
                  { value: 'inactive', label: t(STATUS_LABELS.inactive) },
                ]}
              />
            </>
          )}
        </CartographerListFilters>

        <FilterChips
          chips={chips}
          onRemove={(key) => setParams({ [key]: undefined })}
          onClearAll={() => clearParams()}
          label={t('staff.cartographer.list.activeFilters')}
          removeLabel={(label) => t('staff.cartographer.list.removeFilter', { label })}
          clearAllLabel={t('staff.cartographer.list.clearAll')}
        />

        {plansQuery.isError ? (
          <QueryError onRetry={() => void plansQuery.refetch()} />
        ) : plansQuery.isLoading ? (
          <QueryLoading />
        ) : filtered.length === 0 ? (
          <p className="text-sm text-navy/70">
            {anyFilter ? t('staff.cartographer.plans.noMatches') : t('staff.cartographer.plans.empty')}
          </p>
        ) : (
          <ListTable
            label={t('staff.cartographer.plans.list')}
            columns={[
              { key: 'name', label: t('staff.cartographer.plans.col.name') },
              { key: 'race', label: t('staff.cartographer.plans.col.race') },
              { key: 'stops', label: t('staff.cartographer.plans.col.stops') },
              { key: 'distance', label: t('staff.cartographer.plans.col.distance') },
              { key: 'routes', label: t('staff.cartographer.plans.col.routes') },
              { key: 'actions', label: t('staff.cartographer.plans.col.actions') },
            ]}
          >
            {filtered.map((plan) => (
              <ListRow key={plan.id} data-plan-id={plan.id}>
                <ListCell>
                  <span className="flex min-w-0 flex-wrap items-center gap-2">
                    {plan.has_logo && plan.logo_url && (
                      <img src={plan.logo_url} alt="" className="h-6 w-6 shrink-0 rounded object-cover" />
                    )}
                    <span className="min-w-0 font-semibold text-navy [overflow-wrap:anywhere]">{plan.name}</span>
                    <Badge tone={plan.active ? 'success' : 'neutral'}>
                      {plan.active ? t('staff.cartographer.plans.active') : t('staff.cartographer.plans.inactive')}
                    </Badge>
                  </span>
                </ListCell>
                <ListCell className="text-sm text-navy/80 [overflow-wrap:anywhere]">{plan.race_name}</ListCell>
                <ListCell label={t('staff.cartographer.plans.col.stops')} className="text-sm text-navy/80">
                  {plan.num_stops}
                </ListCell>
                <ListCell label={t('staff.cartographer.plans.col.distance')} className="text-sm text-navy/80">
                  {plan.min_total_distance}–{plan.max_total_distance} {plan.distance_unit}
                </ListCell>
                <ListCell label={t('staff.cartographer.plans.col.routes')} className="text-sm text-navy/80">
                  {plan.complete_route_count} ({plan.selected_route_count})
                </ListCell>
                <ListCell>
                  <Link
                    to={`/staff/cartographer/plans/${plan.id}`}
                    className="inline-block py-1 text-sm font-semibold text-link hover:underline"
                    aria-label={`${t('staff.cartographer.plans.view')} ${plan.name}`}
                  >
                    {t('staff.cartographer.plans.view')}
                  </Link>
                </ListCell>
              </ListRow>
            ))}
          </ListTable>
        )}
      </Card>
    </div>
  );
}
