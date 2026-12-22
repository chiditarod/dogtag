import { Badge } from '@/components/ui/badge';
import { t } from '@/locales/en';
import type { CartographerRouteSummary } from '../types';
import { abbreviateLocation, buildLocationColorMap } from '../utils/location-badges';

interface LegDistanceStripProps {
  route: Pick<CartographerRouteSummary, 'location_sequence' | 'leg_distances'>;
  locationColorMap?: Map<number, string>;
  showHeader?: boolean;
}

const MIN_FLEX = 1;
const FLEX_SCALE = 10;

export function LegDistanceStrip({
  route,
  locationColorMap,
  showHeader = true,
}: LegDistanceStripProps) {
  const { location_sequence: sequence, leg_distances: legDistances } = route;

  if (legDistances.length === 0 || sequence.length < 2) return null;

  const colorMap =
    locationColorMap ?? buildLocationColorMap(sequence.map((loc) => loc.id));
  const maxDistance = Math.max(...legDistances.map((leg) => leg.distance), 1);

  return (
    <div className={showHeader ? 'space-y-2' : undefined}>
      {showHeader && (
        <h3 className="text-sm font-semibold text-navy/80">
          {t('staff.cartographer.routes.pathHeading')}
        </h3>
      )}
      <div className="flex w-full items-center overflow-x-auto py-2">
        {sequence.map((loc, index) => {
          const leg = index < legDistances.length ? legDistances[index] : null;
          const flexValue = leg
            ? Math.max(MIN_FLEX, (leg.distance / maxDistance) * FLEX_SCALE)
            : 0;
          const colorClass = colorMap.get(loc.id) ?? '';

          return (
            <div
              key={`${loc.id}-${index}`}
              className="flex min-w-fit items-center"
              style={leg ? { flex: `${flexValue} 1 0%` } : undefined}
            >
              <Badge className={colorClass} title={loc.name}>
                {abbreviateLocation(loc.name)}
              </Badge>

              {leg && (
                <div className="mx-1.5 flex min-w-12 flex-1 flex-col items-center">
                  <div className="flex w-full items-center">
                    <div className="flex-1 border-t-2 border-flag" />
                    <svg
                      width="8"
                      height="10"
                      viewBox="0 0 8 10"
                      aria-hidden="true"
                      className="shrink-0 text-flag"
                    >
                      <path d="M0 0 L8 5 L0 10 Z" fill="currentColor" />
                    </svg>
                  </div>
                  <span className="mt-0.5 whitespace-nowrap text-xs text-navy/70">
                    {leg.distance_display}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
