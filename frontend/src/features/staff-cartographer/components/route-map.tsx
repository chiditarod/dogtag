import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { t } from '@/locales/en';

interface RouteMapProps {
  mapImageUrl: string;
  routeName: string;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 21;
const DEFAULT_STEP_ZOOM = 14;

export function RouteMap({ mapImageUrl, routeName }: RouteMapProps) {
  const [zoom, setZoom] = useState<number | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const src = zoom === null ? mapImageUrl : `${mapImageUrl}?zoom=${zoom}`;
  const failed = failedSrc === src;

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-base font-semibold text-navy">
          {t('staff.cartographer.routes.mapHeading')}
        </h3>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            className="min-h-8 px-2.5 py-1 text-xs"
            disabled={zoom !== null && zoom <= MIN_ZOOM}
            aria-label={t('staff.cartographer.routes.mapZoomOut')}
            onClick={() => setZoom((z) => Math.max(MIN_ZOOM, (z ?? DEFAULT_STEP_ZOOM) - 1))}
          >
            −
          </Button>
          <span className="text-xs font-semibold text-navy/80">
            {zoom === null
              ? t('staff.cartographer.routes.mapZoomAuto')
              : t('staff.cartographer.routes.mapZoomLevel', { zoom })}
          </span>
          <Button
            variant="secondary"
            className="min-h-8 px-2.5 py-1 text-xs"
            disabled={zoom !== null && zoom >= MAX_ZOOM}
            aria-label={t('staff.cartographer.routes.mapZoomIn')}
            onClick={() => setZoom((z) => Math.min(MAX_ZOOM, (z ?? DEFAULT_STEP_ZOOM) + 1))}
          >
            +
          </Button>
          {zoom !== null && (
            <Button
              variant="secondary"
              className="min-h-8 px-2.5 py-1 text-xs"
              onClick={() => setZoom(null)}
            >
              {t('staff.cartographer.routes.mapZoomReset')}
            </Button>
          )}
        </div>
      </div>

      {failed ? (
        <div
          role="alert"
          className="flex h-48 items-center justify-center rounded-md border border-flag/60 bg-page p-4 text-center text-sm text-navy/70"
        >
          {t('staff.cartographer.routes.mapUnavailable')}
        </div>
      ) : (
        <div className="overflow-hidden rounded-md border border-flag/60 bg-page">
          <img
            src={src}
            alt={t('staff.cartographer.routes.mapAlt', { name: routeName })}
            className="h-auto w-full"
            onError={() => setFailedSrc(src)}
          />
        </div>
      )}
    </Card>
  );
}
