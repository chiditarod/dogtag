import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { QueryError, QueryLoading } from '@/components/ui/query-state';
import { ApiError, type FieldErrors } from '@/lib/api-client';
import { t } from '@/locales/en';
import {
  useCartographerRaces,
  useLocations,
  useRoutePlan,
  useUpdateRoutePlan,
} from '../api/cartographer-api';
import type { CartographerRoutePlanInput } from '../types';
import { RoutePlanForm } from './route-plan-form';

export function RoutePlanEditPage() {
  const { planId } = useParams();
  const id = Number(planId);
  const navigate = useNavigate();

  const planQuery = useRoutePlan(id);
  const racesQuery = useCartographerRaces();
  const locationsQuery = useLocations();
  const updatePlan = useUpdateRoutePlan(id);
  const [serverError, setServerError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  if (planQuery.isLoading || racesQuery.isLoading || locationsQuery.isLoading) {
    return <QueryLoading />;
  }
  if (
    planQuery.isError ||
    !planQuery.data ||
    racesQuery.isError ||
    locationsQuery.isError
  ) {
    return (
      <QueryError
        onRetry={() => {
          void planQuery.refetch();
          void racesQuery.refetch();
          void locationsQuery.refetch();
        }}
      />
    );
  }

  const plan = planQuery.data;

  const handleSubmit = async (input: CartographerRoutePlanInput, allowLeave: () => void) => {
    setServerError(null);
    setFieldErrors({});
    try {
      const updated = await updatePlan.mutateAsync(input);
      allowLeave();
      navigate(`/staff/cartographer/plans/${updated.id}`);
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
        to={`/staff/cartographer/plans/${plan.id}`}
        className="inline-block text-sm font-semibold text-link hover:underline"
      >
        {t('staff.cartographer.plans.backToPlan', { name: plan.name })}
      </Link>
      <h2 className="font-display text-xl font-semibold text-navy">
        {t('staff.cartographer.plans.editHeading')}
      </h2>
      <RoutePlanForm
        races={racesQuery.data?.races ?? []}
        locations={locationsQuery.data?.locations ?? []}
        initialPlan={plan}
        cancelTo={`/staff/cartographer/plans/${plan.id}`}
        isSubmitting={updatePlan.isPending}
        serverError={serverError}
        fieldErrors={fieldErrors}
        onSubmit={(input, allowLeave) => void handleSubmit(input, allowLeave)}
      />
    </div>
  );
}
