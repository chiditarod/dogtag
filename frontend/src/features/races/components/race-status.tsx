import { Badge } from '@/components/ui/badge';
import { CountdownChip } from '@/features/races/components/countdown-chip';
import { formatDate } from '@/lib/dates';
import { t } from '@/locales/en';
import type { Race } from '@/types/api';

export function RaceStatus({ race }: { race: Race }) {
  switch (race.registration_status) {
    case 'open':
      return <Badge tone="success">{t('races.open')}</Badge>;
    case 'full':
      return <Badge tone="danger">{t('races.full')}</Badge>;
    case 'not_yet_open':
      return (
        <>
          <CountdownChip race={race} />
          <span className="text-sm">
            {t('races.opens')} {formatDate(race.registration_open, race.time_zone)}
          </span>
        </>
      );
    // `closed`, and a status from an old cached payload (e.g. the retired `waitlist`).
    default:
      return <Badge tone="danger">{t('races.closed')}</Badge>;
  }
}
