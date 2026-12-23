import { useId, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { InfoTip } from '@/components/ui/info-tip';
import { t } from '@/locales/en';
import type { CartographerRoutePlan, CartographerRouteSummary } from '../types';
import {
  buildColBounds,
  buildPositionUsage,
  heatCellClass,
} from '../utils/checkpoint-frequency';

interface SelectionFrequencyMatrixProps {
  plan: CartographerRoutePlan;
  routes: CartographerRouteSummary[];
  selectedRouteIds: Set<number>;
  locationColorMap: Map<number, string>;
}

type Scope = 'selected' | 'all';

export function SelectionFrequencyMatrix({
  plan,
  routes,
  selectedRouteIds,
  locationColorMap,
}: SelectionFrequencyMatrixProps) {
  const [scope, setScope] = useState<Scope>('selected');
  const [collapsed, setCollapsed] = useState(false);
  const scopeId = useId();
  const bodyId = useId();
  const activeScope: Scope = scope === 'selected' && selectedRouteIds.size === 0 ? 'all' : scope;
  const visibleRoutes =
    activeScope === 'selected'
      ? routes.filter((route) => selectedRouteIds.has(route.id))
      : routes;

  const positionUsage = buildPositionUsage(visibleRoutes);
  const numStops = plan.num_stops;
  const colBounds = buildColBounds(positionUsage, numStops);

  if (numStops <= 0 || routes.length === 0) return null;

  const planLocations = plan.locations ?? [];
  const rows = planLocations.filter((loc) => positionUsage.has(loc.id));

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <h3 className="font-display text-base font-semibold text-navy">
            {t('staff.cartographer.plans.matrix.heading')}
          </h3>
          <InfoTip label={t('staff.cartographer.plans.matrix.infoLabel')}>
            {t('staff.cartographer.plans.matrix.info')}
          </InfoTip>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!collapsed && (
            <>
              <label htmlFor={scopeId} className="sr-only">
                {t('staff.cartographer.plans.matrix.scopeLabel')}
              </label>
              <select
                id={scopeId}
                value={activeScope}
                onChange={(event) => setScope(event.target.value as Scope)}
                className="min-h-8 rounded-md border border-flag bg-card px-2 py-1 text-xs text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-link"
              >
                <option value="selected" disabled={selectedRouteIds.size === 0}>
                  {t('staff.cartographer.plans.matrix.selected', { count: selectedRouteIds.size })}
                </option>
                <option value="all">
                  {t('staff.cartographer.plans.matrix.all', { count: routes.length })}
                </option>
              </select>
            </>
          )}
          <Button
            variant="secondary"
            className="min-h-8 px-2.5 py-1 text-xs"
            aria-expanded={!collapsed}
            aria-controls={bodyId}
            onClick={() => setCollapsed((prev) => !prev)}
          >
            {collapsed
              ? t('staff.cartographer.plans.matrix.show')
              : t('staff.cartographer.plans.matrix.hide')}
          </Button>
        </div>
      </div>

      <div id={bodyId} hidden={collapsed}>
        {!collapsed &&
          (rows.length === 0 ? (
            <p className="text-sm text-navy/70">{t('staff.cartographer.plans.matrix.empty')}</p>
          ) : (
            <div className="max-h-[28vh] overflow-auto">
              <table className="min-w-full border-separate border-spacing-1 text-sm">
                <thead>
                  <tr className="text-xs font-semibold uppercase tracking-wide text-navy/70">
                    <th className="py-1 pr-3 text-left">
                      {t('staff.cartographer.plans.matrix.location')}
                    </th>
                    {Array.from({ length: numStops }, (_, index) => (
                      <th key={index + 1} className="whitespace-nowrap px-2 py-1 text-center">
                        {t('staff.cartographer.plans.matrix.cp', { num: index + 1 })}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((loc) => {
                    const counts = positionUsage.get(loc.id)!;
                    return (
                      <tr key={loc.id}>
                        <td className="whitespace-nowrap py-1 pr-3">
                          <Badge className={locationColorMap.get(loc.id) ?? ''}>{loc.name}</Badge>
                        </td>
                        {Array.from({ length: numStops }, (_, index) => {
                          const cp = index + 1;
                          const count = counts.get(cp) ?? 0;
                          const bounds = colBounds.get(cp) ?? { min: 0, max: 0 };
                          return (
                            <td
                              key={cp}
                              className={`rounded px-2.5 py-1 text-center font-mono text-xs font-semibold ${heatCellClass(count, bounds.min, bounds.max)}`}
                            >
                              {count}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}
      </div>
    </Card>
  );
}
