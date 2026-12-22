import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { DiscardDialog } from '@/components/ui/discard-dialog';
import { Field, Input } from '@/components/ui/field';
import { useLeaveGuard } from '@/components/ui/use-leave-guard';
import type { FieldErrors } from '@/lib/api-client';
import { t } from '@/locales/en';
import type { CartographerLocation, CartographerLocationInput, GeocodeResult } from '../types';
import { PlaceSearch } from './place-search';

interface LocationFormState {
  name: string;
  street_address: string;
  city: string;
  state: string;
  zip: string;
  country: string;
  lat: string;
  lng: string;
  max_capacity: string;
  ideal_capacity: string;
}

interface LocationFormProps {
  initialData?: CartographerLocation;
  onSubmit: (data: CartographerLocationInput, allowLeave: () => void) => void;
  isSubmitting: boolean;
  error?: string | null;
  fieldErrors?: FieldErrors;
}

function toFormState(location?: CartographerLocation): LocationFormState {
  return {
    name: location?.name ?? '',
    street_address: location?.street_address ?? '',
    city: location?.city ?? '',
    state: location?.state ?? '',
    zip: location?.zip ?? '',
    country: location?.country ?? '',
    lat: location?.lat != null ? String(location.lat) : '',
    lng: location?.lng != null ? String(location.lng) : '',
    max_capacity: location?.max_capacity != null ? String(location.max_capacity) : '0',
    ideal_capacity: location?.ideal_capacity != null ? String(location.ideal_capacity) : '0',
  };
}

export function LocationForm({
  initialData,
  onSubmit,
  isSubmitting,
  error,
  fieldErrors = {},
}: LocationFormProps) {
  const initialState = useMemo(() => toFormState(initialData), [initialData]);
  const [form, setForm] = useState<LocationFormState>(initialState);
  const isDirty = JSON.stringify(form) !== JSON.stringify(initialState);
  const { blocker, allowLeave } = useLeaveGuard(isDirty);

  const handleChange = (field: keyof LocationFormState) => (event: ChangeEvent<HTMLInputElement>) => {
    setForm((prev) => ({ ...prev, [field]: event.target.value }));
  };

  const handlePlaceSelect = (result: GeocodeResult) => {
    setForm((prev) => ({
      ...prev,
      name: prev.name || result.name || '',
      street_address: result.street_address ?? '',
      city: result.city ?? '',
      state: result.state ?? '',
      zip: result.zip ?? '',
      country: result.country ?? '',
      lat: result.lat != null ? String(result.lat) : '',
      lng: result.lng != null ? String(result.lng) : '',
    }));
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit(
      {
        name: form.name.trim(),
        street_address: form.street_address.trim() || null,
        city: form.city.trim() || null,
        state: form.state.trim() || null,
        zip: form.zip.trim() || null,
        country: form.country.trim() || null,
        lat: form.lat.trim() ? Number(form.lat) : null,
        lng: form.lng.trim() ? Number(form.lng) : null,
        max_capacity: form.max_capacity.trim() ? Number(form.max_capacity) : 0,
        ideal_capacity: form.ideal_capacity.trim() ? Number(form.ideal_capacity) : 0,
      },
      allowLeave,
    );
  };

  const baseErrors = fieldErrors.base ?? [];

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {(error || baseErrors.length > 0) && (
        <div role="alert" className="rounded-md border border-star bg-red-50 p-3 text-sm text-starText dark:bg-red-950/40">
          {error && <p>{error}</p>}
          {baseErrors.map((message) => (
            <p key={message}>{message}</p>
          ))}
        </div>
      )}

      <PlaceSearch onSelect={handlePlaceSelect} />

      <div className="border-t border-flag/50 pt-4">
        <Field label={t('staff.cartographer.form.name')} name="name" error={fieldErrors.name}>
          <Input value={form.name} onChange={handleChange('name')} required />
        </Field>
      </div>

      <Field
        label={t('staff.cartographer.form.streetAddress')}
        name="street_address"
        error={fieldErrors.street_address}
      >
        <Input value={form.street_address} onChange={handleChange('street_address')} />
      </Field>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={t('staff.cartographer.form.city')} name="city" error={fieldErrors.city}>
          <Input value={form.city} onChange={handleChange('city')} />
        </Field>
        <Field label={t('staff.cartographer.form.state')} name="state" error={fieldErrors.state}>
          <Input value={form.state} onChange={handleChange('state')} />
        </Field>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={t('staff.cartographer.form.zip')} name="zip" error={fieldErrors.zip}>
          <Input value={form.zip} onChange={handleChange('zip')} />
        </Field>
        <Field label={t('staff.cartographer.form.country')} name="country" error={fieldErrors.country}>
          <Input value={form.country} onChange={handleChange('country')} />
        </Field>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={t('staff.cartographer.form.lat')} name="lat" error={fieldErrors.lat}>
          <Input type="number" step="any" value={form.lat} onChange={handleChange('lat')} />
        </Field>
        <Field label={t('staff.cartographer.form.lng')} name="lng" error={fieldErrors.lng}>
          <Input type="number" step="any" value={form.lng} onChange={handleChange('lng')} />
        </Field>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          label={t('staff.cartographer.form.maxCapacity')}
          name="max_capacity"
          error={fieldErrors.max_capacity}
        >
          <Input type="number" value={form.max_capacity} onChange={handleChange('max_capacity')} />
        </Field>
        <Field
          label={t('staff.cartographer.form.idealCapacity')}
          name="ideal_capacity"
          error={fieldErrors.ideal_capacity}
        >
          <Input type="number" value={form.ideal_capacity} onChange={handleChange('ideal_capacity')} />
        </Field>
      </div>

      <div className="pt-2">
        <Button type="submit" loading={isSubmitting}>
          {initialData ? t('staff.cartographer.form.update') : t('staff.cartographer.form.create')}
        </Button>
      </div>
      {blocker.state === 'blocked' && (
        <DiscardDialog
          body={t('staff.cartographer.form.discardBody')}
          onKeep={() => blocker.reset?.()}
          onDiscard={() => blocker.proceed?.()}
        />
      )}
    </form>
  );
}
