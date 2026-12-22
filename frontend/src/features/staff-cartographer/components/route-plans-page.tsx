import { Link, useSearchParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button-link';
import { Card } from '@/components/ui/card';
import { QueryError, QueryLoading } from '@/components/ui/query-state';
import { t } from '@/locales/en';
import { useCartographerRaces, useRoutePlans } from '../api/cartographer-api';

export function RoutePlansPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawRaceId = searchParams.get('race_id');
  const parsedRaceId = rawRaceId ? Number(rawRaceId) : undefined;
  const raceFilter =
    parsedRaceId && Number.isFinite(parsedRaceId) && parsedRaceId > 0
      ? parsedRaceId
      : undefined;

  const plansQuery = useRoutePlans(raceFilter);
  const racesQuery = useCartographerRaces();

  if (plansQuery.isLoading || racesQuery.isLoading) return <QueryLoading />;
  if (plansQuery.isError || racesQuery.isError) {
    return (
      <QueryError
        onRetry={() => {
          void plansQuery.refetch();
          void racesQuery.refetch();
        }}
      />
    );
  }

  const plans = plansQuery.data?.route_plans ?? [];
  const races = racesQuery.data?.races ?? [];
  const newPath = raceFilter
    ? `/staff/cartographer/plans/new?race_id=${raceFilter}`
    : '/staff/cartographer/plans/new';

  const handleRaceFilterChange = (value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) {
      next.set('race_id', value);
    } else {
      next.delete('race_id');
    }
    setSearchParams(next, { replace: true });
  };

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

      <Card className="space-y-4">
        <div className="max-w-xs space-y-1">
          <label
            htmlFor="plans-race-filter"
            className="block text-xs font-semibold uppercase tracking-wide text-navy/70"
          >
            {t('staff.cartographer.plans.raceFilter')}
          </label>
          <select
            id="plans-race-filter"
            value={raceFilter ? String(raceFilter) : ''}
            onChange={(event) => handleRaceFilterChange(event.target.value)}
            className="block min-h-11 w-full rounded-md border border-flag bg-card px-3 py-2 text-sm text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-link"
          >
            <option value="">{t('staff.cartographer.plans.allRaces')}</option>
            {races.map((race) => (
              <option key={race.id} value={race.id}>
                {race.name}
              </option>
            ))}
          </select>
        </div>

        {plans.length === 0 ? (
          <p className="text-sm text-navy/70">
            {raceFilter
              ? t('staff.cartographer.plans.noMatches')
              : t('staff.cartographer.plans.empty')}
          </p>
        ) : (
          <>
            <ul className="divide-y divide-flag/40 sm:hidden">
              {plans.map((plan) => (
                <li key={plan.id} className="space-y-2 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {plan.has_logo && plan.logo_url && (
                        <img
                          src={plan.logo_url}
                          alt=""
                          className="h-6 w-6 shrink-0 rounded object-cover"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="break-words font-semibold text-navy">{plan.name}</p>
                        <p className="break-words text-xs text-navy/70">{plan.race_name}</p>
                      </div>
                    </div>
                    <Badge tone={plan.active ? 'success' : 'neutral'}>
                      {plan.active
                        ? t('staff.cartographer.plans.active')
                        : t('staff.cartographer.plans.inactive')}
                    </Badge>
                  </div>
                  <p className="text-xs text-navy/80">
                    {plan.num_stops} {t('staff.cartographer.plans.col.stops').toLowerCase()}
                    {' · '}
                    {plan.min_total_distance}–{plan.max_total_distance} {plan.distance_unit}
                    {' · '}
                    {plan.complete_route_count} / {plan.selected_route_count}
                  </p>
                  <Link
                    to={`/staff/cartographer/plans/${plan.id}`}
                    className="inline-block text-sm font-semibold text-link hover:underline"
                  >
                    {t('staff.cartographer.plans.view')}
                  </Link>
                </li>
              ))}
            </ul>

            <div className="hidden overflow-x-auto sm:block">
              <table className="min-w-full divide-y divide-flag/40 text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold uppercase tracking-wide text-navy/70">
                    <th className="py-2 pr-4">{t('staff.cartographer.plans.col.name')}</th>
                    <th className="py-2 pr-4">{t('staff.cartographer.plans.col.race')}</th>
                    <th className="py-2 pr-4">{t('staff.cartographer.plans.col.stops')}</th>
                    <th className="py-2 pr-4">{t('staff.cartographer.plans.col.distance')}</th>
                    <th className="py-2 pr-4">{t('staff.cartographer.plans.col.routes')}</th>
                    <th className="py-2">{t('staff.cartographer.plans.col.actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-flag/30">
                  {plans.map((plan) => (
                    <tr key={plan.id}>
                      <td className="py-3 pr-4">
                        <div className="flex items-center gap-2">
                          {plan.has_logo && plan.logo_url && (
                            <img
                              src={plan.logo_url}
                              alt=""
                              className="h-6 w-6 shrink-0 rounded object-cover"
                            />
                          )}
                          <span className="font-medium text-navy">{plan.name}</span>
                          {plan.active && (
                            <Badge tone="success">
                              {t('staff.cartographer.plans.active')}
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-navy/80">{plan.race_name}</td>
                      <td className="py-3 pr-4 text-navy/80">{plan.num_stops}</td>
                      <td className="py-3 pr-4 text-navy/80">
                        {plan.min_total_distance}–{plan.max_total_distance} {plan.distance_unit}
                      </td>
                      <td className="py-3 pr-4 text-navy/80">
                        {plan.complete_route_count} ({plan.selected_route_count})
                      </td>
                      <td className="py-3">
                        <Link
                          to={`/staff/cartographer/plans/${plan.id}`}
                          className="font-semibold text-link hover:underline"
                        >
                          {t('staff.cartographer.plans.view')}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
