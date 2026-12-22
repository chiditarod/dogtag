import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ApiError } from '@/lib/api-client';
import { t } from '@/locales/en';
import type { StaffRace } from '../api/types';
import { useDeleteStaffRaceLogo, useUploadStaffRaceLogo } from '../api/use-staff-races';

const ACCEPTED_TYPES = new Set(['image/png', 'image/jpeg']);

export function RacePrintLogoCard({ race }: { race: StaffRace }) {
  const titleId = useId();
  const inputId = useId();
  const uploadLogo = useUploadStaffRaceLogo(race.id);
  const deleteLogo = useDeleteStaffRaceLogo(race.id);
  const [error, setError] = useState<string | null>(null);

  const logoSrc = race.has_print_logo && race.print_logo_url ? race.print_logo_url : null;

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);
    if (!ACCEPTED_TYPES.has(file.type)) {
      setError(t('staff.race.printLogo.invalidType'));
      event.target.value = '';
      return;
    }
    try {
      await uploadLogo.mutateAsync(file);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('staff.race.printLogo.error'));
    } finally {
      event.target.value = '';
    }
  };

  const handleRemove = async () => {
    setError(null);
    try {
      await deleteLogo.mutateAsync();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('staff.race.printLogo.error'));
    }
  };

  return (
    <Card role="region" aria-labelledby={titleId} className="min-w-0 space-y-3">
      <div className="space-y-1">
        <h2 id={titleId} className="font-display text-lg font-semibold">
          {t('staff.race.printLogo.heading')}
        </h2>
        <p className="text-sm text-navy/70">{t('staff.race.printLogo.help')}</p>
      </div>

      {logoSrc && (
        <div className="flex flex-wrap items-center gap-3">
          <img
            src={logoSrc}
            alt={t('staff.race.printLogo.alt', { name: race.name })}
            className="h-14 w-auto rounded border border-flag/60 bg-page p-1"
          />
          <Button
            variant="secondary"
            loading={deleteLogo.isPending}
            onClick={() => void handleRemove()}
          >
            {t('staff.race.printLogo.remove')}
          </Button>
        </div>
      )}

      <div>
        <label htmlFor={inputId} className="mb-1 block text-sm font-semibold text-navy">
          {t('staff.race.printLogo.uploadLabel')}
        </label>
        <input
          id={inputId}
          type="file"
          accept="image/png,image/jpeg"
          disabled={uploadLogo.isPending}
          onChange={(event) => void handleFileChange(event)}
          className="block w-full text-sm text-navy file:mr-3 file:rounded-md file:border file:border-flag file:bg-page file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-navy"
        />
      </div>

      {error && (
        <p role="alert" className="text-sm font-semibold text-starText">
          {error}
        </p>
      )}
    </Card>
  );
}
