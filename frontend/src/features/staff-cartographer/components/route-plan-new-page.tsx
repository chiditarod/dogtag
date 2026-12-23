import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { QueryError, QueryLoading } from '@/components/ui/query-state';
import { ApiError, type FieldErrors } from '@/lib/api-client';
import { t } from '@/locales/en';
import {
  useCartographerRaces,
  useCreateRoutePlan,
  useLocations,
  useRoutePlans,
} from '../api/cartographer-api';
import type { CartographerRoutePlanInput } from '../types';
import { RoutePlanForm } from './route-plan-form';

export function RoutePlanNewPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const rawRaceId = searchParams.get('race_id');
  const defaultRaceId = rawRaceId && Number(rawRaceId) > 0 ? Number(rawRaceId) : undefined;

  const racesQuery = useCartographerRaces();
  const locationsQuery = useLocations();
  // Only feeds "Start faster from a previous plan": a slow or failed list never blocks creating a plan.
  const plansQuery = useRoutePlans();
  const createPlan = useCreateRoutePlan();
  const [serverError, setServerError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  if (racesQuery.isLoading || locationsQuery.isLoading) return <QueryLoading />;
  if (racesQuery.isError || locationsQuery.isError) {
    return (
      <QueryError
        onRetry={() => {
          void racesQuery.refetch();
          void locationsQuery.refetch();
        }}
      />
    );
  }

  const handleSubmit = async (input: CartographerRoutePlanInput, allowLeave: () => void) => {
    setServerError(null);
    setFieldErrors({});
    try {
      const created = await createPlan.mutateAsync(input);
      allowLeave();
      navigate(`/staff/cartographer/plans/${created.id}`);
    } catch (err) {
      if (err instanceof ApiError) {
        setServerError(err.message);
        setFieldErrors(err.errors);
      } else {
        setServerError(t('staff.cartographer.plans.form.error'));
      }
    }
  };

  return (
    <div className="space-y-4">
      <Link
        to="/staff/cartographer/plans"
        className="inline-block text-sm font-semibold text-link hover:underline"
      >
        {t('staff.cartographer.plans.back')}
      </Link>
      <h2 className="font-display text-xl font-semibold text-navy">
        {t('staff.cartographer.plans.newHeading')}
      </h2>
      <RoutePlanForm
        races={racesQuery.data?.races ?? []}
        locations={locationsQuery.data?.locations ?? []}
        defaultRaceId={defaultRaceId}
        existingPlans={plansQuery.data?.route_plans ?? []}
        cancelTo={defaultRaceId ? `/staff/cartographer/plans?race_id=${defaultRaceId}` : '/staff/cartographer/plans'}
        isSubmitting={createPlan.isPending}
        serverError={serverError}
        fieldErrors={fieldErrors}
        onSubmit={(input, allowLeave) => void handleSubmit(input, allowLeave)}
      />
    </div>
  );
}
