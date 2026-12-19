import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ApiError } from '@/lib/api-client';
import { t } from '@/locales/en';
import {
  useDeleteRaceLogo,
  useDeleteRoutePlanLogo,
  useUploadRaceLogo,
  useUploadRoutePlanLogo,
} from '../api/cartographer-api';
import type { CartographerRoutePlan } from '../types';

interface RoutePlanLogoCardProps {
  plan: CartographerRoutePlan;
}

const ACCEPTED_TYPES = new Set(['image/png', 'image/jpeg']);

export function RoutePlanLogoCard({ plan }: RoutePlanLogoCardProps) {
  const uploadPlanLogo = useUploadRoutePlanLogo(plan.id);
  const deletePlanLogo = useDeleteRoutePlanLogo(plan.id);
  const uploadRaceLogo = useUploadRaceLogo(plan.race_id, plan.id);
  const deleteRaceLogo = useDeleteRaceLogo(plan.race_id, plan.id);
  const [error, setError] = useState<string | null>(null);

  const hasPlanLogo = plan.has_plan_logo ?? (plan.has_logo && !plan.has_race_logo);
  const hasRaceLogo = plan.has_race_logo ?? false;
  const activeLogoSrc = plan.has_logo && plan.logo_url ? plan.logo_url : null;

  const handleUpload = async (
    event: React.ChangeEvent<HTMLInputElement>,
    mutate: (file: File) => Promise<unknown>,
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);
    if (!ACCEPTED_TYPES.has(file.type)) {
      setError(t('staff.cartographer.plans.logo.invalidType'));
      event.target.value = '';
      return;
    }
    try {
      await mutate(file);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('staff.cartographer.plans.logo.error'));
    } finally {
      event.target.value = '';
    }
  };

  const handleRemove = async (mutate: () => Promise<unknown>) => {
    setError(null);
    try {
      await mutate();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('staff.cartographer.plans.logo.error'));
    }
  };

  return (
    <Card className="space-y-4">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-semibold text-navy">
            {t('staff.cartographer.plans.logo.heading')}
          </h3>
          {hasPlanLogo ? (
            <Badge tone="success">{t('staff.cartographer.plans.logo.usingOverride')}</Badge>
          ) : hasRaceLogo ? (
            <Badge tone="neutral">{t('staff.cartographer.plans.logo.usingRaceDefault')}</Badge>
          ) : null}
        </div>
        <p className="text-sm text-navy/80">{t('staff.cartographer.plans.logo.help')}</p>
      </div>

      {activeLogoSrc && (
        <div className="flex flex-wrap items-center gap-3">
          <img
            src={activeLogoSrc}
            alt={t('staff.cartographer.plans.logo.alt', { name: plan.name })}
            className="h-14 w-auto rounded border border-flag/60 bg-page p-1"
          />
        </div>
      )}

      <div className="space-y-2 border-t border-flag/40 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor={`race-logo-${plan.id}`}
            className="text-xs font-semibold uppercase tracking-wide text-navy/70"
          >
            {t('staff.cartographer.plans.logo.raceDefaultLabel')}
          </label>
          {hasRaceLogo && (
            <Button
              variant="secondary"
              loading={deleteRaceLogo.isPending}
              className="min-h-8 px-2.5 py-1 text-xs"
              onClick={() => void handleRemove(() => deleteRaceLogo.mutateAsync())}
            >
              {t('staff.cartographer.plans.logo.removeRaceDefault')}
            </Button>
          )}
        </div>
        <input
          id={`race-logo-${plan.id}`}
          type="file"
          accept="image/png,image/jpeg"
          disabled={uploadRaceLogo.isPending}
          onChange={(event) => void handleUpload(event, (file) => uploadRaceLogo.mutateAsync(file))}
          className="block w-full text-sm text-navy file:mr-3 file:rounded-md file:border file:border-flag file:bg-page file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-navy"
        />
      </div>

      <div className="space-y-2 border-t border-flag/40 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor={`plan-logo-${plan.id}`}
            className="text-xs font-semibold uppercase tracking-wide text-navy/70"
          >
            {t('staff.cartographer.plans.logo.uploadLabel')}
          </label>
          {hasPlanLogo && (
            <Button
              variant="secondary"
              loading={deletePlanLogo.isPending}
              className="min-h-8 px-2.5 py-1 text-xs"
              onClick={() => void handleRemove(() => deletePlanLogo.mutateAsync())}
            >
              {t('staff.cartographer.plans.logo.remove')}
            </Button>
          )}
        </div>
        <input
          id={`plan-logo-${plan.id}`}
          type="file"
          accept="image/png,image/jpeg"
          disabled={uploadPlanLogo.isPending}
          onChange={(event) => void handleUpload(event, (file) => uploadPlanLogo.mutateAsync(file))}
          className="block w-full text-sm text-navy file:mr-3 file:rounded-md file:border file:border-flag file:bg-page file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-navy"
        />
      </div>

      {error && (
        <p role="alert" className="text-sm text-starText">
          {error}
        </p>
      )}
    </Card>
  );
}
