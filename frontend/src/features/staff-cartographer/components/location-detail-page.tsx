import { useId, useState } from 'react';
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
  useDeleteLocation,
  useLocation,
  useRefreshLocationImages,
  useStartGeocode,
} from '../api/cartographer-api';
import { useJobRunner } from '../hooks/use-job-runner';
import type { CartographerLocation } from '../types';
import { JobProgress } from './job-progress';
import { LocationVisuals } from './location-visuals';

/** Where a location is used: the route plans whose pool holds it, and its measured walking legs. */
export function LocationUsageSummary({ location }: { location: CartographerLocation }) {
  const plans = location.used_in_route_plans ?? [];
  const legCount = location.leg_count ?? 0;
  const headingId = useId();
  return (
    <Card role="region" aria-labelledby={headingId} className="min-w-0 space-y-3">
      <h3 id={headingId} className="font-display text-lg font-semibold text-navy">
        {t('staff.cartographer.locations.usage.heading')}
      </h3>
      <div className="space-y-2">
        <p className="text-sm font-semibold text-navy/70">{t('staff.cartographer.locations.usage.plans')}</p>
        {plans.length === 0 ? (
          <p className="text-sm text-navy/70">{t('staff.cartographer.locations.usage.none')}</p>
        ) : (
          <ul aria-label={t('staff.cartographer.locations.usage.plansLabel')} className="flex flex-wrap gap-2">
            {plans.map((plan) => (
              <li key={plan.id} className="min-w-0 max-w-full">
                <Link
                  to={`/staff/cartographer/plans/${plan.id}`}
                  className="inline-flex min-h-9 max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-full border border-flag bg-page px-3 py-1 text-sm text-navy hover:bg-flag/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-link"
                >
                  <span className="min-w-0 font-semibold text-link [overflow-wrap:anywhere]">{plan.name}</span>
                  <span className="min-w-0 text-xs text-navy/70 [overflow-wrap:anywhere]">{plan.race_name}</span>
                  {plan.active && <Badge tone="success">{t('staff.cartographer.locations.usage.active')}</Badge>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <p className="text-sm font-semibold text-navy/70">{t('staff.cartographer.locations.usage.legs')}</p>
        <p className="mt-1 text-sm text-navy">
          {t(`staff.cartographer.locations.usage.legs_${legCount === 1 ? 'one' : 'other'}`, { n: legCount })}
        </p>
      </div>
    </Card>
  );
}

export function LocationDetailPage() {
  const { locationId } = useParams();
  const id = Number(locationId);
  const navigate = useNavigate();
  const locationQuery = useLocation(id);
  const deleteLocation = useDeleteLocation();
  const refreshImages = useRefreshLocationImages(id);
  const startGeocode = useStartGeocode();
  const geocode = useJobRunner({ routePlanId: null, jobTypes: ['geocode_locations'] });
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const dialogTitleId = useId();

  if (locationQuery.isLoading) return <QueryLoading />;
  if (locationQuery.isError || !locationQuery.data) {
    return <QueryError onRetry={() => void locationQuery.refetch()} />;
  }

  const location = locationQuery.data;

  const handleDelete = async () => {
    setDeleteError(null);
    try {
      await deleteLocation.mutateAsync(location.id);
      setConfirmOpen(false);
      navigate('/staff/cartographer/locations');
    } catch (error) {
      setConfirmOpen(false);
      if (error instanceof ApiError && error.code === 'in_use') {
        setDeleteError(t('staff.cartographer.locations.deleteInUse'));
      } else if (error instanceof ApiError) {
        setDeleteError(error.message);
      } else {
        setDeleteError(t('staff.cartographer.locations.deleteError'));
      }
    }
  };

  const handleRefresh = async () => {
    setRefreshError(null);
    try {
      await refreshImages.mutateAsync();
    } catch (error) {
      setRefreshError(
        error instanceof ApiError
          ? error.message
          : t('staff.cartographer.locations.visuals.refreshError'),
      );
    }
  };

  return (
    <div className="space-y-4">
      <Link
        to="/staff/cartographer/locations"
        className="inline-block text-sm font-semibold text-link hover:underline"
      >
        {t('staff.cartographer.locations.back')}
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="break-words font-display text-xl font-semibold text-navy">{location.name}</h2>
          <Badge tone={location.geocoded ? 'success' : 'warning'}>
            {location.geocoded
              ? t('staff.cartographer.locations.yes')
              : t('staff.cartographer.locations.no')}
          </Badge>
        </div>
        <div className="flex flex-wrap gap-2">
          {!location.geocoded && (
            <Button
              variant="primary"
              loading={startGeocode.isPending}
              disabled={geocode.jobRunning}
              onClick={() => void geocode.runJob(() => startGeocode.mutateAsync([location.id]))}
            >
              {t('staff.cartographer.locations.geocodeNow')}
            </Button>
          )}
          <ButtonLink to={`/staff/cartographer/locations/${location.id}/edit`} variant="secondary">
            {t('staff.cartographer.locations.edit')}
          </ButtonLink>
          <Button variant="secondary" onClick={() => setConfirmOpen(true)}>
            {t('staff.cartographer.locations.delete')}
          </Button>
        </div>
      </div>

      {deleteError && (
        <div role="alert" className="rounded-md border border-star bg-red-50 p-3 text-sm text-starText dark:bg-red-950/40">
          {deleteError}
        </div>
      )}

      {geocode.notice && <p className="text-sm text-navy/80">{geocode.notice}</p>}
      {geocode.error && (
        <p role="alert" className="text-sm text-starText">
          {geocode.error}
        </p>
      )}
      <JobProgress job={geocode.job} isStarting={startGeocode.isPending} />

      <LocationVisuals
        locationName={location.name}
        geocoded={location.geocoded}
        mapImageUrl={location.map_image_url}
        streetViewImageUrl={location.street_view_image_url}
        allowRefresh
        isRefreshing={refreshImages.isPending}
        refreshError={refreshError}
        onRefresh={() => void handleRefresh()}
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
        <Card className="min-w-0">
          <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="font-semibold text-navy/70">{t('staff.cartographer.locations.address')}</dt>
              <dd className="mt-1 break-words text-navy">{location.full_address || '—'}</dd>
            </div>
            <div>
              <dt className="font-semibold text-navy/70">{t('staff.cartographer.locations.coordinates')}</dt>
              <dd className="mt-1 text-navy">
                {location.geocoded
                  ? `${location.lat}, ${location.lng}`
                  : t('staff.cartographer.locations.noCoordinates')}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-navy/70">{t('staff.cartographer.locations.maxCapacity')}</dt>
              <dd className="mt-1 text-navy">{location.max_capacity}</dd>
            </div>
            <div>
              <dt className="font-semibold text-navy/70">{t('staff.cartographer.locations.idealCapacity')}</dt>
              <dd className="mt-1 text-navy">{location.ideal_capacity}</dd>
            </div>
          </dl>
        </Card>
        <LocationUsageSummary location={location} />
      </div>

      {confirmOpen && (
        <DialogSheet labelledBy={dialogTitleId} onClose={() => setConfirmOpen(false)} closeOnBackdrop>
          <div className="space-y-4 p-5">
            <h3 id={dialogTitleId} className="font-display text-lg font-semibold text-navy">
              {t('staff.cartographer.locations.deleteConfirmTitle')}
            </h3>
            <p className="text-sm text-navy/80">
              {t('staff.cartographer.locations.deleteConfirmBody', { name: location.name })}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirmOpen(false)}>
                {t('staff.cartographer.locations.deleteCancel')}
              </Button>
              <Button variant="primary" loading={deleteLocation.isPending} onClick={() => void handleDelete()}>
                {t('staff.cartographer.locations.deleteConfirm')}
              </Button>
            </div>
          </div>
        </DialogSheet>
      )}
    </div>
  );
}
