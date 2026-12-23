import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { t } from '@/locales/en';

export interface LocationVisualsProps {
  locationName: string;
  geocoded: boolean;
  mapImageUrl: string | null | undefined;
  streetViewImageUrl: string | null | undefined;
  allowRefresh?: boolean;
  isRefreshing?: boolean;
  refreshError?: string | null;
  onRefresh?: () => void;
  heading?: string;
  headerAction?: ReactNode;
}

type FrameStatus = 'loading' | 'loaded' | 'unavailable' | 'error';

const FRAME_CLASSES =
  'relative aspect-[16/10] w-full overflow-hidden rounded-md border border-flag/60 bg-page';
const PANEL_CLASSES =
  'absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center text-sm';

function withRetry(url: string, retryCount: number): string {
  if (retryCount === 0) return url;
  return `${url}${url.includes('?') ? '&' : '?'}retry=${retryCount}`;
}

interface VisualFrameProps {
  src: string;
  alt: string;
  loadingLabel: string;
  errorLabel: string;
  unavailableLabel?: string;
  /** Street View answers a missing panorama with a JSON 404, which is not a failure. */
  detectUnavailable: boolean;
  onRetry: () => void;
}

/**
 * One image. It is keyed by its final `src` by the caller, so a new URL (a refresh or another
 * stop) or a retry mounts a fresh frame that starts in `loading`; nothing resets state in an effect.
 */
function VisualFrame({
  src,
  alt,
  loadingLabel,
  errorLabel,
  unavailableLabel,
  detectUnavailable,
  onRetry,
}: VisualFrameProps) {
  const [status, setStatus] = useState<FrameStatus>('loading');
  const cancelledRef = useRef(false);

  useEffect(() => {
    cancelledRef.current = false;
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  async function handleError() {
    if (!detectUnavailable) {
      setStatus('error');
      return;
    }
    let unavailable = false;
    try {
      const response = await fetch(src, {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      if (response.status === 404) {
        const body: unknown = await response.json().catch(() => null);
        const code =
          body && typeof body === 'object' ? (body as { code?: unknown }).code : undefined;
        unavailable = code === undefined || code === 'street_view_unavailable';
      }
    } catch {
      unavailable = false;
    }
    if (cancelledRef.current) return;
    setStatus(unavailable ? 'unavailable' : 'error');
  }

  if (status === 'unavailable') {
    return (
      <div className={`${PANEL_CLASSES} text-navy/80`}>
        <p>{unavailableLabel}</p>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div
        role="alert"
        className={`${PANEL_CLASSES} bg-red-50 text-starText dark:bg-red-950/40`}
      >
        <p>{errorLabel}</p>
        <Button variant="secondary" onClick={onRetry}>
          {t('staff.cartographer.locations.visuals.retry')}
        </Button>
      </div>
    );
  }

  return (
    <>
      <img
        src={src}
        alt={alt}
        loading="lazy"
        className="h-full w-full object-cover"
        onLoad={() => setStatus('loaded')}
        onError={() => void handleError()}
      />
      {status === 'loading' && (
        <div
          role="status"
          className="pointer-events-none absolute inset-0 flex items-center justify-center bg-page/70 text-sm text-navy/70"
        >
          {loadingLabel}
        </div>
      )}
    </>
  );
}

interface VisualSlotProps {
  label: string;
  url: string | null | undefined;
  alt: string;
  loadingLabel: string;
  errorLabel: string;
  unavailableLabel: string;
  detectUnavailable: boolean;
}

function VisualSlot({
  label,
  url,
  alt,
  loadingLabel,
  errorLabel,
  unavailableLabel,
  detectUnavailable,
}: VisualSlotProps) {
  // The count belongs to one URL: a new URL (refresh, another stop) starts again at zero.
  const [retry, setRetry] = useState<{ url: string; count: number } | null>(null);
  const retryCount = url && retry && retry.url === url ? retry.count : 0;

  return (
    <div className="min-w-0 space-y-2">
      <h3 className="font-display text-sm font-semibold text-navy">{label}</h3>
      <div className={FRAME_CLASSES}>
        {url ? (
          <VisualFrame
            key={withRetry(url, retryCount)}
            src={withRetry(url, retryCount)}
            alt={alt}
            loadingLabel={loadingLabel}
            errorLabel={errorLabel}
            unavailableLabel={unavailableLabel}
            detectUnavailable={detectUnavailable}
            onRetry={() => setRetry({ url, count: retryCount + 1 })}
          />
        ) : (
          <div className={`${PANEL_CLASSES} text-navy/80`}>
            <p>{unavailableLabel}</p>
          </div>
        )}
      </div>
    </div>
  );
}

export function LocationVisuals({
  locationName,
  geocoded,
  mapImageUrl,
  streetViewImageUrl,
  allowRefresh = false,
  isRefreshing = false,
  refreshError,
  onRefresh,
  heading = t('staff.cartographer.locations.visuals.heading'),
  headerAction,
}: LocationVisualsProps) {
  const hasImages = geocoded && Boolean(mapImageUrl || streetViewImageUrl);

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg font-semibold text-navy">{heading}</h2>
        <div className="flex flex-wrap items-center gap-2">
          {headerAction}
          {allowRefresh && onRefresh && geocoded && (
            <Button variant="secondary" loading={isRefreshing} onClick={onRefresh}>
              {t('staff.cartographer.locations.visuals.refresh')}
            </Button>
          )}
        </div>
      </div>

      {refreshError && (
        <div
          role="alert"
          className="rounded-md border border-star bg-red-50 p-3 text-sm text-starText dark:bg-red-950/40"
        >
          {refreshError}
        </div>
      )}

      {hasImages ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <VisualSlot
            label={t('staff.cartographer.locations.visuals.areaMap')}
            url={mapImageUrl}
            alt={t('staff.cartographer.locations.visuals.mapAlt', { name: locationName })}
            loadingLabel={t('staff.cartographer.locations.visuals.loadingMap')}
            errorLabel={t('staff.cartographer.locations.visuals.mapError')}
            unavailableLabel={t('staff.cartographer.locations.visuals.mapError')}
            detectUnavailable={false}
          />
          <VisualSlot
            label={t('staff.cartographer.locations.visuals.streetView')}
            url={streetViewImageUrl}
            alt={t('staff.cartographer.locations.visuals.streetViewAlt', { name: locationName })}
            loadingLabel={t('staff.cartographer.locations.visuals.loadingStreetView')}
            errorLabel={t('staff.cartographer.locations.visuals.streetViewError')}
            unavailableLabel={t('staff.cartographer.locations.visuals.streetViewUnavailable')}
            detectUnavailable
          />
        </div>
      ) : (
        <div className="rounded-md border border-flag/60 bg-page p-6 text-center">
          <p className="font-semibold text-navy">
            {t('staff.cartographer.locations.visuals.notGeocodedTitle')}
          </p>
          <p className="mt-1 text-sm text-navy/80">
            {t('staff.cartographer.locations.visuals.notGeocodedBody')}
          </p>
        </div>
      )}
    </Card>
  );
}
