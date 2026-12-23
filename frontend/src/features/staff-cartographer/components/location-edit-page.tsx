import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { QueryError, QueryLoading } from '@/components/ui/query-state';
import { ApiError, type FieldErrors } from '@/lib/api-client';
import { t } from '@/locales/en';
import { useLocation, useUpdateLocation } from '../api/cartographer-api';
import type { CartographerLocationInput } from '../types';
import { LocationForm } from './location-form';

export function LocationEditPage() {
  const { locationId } = useParams();
  const id = Number(locationId);
  const navigate = useNavigate();
  const locationQuery = useLocation(id);
  const updateLocation = useUpdateLocation(id);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  if (locationQuery.isLoading) return <QueryLoading />;
  if (locationQuery.isError || !locationQuery.data) {
    return <QueryError onRetry={() => void locationQuery.refetch()} />;
  }

  const handleSubmit = async (data: CartographerLocationInput, allowLeave: () => void) => {
    setError(null);
    setFieldErrors({});
    try {
      await updateLocation.mutateAsync(data);
      allowLeave();
      navigate(`/staff/cartographer/locations/${id}`);
    } catch (err) {
      if (err instanceof ApiError) {
        setFieldErrors(err.errors);
        setError(Object.keys(err.errors).length === 0 ? err.message : null);
      } else {
        setError(t('staff.cartographer.form.error'));
      }
    }
  };

  return (
    <div className="space-y-4">
      <Link
        to={`/staff/cartographer/locations/${id}`}
        className="inline-block text-sm font-semibold text-link hover:underline"
      >
        {t('staff.cartographer.locations.back')}
      </Link>
      <h2 className="font-display text-xl font-semibold text-navy">
        {t('staff.cartographer.locations.editHeading')}
      </h2>
      <Card className="min-w-0 pb-0">
        <LocationForm
          initialData={locationQuery.data}
          onSubmit={(data, allowLeave) => void handleSubmit(data, allowLeave)}
          isSubmitting={updateLocation.isPending}
          error={error}
          fieldErrors={fieldErrors}
          cancelTo={`/staff/cartographer/locations/${id}`}
        />
      </Card>
    </div>
  );
}
