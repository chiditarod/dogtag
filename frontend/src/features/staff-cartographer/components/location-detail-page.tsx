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
import { useDeleteLocation, useLocation, useRefreshLocationImages } from '../api/cartographer-api';
import { LocationVisuals } from './location-visuals';

export function LocationDetailPage() {
  const { locationId } = useParams();
  const id = Number(locationId);
  const navigate = useNavigate();
  const locationQuery = useLocation(id);
  const deleteLocation = useDeleteLocation();
  const refreshImages = useRefreshLocationImages(id);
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

      <Card>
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
