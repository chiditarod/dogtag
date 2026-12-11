import { Link } from 'react-router-dom';
import { SuperBonusTicket } from '@/features/bonus-passes/components/super-bonus-ticket';
import { canStartWithPass, useMyBonusPasses } from '@/features/bonus-passes/use-my-bonus-passes';
import { t } from '@/locales/en';
import type { Race } from '@/types/api';

/**
 * The viewer's ticket for a race, plus "Start a team with your pass" when the race is full or
 * closed and a pass still opens it. Nothing for a viewer with no passes (or logged out).
 */
export function RacePass({ race, linkClassName }: { race: Race; linkClassName: string }) {
  const { available } = useMyBonusPasses(race.id);
  if (available <= 0) return null;
  return (
    <div className="flex flex-col items-start gap-2">
      <SuperBonusTicket available={available} inUse={false} />
      {canStartWithPass(race, available) && (
        <Link to={`/races/${race.id}/teams/new`} className={linkClassName}>
          {t('bonusPass.start')}
        </Link>
      )}
    </div>
  );
}
