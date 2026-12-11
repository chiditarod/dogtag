import { Badge } from '@/components/ui/badge';
import { t } from '@/locales/en';
import type { StaffRaceSummary } from '../api/types';

export function StatusBadge({ status }: { status: StaffRaceSummary['registration_status'] }) {
  switch (status) {
    case 'open':
      return <Badge tone="success">{t('races.open')}</Badge>;
    case 'full':
      return <Badge tone="danger">{t('races.full')}</Badge>;
    case 'not_yet_open':
      return <Badge>{t('staff.races.notYetOpen')}</Badge>;
    // `closed`, and a status from an old cached payload (e.g. the retired `waitlist`).
    default:
      return <Badge>{t('races.closed')}</Badge>;
  }
}
