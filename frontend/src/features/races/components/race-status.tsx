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
    case 'waitlist':
      return <Badge tone="warning">{t('races.waitlist')}</Badge>;
    case 'closed':
      return <Badge tone="danger">{t('races.closed')}</Badge>;
    case 'not_yet_open':
      return (
        <>
          <CountdownChip race={race} />
          <span className="text-sm">
            {t('races.opens')} {formatDate(race.registration_open, race.time_zone)}
          </span>
        </>
      );
  }
}
