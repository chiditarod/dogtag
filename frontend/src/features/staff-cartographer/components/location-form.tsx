import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { ButtonLink } from '@/components/ui/button-link';
import { DiscardDialog } from '@/components/ui/discard-dialog';
import { Field, Input } from '@/components/ui/field';
import { InfoTip } from '@/components/ui/info-tip';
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

type FormKey = keyof LocationFormState;

interface LocationFormProps {
  initialData?: CartographerLocation;
  onSubmit: (data: CartographerLocationInput, allowLeave: () => void) => void;
  isSubmitting: boolean;
  error?: string | null;
  fieldErrors?: FieldErrors;
  /** Where Cancel goes. Defaults to the locations list (new) or the location (edit). */
  cancelTo?: string;
}

const NO_ERRORS: FieldErrors = {};

/** Server errors that have a field on this form; anything else is listed in the Save bar. */
const FORM_KEYS: FormKey[] = [
  'name',
  'street_address',
  'city',
  'state',
  'zip',
  'country',
  'lat',
  'lng',
  'max_capacity',
  'ideal_capacity',
];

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

function inRange(value: string, limit: number) {
  if (!value.trim()) return true;
  const n = Number(value);
  return Number.isFinite(n) && n >= -limit && n <= limit;
}

function wholeOrBlank(value: string) {
  if (!value.trim()) return true;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0;
}

/** The same rules the server applies (name present, capacities whole and 0 or more, coordinates in range). */
export function checkLocationForm(form: LocationFormState): Partial<Record<FormKey, string>> {
  const problems: Partial<Record<FormKey, string>> = {};
  if (!form.name.trim()) problems.name = t('staff.cartographer.form.errName');
  if (!inRange(form.lat, 90)) problems.lat = t('staff.cartographer.form.errLat');
  if (!inRange(form.lng, 180)) problems.lng = t('staff.cartographer.form.errLng');
  if (!wholeOrBlank(form.max_capacity)) problems.max_capacity = t('staff.cartographer.form.errCapacity');
  if (!wholeOrBlank(form.ideal_capacity)) problems.ideal_capacity = t('staff.cartographer.form.errCapacity');
  return problems;
}

export function LocationForm({
  initialData,
  onSubmit,
  isSubmitting,
  error,
  fieldErrors = NO_ERRORS,
  cancelTo,
}: LocationFormProps) {
  const isEdit = Boolean(initialData);
  const initialState = useMemo(() => toFormState(initialData), [initialData]);
  const [form, setForm] = useState<LocationFormState>(initialState);
  const [attempted, setAttempted] = useState(false);
  const [focusRequest, setFocusRequest] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const isDirty = JSON.stringify(form) !== JSON.stringify(initialState);
  const { blocker, allowLeave } = useLeaveGuard(isDirty);

  // A server answer replaces the shown server errors; editing a field then answers its complaint.
  const [serverErrors, setServerErrors] = useState<FieldErrors>(fieldErrors);
  const [seenFieldErrors, setSeenFieldErrors] = useState<FieldErrors>(fieldErrors);
  if (fieldErrors !== seenFieldErrors) {
    setSeenFieldErrors(fieldErrors);
    setServerErrors(fieldErrors);
    if (Object.keys(fieldErrors).length > 0) setFocusRequest((n) => n + 1);
  }

  const problems = checkLocationForm(form);
  const blocked = Object.keys(problems).length > 0;

  // After a failed save, scroll to and focus the first field showing a problem (in page order).
  useEffect(() => {
    if (focusRequest === 0) return;
    const field = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (!field) return;
    field.scrollIntoView?.({ block: 'center' });
    field.focus({ preventScroll: true });
  }, [focusRequest]);

  const clearServerError = (keys: FormKey[]) => {
    setServerErrors((current) => {
      if (!keys.some((key) => key in current)) return current;
      const next = { ...current };
      for (const key of keys) delete next[key];
      return next;
    });
  };

  const handleChange = (field: FormKey) => (event: ChangeEvent<HTMLInputElement>) => {
    setForm((prev) => ({ ...prev, [field]: event.target.value }));
    clearServerError([field]);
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
    clearServerError(['street_address', 'city', 'state', 'zip', 'country', 'lat', 'lng']);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setAttempted(true);
    if (blocked) {
      setFocusRequest((n) => n + 1);
      return;
    }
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

  const errorsFor = (key: FormKey) => {
    const messages = [...(attempted && problems[key] ? [problems[key]] : []), ...(serverErrors[key] ?? [])];
    return messages.length > 0 ? messages : undefined;
  };
  const unlisted = Object.entries(serverErrors).filter(([key]) => !FORM_KEYS.includes(key as FormKey));
  const highlighted = FORM_KEYS.some((key) => errorsFor(key));
  const showAlert = Boolean(error) || unlisted.length > 0 || highlighted;
  const cancelPath =
    cancelTo ?? (initialData ? `/staff/cartographer/locations/${initialData.id}` : '/staff/cartographer/locations');

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="space-y-4">
      <PlaceSearch onSelect={handlePlaceSelect} />

      <div className="border-t border-flag/50 pt-4">
        <Field label={t('staff.cartographer.form.name')} name="name" error={errorsFor('name')}>
          <Input value={form.name} onChange={handleChange('name')} required />
        </Field>
      </div>

      <Field
        label={t('staff.cartographer.form.streetAddress')}
        name="street_address"
        error={errorsFor('street_address')}
      >
        <Input value={form.street_address} onChange={handleChange('street_address')} />
      </Field>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
        <Field label={t('staff.cartographer.form.city')} name="city" error={errorsFor('city')}>
          <Input value={form.city} onChange={handleChange('city')} />
        </Field>
        <Field label={t('staff.cartographer.form.state')} name="state" error={errorsFor('state')}>
          <Input value={form.state} onChange={handleChange('state')} />
        </Field>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
        <Field label={t('staff.cartographer.form.zip')} name="zip" error={errorsFor('zip')}>
          <Input value={form.zip} onChange={handleChange('zip')} />
        </Field>
        <Field label={t('staff.cartographer.form.country')} name="country" error={errorsFor('country')}>
          <Input value={form.country} onChange={handleChange('country')} />
        </Field>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
        <Field label={t('staff.cartographer.form.lat')} name="lat" error={errorsFor('lat')}>
          <Input type="number" step="any" value={form.lat} onChange={handleChange('lat')} />
        </Field>
        <Field label={t('staff.cartographer.form.lng')} name="lng" error={errorsFor('lng')}>
          <Input type="number" step="any" value={form.lng} onChange={handleChange('lng')} />
        </Field>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
        <Field
          label={t('staff.cartographer.form.maxCapacity')}
          name="max_capacity"
          error={errorsFor('max_capacity')}
          hint={
            <InfoTip label={t('staff.cartographer.form.maxCapacityTipLabel')} openOnHover>
              {t('staff.cartographer.form.maxCapacityTip')}
            </InfoTip>
          }
        >
          <Input type="number" min={0} step={1} value={form.max_capacity} onChange={handleChange('max_capacity')} />
        </Field>
        <Field
          label={t('staff.cartographer.form.idealCapacity')}
          name="ideal_capacity"
          error={errorsFor('ideal_capacity')}
          hint={
            <InfoTip label={t('staff.cartographer.form.idealCapacityTipLabel')} openOnHover>
              {t('staff.cartographer.form.idealCapacityTip')}
            </InfoTip>
          }
        >
          <Input
            type="number"
            min={0}
            step={1}
            value={form.ideal_capacity}
            onChange={handleChange('ideal_capacity')}
          />
        </Field>
      </div>

      <div className="sticky bottom-0 z-20 -mx-4 space-y-2 rounded-b-lg border-t border-flag bg-card px-4 py-3">
        {showAlert && (
          <div role="alert" className="space-y-1 text-sm font-semibold text-starText">
            {error && <p>{error}</p>}
            {highlighted && !error && <p>{t('staff.cartographer.form.fixErrors')}</p>}
            {unlisted.map(([key, messages]) =>
              messages.map((message) => <p key={`${key}-${message}`}>{message}</p>),
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <span role="status" className="text-sm font-semibold text-navy/70">
            {isDirty ? t('staff.cartographer.form.unsaved') : ''}
          </span>
          <span className="flex flex-wrap gap-2">
            <ButtonLink to={cancelPath} variant="secondary">
              {t('staff.cartographer.form.cancel')}
            </ButtonLink>
            <Button type="submit" loading={isSubmitting} disabled={isEdit && !isDirty}>
              {isEdit ? t('staff.cartographer.form.update') : t('staff.cartographer.form.create')}
            </Button>
          </span>
        </div>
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
