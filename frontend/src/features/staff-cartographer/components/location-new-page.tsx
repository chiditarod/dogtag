import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { ApiError, type FieldErrors } from '@/lib/api-client';
import { t } from '@/locales/en';
import { useCreateLocation } from '../api/cartographer-api';
import type { CartographerLocationInput } from '../types';
import { LocationForm } from './location-form';

export function LocationNewPage() {
  const navigate = useNavigate();
  const createLocation = useCreateLocation();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const handleSubmit = async (data: CartographerLocationInput, allowLeave: () => void) => {
    setError(null);
    setFieldErrors({});
    try {
      const created = await createLocation.mutateAsync(data);
      allowLeave();
      navigate(`/staff/cartographer/locations/${created.id}`);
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
        to="/staff/cartographer/locations"
        className="inline-block text-sm font-semibold text-link hover:underline"
      >
        {t('staff.cartographer.locations.back')}
      </Link>
      <h2 className="font-display text-xl font-semibold text-navy">
        {t('staff.cartographer.locations.newHeading')}
      </h2>
      <Card className="min-w-0 pb-0">
        <LocationForm
          onSubmit={(data, allowLeave) => void handleSubmit(data, allowLeave)}
          isSubmitting={createLocation.isPending}
          error={error}
          fieldErrors={fieldErrors}
          cancelTo="/staff/cartographer/locations"
        />
      </Card>
    </div>
  );
}
