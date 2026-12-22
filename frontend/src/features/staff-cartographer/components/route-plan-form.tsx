import { useMemo, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DiscardDialog } from '@/components/ui/discard-dialog';
import { Field, Input } from '@/components/ui/field';
import { useLeaveGuard } from '@/components/ui/use-leave-guard';
import type { FieldErrors } from '@/lib/api-client';
import { t } from '@/locales/en';
import type {
  CartographerLocation,
  CartographerRace,
  CartographerRoutePlan,
  CartographerRoutePlanInput,
  DistanceUnit,
} from '../types';

interface RoutePlanFormProps {
  races: CartographerRace[];
  locations: CartographerLocation[];
  initialPlan?: CartographerRoutePlan;
  defaultRaceId?: number;
  isSubmitting: boolean;
  serverError?: string | null;
  fieldErrors?: FieldErrors;
  onSubmit: (input: CartographerRoutePlanInput, allowLeave: () => void) => void;
}

interface FormState {
  race_id: string;
  name: string;
  num_stops: string;
  distance_unit: DistanceUnit;
  min_total_distance: string;
  max_total_distance: string;
  min_leg_distance: string;
  max_leg_distance: string;
  start_id: string;
  finish_id: string;
  extra_timecards: string;
  blank_checkin_cards: string;
  checkin_card_content: string;
  location_ids: number[];
}

const selectClass =
  'block min-h-11 w-full rounded-md border border-flag bg-card px-3 py-2 font-sans text-base text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-link aria-[invalid=true]:border-star disabled:opacity-60';

function initialState(
  initialPlan?: CartographerRoutePlan,
  defaultRaceId?: number,
): FormState {
  return {
    race_id: initialPlan
      ? String(initialPlan.race_id)
      : defaultRaceId
        ? String(defaultRaceId)
        : '',
    name: initialPlan?.name ?? '',
    num_stops: initialPlan ? String(initialPlan.num_stops) : '4',
    distance_unit: initialPlan?.distance_unit ?? 'mi',
    min_total_distance: initialPlan ? String(initialPlan.min_total_distance) : '2',
    max_total_distance: initialPlan ? String(initialPlan.max_total_distance) : '6',
    min_leg_distance: initialPlan ? String(initialPlan.min_leg_distance) : '0.2',
    max_leg_distance: initialPlan ? String(initialPlan.max_leg_distance) : '2',
    start_id: initialPlan ? String(initialPlan.start_id) : '',
    finish_id: initialPlan ? String(initialPlan.finish_id) : '',
    extra_timecards: initialPlan ? String(initialPlan.extra_timecards) : '0',
    blank_checkin_cards: initialPlan ? String(initialPlan.blank_checkin_cards) : '0',
    checkin_card_content: initialPlan?.checkin_card_content ?? '',
    location_ids: initialPlan?.location_ids ?? [],
  };
}

function validate(form: FormState, isEdit: boolean): string[] {
  const errors: string[] = [];
  if (!isEdit && !form.race_id) errors.push(t('staff.cartographer.plans.form.errRace'));
  if (!form.start_id || !form.finish_id) {
    errors.push(t('staff.cartographer.plans.form.errStartFinish'));
  }
  if (Number(form.max_total_distance) < Number(form.min_total_distance)) {
    errors.push(t('staff.cartographer.plans.form.errTotalRange'));
  }
  if (Number(form.max_leg_distance) < Number(form.min_leg_distance)) {
    errors.push(t('staff.cartographer.plans.form.errLegRange'));
  }
  if (form.location_ids.length === 0) {
    errors.push(t('staff.cartographer.plans.form.errPool'));
  }
  return errors;
}

export function RoutePlanForm({
  races,
  locations,
  initialPlan,
  defaultRaceId,
  isSubmitting,
  serverError,
  fieldErrors = {},
  onSubmit,
}: RoutePlanFormProps) {
  const isEdit = Boolean(initialPlan);
  const structuralLocked = Boolean(initialPlan && initialPlan.route_count > 0);
  const startState = useMemo(() => initialState(initialPlan, defaultRaceId), [initialPlan, defaultRaceId]);
  const [form, setForm] = useState<FormState>(startState);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const isDirty = JSON.stringify(form) !== JSON.stringify(startState);
  const { blocker, allowLeave } = useLeaveGuard(isDirty);

  const selectedRace = races.find((race) => String(race.id) === form.race_id);

  const setField = <K extends Exclude<keyof FormState, 'location_ids'>>(
    key: K,
    value: FormState[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (validationErrors.length > 0) setValidationErrors([]);
  };

  const toggleLocation = (locationId: number) => {
    setForm((prev) => ({
      ...prev,
      location_ids: prev.location_ids.includes(locationId)
        ? prev.location_ids.filter((id) => id !== locationId)
        : [...prev.location_ids, locationId],
    }));
    if (validationErrors.length > 0) setValidationErrors([]);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const errors = validate(form, isEdit);
    if (errors.length > 0) {
      setValidationErrors(errors);
      return;
    }

    const input: CartographerRoutePlanInput = {
      ...(isEdit ? {} : { race_id: Number(form.race_id) }),
      name: form.name.trim(),
      num_stops: Number(form.num_stops),
      distance_unit: form.distance_unit,
      min_total_distance: Number(form.min_total_distance),
      max_total_distance: Number(form.max_total_distance),
      min_leg_distance: Number(form.min_leg_distance),
      max_leg_distance: Number(form.max_leg_distance),
      start_id: Number(form.start_id),
      finish_id: Number(form.finish_id),
      extra_timecards: Number(form.extra_timecards),
      blank_checkin_cards: Number(form.blank_checkin_cards),
      checkin_card_content: form.checkin_card_content.trim() || null,
      location_ids: form.location_ids,
    };
    onSubmit(input, allowLeave);
  };

  const combinedError =
    validationErrors.length > 0 ? validationErrors.join(' ') : serverError;

  return (
    <Card>
      <form onSubmit={handleSubmit} className="space-y-4">
        {combinedError && (
          <div
            role="alert"
            className="rounded-md border border-star bg-red-50 p-3 text-sm text-starText dark:bg-red-950/40"
          >
            {combinedError}
          </div>
        )}

        <Field
          label={t('staff.cartographer.plans.form.race')}
          name="race_id"
          error={fieldErrors.race_id}
        >
          {(props) => (
            <select
              {...props}
              value={form.race_id}
              disabled={isEdit}
              className={selectClass}
              onChange={(event) => setField('race_id', event.target.value)}
            >
              <option value="">{t('staff.cartographer.plans.form.selectRace')}</option>
              {races.map((race) => (
                <option key={race.id} value={race.id}>
                  {race.name}
                </option>
              ))}
            </select>
          )}
        </Field>

        {selectedRace && (
          <p className="text-xs text-navy/70">
            {t('staff.cartographer.plans.form.raceCapacity', {
              teams: selectedRace.max_teams ?? t('staff.cartographer.plans.form.raceCapacityUnset'),
              people:
                selectedRace.people_per_team ??
                t('staff.cartographer.plans.form.raceCapacityUnset'),
            })}
          </p>
        )}

        <Field
          label={t('staff.cartographer.plans.form.name')}
          name="name"
          error={fieldErrors.name}
        >
          <Input
            type="text"
            required
            value={form.name}
            onChange={(event) => setField('name', event.target.value)}
          />
        </Field>

        {structuralLocked && (
          <p className="rounded-md border border-flag/60 bg-page p-3 text-xs text-navy/80">
            {t('staff.cartographer.plans.form.structuralLocked')}
          </p>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field
            label={t('staff.cartographer.plans.form.numStops')}
            name="num_stops"
            error={fieldErrors.num_stops}
          >
            <Input
              type="number"
              min={0}
              required
              disabled={structuralLocked}
              value={form.num_stops}
              onChange={(event) => setField('num_stops', event.target.value)}
            />
          </Field>

          <Field
            label={t('staff.cartographer.plans.form.distanceUnit')}
            name="distance_unit"
            error={fieldErrors.distance_unit}
          >
            {(props) => (
              <select
                {...props}
                value={form.distance_unit}
                disabled={structuralLocked}
                className={selectClass}
                onChange={(event) =>
                  setField('distance_unit', event.target.value as DistanceUnit)
                }
              >
                <option value="mi">{t('staff.cartographer.plans.form.miles')}</option>
                <option value="km">{t('staff.cartographer.plans.form.kilometers')}</option>
              </select>
            )}
          </Field>

          <Field
            label={t('staff.cartographer.plans.form.extraTimecards')}
            name="extra_timecards"
            error={fieldErrors.extra_timecards}
          >
            <Input
              type="number"
              min={0}
              value={form.extra_timecards}
              onChange={(event) => setField('extra_timecards', event.target.value)}
            />
          </Field>

          <Field
            label={t('staff.cartographer.plans.form.blankCheckinCards')}
            name="blank_checkin_cards"
            error={fieldErrors.blank_checkin_cards}
          >
            <Input
              type="number"
              min={0}
              value={form.blank_checkin_cards}
              onChange={(event) => setField('blank_checkin_cards', event.target.value)}
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            label={t('staff.cartographer.plans.form.minTotal')}
            name="min_total_distance"
            error={fieldErrors.min_total_distance}
          >
            <Input
              type="number"
              step="any"
              min={0}
              required
              disabled={structuralLocked}
              value={form.min_total_distance}
              onChange={(event) => setField('min_total_distance', event.target.value)}
            />
          </Field>

          <Field
            label={t('staff.cartographer.plans.form.maxTotal')}
            name="max_total_distance"
            error={fieldErrors.max_total_distance}
          >
            <Input
              type="number"
              step="any"
              min={0}
              required
              disabled={structuralLocked}
              value={form.max_total_distance}
              onChange={(event) => setField('max_total_distance', event.target.value)}
            />
          </Field>

          <Field
            label={t('staff.cartographer.plans.form.minLeg')}
            name="min_leg_distance"
            error={fieldErrors.min_leg_distance}
          >
            <Input
              type="number"
              step="any"
              min={0}
              required
              disabled={structuralLocked}
              value={form.min_leg_distance}
              onChange={(event) => setField('min_leg_distance', event.target.value)}
            />
          </Field>

          <Field
            label={t('staff.cartographer.plans.form.maxLeg')}
            name="max_leg_distance"
            error={fieldErrors.max_leg_distance}
          >
            <Input
              type="number"
              step="any"
              min={0}
              required
              disabled={structuralLocked}
              value={form.max_leg_distance}
              onChange={(event) => setField('max_leg_distance', event.target.value)}
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            label={t('staff.cartographer.plans.form.start')}
            name="start_id"
            error={fieldErrors.start_id}
          >
            {(props) => (
              <select
                {...props}
                value={form.start_id}
                disabled={structuralLocked}
                className={selectClass}
                onChange={(event) => setField('start_id', event.target.value)}
              >
                <option value="">{t('staff.cartographer.plans.form.selectLocation')}</option>
                {locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.name}
                  </option>
                ))}
              </select>
            )}
          </Field>

          <Field
            label={t('staff.cartographer.plans.form.finish')}
            name="finish_id"
            error={fieldErrors.finish_id}
          >
            {(props) => (
              <select
                {...props}
                value={form.finish_id}
                disabled={structuralLocked}
                className={selectClass}
                onChange={(event) => setField('finish_id', event.target.value)}
              >
                <option value="">{t('staff.cartographer.plans.form.selectLocation')}</option>
                {locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>

        <Field
          label={t('staff.cartographer.plans.form.checkinContent')}
          name="checkin_card_content"
          error={fieldErrors.checkin_card_content}
        >
          {(props) => (
            <textarea
              {...props}
              rows={3}
              value={form.checkin_card_content}
              onChange={(event) => setField('checkin_card_content', event.target.value)}
              className="block w-full rounded-md border border-flag bg-card px-3 py-2 text-sm text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-link"
            />
          )}
        </Field>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold text-navy">
              {t('staff.cartographer.plans.form.locationPool')}
            </span>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                className="min-h-8 px-2.5 py-1 text-xs"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    location_ids: locations.map((loc) => loc.id),
                  }))
                }
              >
                {t('staff.cartographer.plans.form.selectAll')}
              </Button>
              <Button
                variant="secondary"
                className="min-h-8 px-2.5 py-1 text-xs"
                onClick={() => setForm((prev) => ({ ...prev, location_ids: [] }))}
              >
                {t('staff.cartographer.plans.form.clearAll')}
              </Button>
            </div>
          </div>

          {locations.length === 0 ? (
            <p className="text-sm text-navy/70">
              {t('staff.cartographer.plans.form.noLocations')}
            </p>
          ) : (
            <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border border-flag/60 p-2">
              {locations.map((location) => (
                <label
                  key={location.id}
                  className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm text-navy hover:bg-page"
                >
                  <input
                    type="checkbox"
                    checked={form.location_ids.includes(location.id)}
                    onChange={() => toggleLocation(location.id)}
                    className="h-4 w-4 rounded border-flag"
                  />
                  <span className="font-medium">{location.name}</span>
                  {location.street_address && (
                    <span className="text-xs text-navy/60">— {location.street_address}</span>
                  )}
                </label>
              ))}
            </div>
          )}

          <p className="text-xs text-navy/70">
            {t('staff.cartographer.plans.form.selectedCount', {
              count: form.location_ids.length,
            })}
          </p>
        </div>

        <div className="pt-2">
          <Button type="submit" variant="primary" loading={isSubmitting}>
            {isEdit
              ? t('staff.cartographer.plans.form.update')
              : t('staff.cartographer.plans.form.create')}
          </Button>
        </div>
      </form>
      {blocker.state === 'blocked' && (
        <DiscardDialog
          body={t('staff.cartographer.form.discardBody')}
          onKeep={() => blocker.reset?.()}
          onDiscard={() => blocker.proceed?.()}
        />
      )}
    </Card>
  );
}
