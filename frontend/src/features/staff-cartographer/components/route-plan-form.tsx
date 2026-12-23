import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { ButtonLink } from '@/components/ui/button-link';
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
  /** Earlier plans offered by "Start faster from a previous plan" (new plans only). */
  existingPlans?: CartographerRoutePlan[];
  isSubmitting: boolean;
  serverError?: string | null;
  fieldErrors?: FieldErrors;
  onSubmit: (input: CartographerRoutePlanInput, allowLeave: () => void) => void;
  /** Where Cancel goes. Defaults to the plans list (new) or the plan (edit). */
  cancelTo?: string;
  /** For tests. */
  now?: Date;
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

type FormKey = keyof FormState;

const NO_ERRORS: FieldErrors = {};
const NO_PLANS: CartographerRoutePlan[] = [];

/** Server errors that have a field on this form; anything else is listed in the Save bar. */
const FORM_KEYS: FormKey[] = [
  'race_id',
  'name',
  'num_stops',
  'distance_unit',
  'extra_timecards',
  'blank_checkin_cards',
  'min_total_distance',
  'max_total_distance',
  'min_leg_distance',
  'max_leg_distance',
  'start_id',
  'finish_id',
  'checkin_card_content',
  'location_ids',
];

/** Fields "Start faster from a previous plan" copies. */
const COPIED_KEYS: FormKey[] = [
  'num_stops',
  'min_total_distance',
  'max_total_distance',
  'min_leg_distance',
  'max_leg_distance',
  'distance_unit',
  'start_id',
  'finish_id',
  'location_ids',
];

/** The earliest race still to run, else the first race; undefined with no races. */
export function pickDefaultRace(races: CartographerRace[], now: Date = new Date()): CartographerRace | undefined {
  let best: { race: CartographerRace; at: number } | undefined;
  for (const race of races) {
    const at = race.race_datetime ? Date.parse(race.race_datetime) : Number.NaN;
    if (!Number.isFinite(at) || at < now.getTime()) continue;
    if (!best || at < best.at) best = { race, at };
  }
  return best?.race ?? races[0];
}

function initialState(
  initialPlan?: CartographerRoutePlan,
  defaultRaceId?: number,
  fallbackRaceId?: number,
): FormState {
  const newRaceId = defaultRaceId ?? fallbackRaceId;
  return {
    race_id: initialPlan
      ? String(initialPlan.race_id)
      : newRaceId
        ? String(newRaceId)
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

const NUMBER_KEYS = [
  'num_stops',
  'extra_timecards',
  'blank_checkin_cards',
  'min_total_distance',
  'max_total_distance',
  'min_leg_distance',
  'max_leg_distance',
] as const;

function notANumber(value: string) {
  const n = Number(value);
  return !value.trim() || !Number.isFinite(n) || n < 0;
}

/** Client checks, keyed by field, in page order. */
export function checkRoutePlanForm(form: FormState, isEdit: boolean): Partial<Record<FormKey, string>> {
  const problems: Partial<Record<FormKey, string>> = {};
  if (!isEdit && !form.race_id) problems.race_id = t('staff.cartographer.plans.form.errRace');
  if (!form.name.trim()) problems.name = t('staff.cartographer.plans.form.errName');
  for (const key of NUMBER_KEYS) {
    if (notANumber(form[key])) problems[key] = t('staff.cartographer.plans.form.errNumber');
  }
  if (!problems.max_total_distance && Number(form.max_total_distance) < Number(form.min_total_distance)) {
    problems.max_total_distance = t('staff.cartographer.plans.form.errTotalRange');
  }
  if (!problems.max_leg_distance && Number(form.max_leg_distance) < Number(form.min_leg_distance)) {
    problems.max_leg_distance = t('staff.cartographer.plans.form.errLegRange');
  }
  if (!form.start_id) problems.start_id = t('staff.cartographer.plans.form.errStart');
  if (!form.finish_id) problems.finish_id = t('staff.cartographer.plans.form.errFinish');
  if (form.location_ids.length === 0) problems.location_ids = t('staff.cartographer.plans.form.errPool');
  return problems;
}

export function RoutePlanForm({
  races,
  locations,
  initialPlan,
  defaultRaceId,
  existingPlans = NO_PLANS,
  isSubmitting,
  serverError,
  fieldErrors = NO_ERRORS,
  onSubmit,
  cancelTo,
  now,
}: RoutePlanFormProps) {
  const isEdit = Boolean(initialPlan);
  const structuralLocked = Boolean(initialPlan && initialPlan.route_count > 0);
  // The race list does not change while the form is open; the default is read once.
  const [fallbackRaceId] = useState(() =>
    initialPlan || defaultRaceId ? undefined : pickDefaultRace(races, now)?.id,
  );
  const startState = useMemo(
    () => initialState(initialPlan, defaultRaceId, fallbackRaceId),
    [initialPlan, defaultRaceId, fallbackRaceId],
  );
  const [form, setForm] = useState<FormState>(startState);
  const [attempted, setAttempted] = useState(false);
  const [focusRequest, setFocusRequest] = useState(0);
  const [copiedFrom, setCopiedFrom] = useState('');
  const [copyNotice, setCopyNotice] = useState('');
  const formRef = useRef<HTMLFormElement>(null);
  const copyHelpId = useId();
  const poolErrorId = useId();
  const isDirty = JSON.stringify(form) !== JSON.stringify(startState);
  const { blocker, allowLeave } = useLeaveGuard(isDirty);

  // A server answer replaces the shown server errors; editing a field then answers its complaint.
  const [serverErrors, setServerErrors] = useState<FieldErrors>(fieldErrors);
  const [seenFieldErrors, setSeenFieldErrors] = useState<FieldErrors>(fieldErrors);
  if (fieldErrors !== seenFieldErrors) {
    setSeenFieldErrors(fieldErrors);
    setServerErrors(fieldErrors);
    if (Object.keys(fieldErrors).length > 0) setFocusRequest((n) => n + 1);
  }

  const problems = checkRoutePlanForm(form, isEdit);
  const blocked = Object.keys(problems).length > 0;
  const selectedRace = races.find((race) => String(race.id) === form.race_id);

  // After a failed save, scroll to and focus the first field showing a problem (in page order).
  useEffect(() => {
    if (focusRequest === 0) return;
    const field = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (!field) return;
    field.scrollIntoView?.({ block: 'center' });
    field.focus({ preventScroll: true });
  }, [focusRequest]);

  const clearServerErrors = (keys: FormKey[]) => {
    setServerErrors((current) => {
      if (!keys.some((key) => key in current)) return current;
      const next = { ...current };
      for (const key of keys) delete next[key];
      return next;
    });
  };

  const setField = <K extends Exclude<keyof FormState, 'location_ids'>>(
    key: K,
    value: FormState[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    clearServerErrors([key]);
  };

  const setPool = (update: (ids: number[]) => number[]) => {
    setForm((prev) => ({ ...prev, location_ids: update(prev.location_ids) }));
    clearServerErrors(['location_ids']);
  };

  const toggleLocation = (locationId: number) => {
    setPool((ids) => (ids.includes(locationId) ? ids.filter((id) => id !== locationId) : [...ids, locationId]));
  };

  const copyFromPlan = (planId: string) => {
    setCopiedFrom(planId);
    const source = existingPlans.find((plan) => String(plan.id) === planId);
    if (!source) {
      setCopyNotice('');
      return;
    }
    const known = new Set(locations.map((location) => location.id));
    const pool = source.location_ids.filter((id) => known.has(id));
    const skipped = source.location_ids.length - pool.length;
    setForm((prev) => ({
      ...prev,
      num_stops: String(source.num_stops),
      min_total_distance: String(source.min_total_distance),
      max_total_distance: String(source.max_total_distance),
      min_leg_distance: String(source.min_leg_distance),
      max_leg_distance: String(source.max_leg_distance),
      distance_unit: source.distance_unit,
      start_id: known.has(source.start_id) ? String(source.start_id) : '',
      finish_id: known.has(source.finish_id) ? String(source.finish_id) : '',
      location_ids: pool,
    }));
    clearServerErrors(COPIED_KEYS);
    setCopyNotice(
      skipped > 0
        ? t('staff.cartographer.plans.form.copiedSkipped', { name: source.name, n: skipped })
        : t('staff.cartographer.plans.form.copied', { name: source.name }),
    );
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setAttempted(true);
    if (blocked) {
      setFocusRequest((n) => n + 1);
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

  const errorsFor = (key: FormKey) => {
    const messages = [...(attempted && problems[key] ? [problems[key]] : []), ...(serverErrors[key] ?? [])];
    return messages.length > 0 ? messages : undefined;
  };
  const clientMessages = attempted ? [...new Set(Object.values(problems))] : [];
  const unlisted = Object.entries(serverErrors).filter(([key]) => !FORM_KEYS.includes(key as FormKey));
  const showAlert = clientMessages.length > 0 || Boolean(serverError) || unlisted.length > 0;
  const poolErrors = errorsFor('location_ids');
  const cancelPath =
    cancelTo ?? (initialPlan ? `/staff/cartographer/plans/${initialPlan.id}` : '/staff/cartographer/plans');

  return (
    <Card className="min-w-0 pb-0">
      <form ref={formRef} onSubmit={handleSubmit} noValidate className="space-y-4">
        <Field
          label={t('staff.cartographer.plans.form.race')}
          name="race_id"
          error={errorsFor('race_id')}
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
          error={errorsFor('name')}
        >
          <Input
            type="text"
            value={form.name}
            onChange={(event) => setField('name', event.target.value)}
          />
        </Field>

        {!isEdit && existingPlans.length > 0 && (
          <div className="space-y-1 rounded-md border border-flag/60 bg-page p-3">
            <Field
              label={t('staff.cartographer.plans.form.startFrom')}
              name="copy_from_plan"
              help={t('staff.cartographer.plans.form.startFromHelp')}
            >
              {(props) => (
                <select
                  {...props}
                  aria-describedby={[props['aria-describedby'], copyNotice ? copyHelpId : undefined]
                    .filter(Boolean)
                    .join(' ') || undefined}
                  value={copiedFrom}
                  className={selectClass}
                  onChange={(event) => copyFromPlan(event.target.value)}
                >
                  <option value="">{t('staff.cartographer.plans.form.startFromNone')}</option>
                  {existingPlans.map((plan) => (
                    <option key={plan.id} value={plan.id}>
                      {t('staff.cartographer.plans.form.startFromOption', { name: plan.name, race: plan.race_name })}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <p id={copyHelpId} role="status" className="text-sm font-semibold text-navy/80">
              {copyNotice}
            </p>
          </div>
        )}

        {structuralLocked && (
          <p className="rounded-md border border-flag/60 bg-page p-3 text-xs text-navy/80">
            {t('staff.cartographer.plans.form.structuralLocked')}
          </p>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field
            label={t('staff.cartographer.plans.form.numStops')}
            name="num_stops"
            error={errorsFor('num_stops')}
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
            error={errorsFor('distance_unit')}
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
            error={errorsFor('extra_timecards')}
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
            error={errorsFor('blank_checkin_cards')}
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
            error={errorsFor('min_total_distance')}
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
            error={errorsFor('max_total_distance')}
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
            error={errorsFor('min_leg_distance')}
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
            error={errorsFor('max_leg_distance')}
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
            error={errorsFor('start_id')}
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
            error={errorsFor('finish_id')}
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
          error={errorsFor('checkin_card_content')}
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
                onClick={() => setPool(() => locations.map((loc) => loc.id))}
              >
                {t('staff.cartographer.plans.form.selectAll')}
              </Button>
              <Button
                variant="secondary"
                className="min-h-8 px-2.5 py-1 text-xs"
                onClick={() => setPool(() => [])}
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
                    aria-invalid={poolErrors ? true : undefined}
                    aria-describedby={poolErrors ? poolErrorId : undefined}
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
          {poolErrors && (
            <ul id={poolErrorId} className="space-y-0.5 text-sm text-starText">
              {poolErrors.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="sticky bottom-0 z-20 -mx-4 space-y-2 rounded-b-lg border-t border-flag bg-card px-4 py-3">
          {showAlert && (
            <div role="alert" className="space-y-1 text-sm font-semibold text-starText">
              {clientMessages.map((message) => (
                <p key={message}>{message}</p>
              ))}
              {clientMessages.length === 0 && serverError && <p>{serverError}</p>}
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
              <Button type="submit" variant="primary" loading={isSubmitting} disabled={isEdit && !isDirty}>
                {isEdit
                  ? t('staff.cartographer.plans.form.update')
                  : t('staff.cartographer.plans.form.create')}
              </Button>
            </span>
          </div>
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
