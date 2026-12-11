import { Link } from 'react-router-dom';
import { SuperBonusTicket } from '@/features/bonus-passes/components/super-bonus-ticket';
import { canStartWithPass, useMyBonusPasses } from '@/features/bonus-passes/use-my-bonus-passes';
import { t } from '@/locales/en';
import type { Race } from '@/types/api';

/**
 * The viewer's ticket for a race (the count of available passes, or "in use" when every live pass
 * is held by a team), plus "Start a team with your pass" when the race is full or closed and a pass
 * still opens it. Nothing for a viewer with no available or reserved passes (or logged out).
 */
export function RacePass({ race, linkClassName }: { race: Race; linkClassName: string }) {
  const { available, reservedTeamIds } = useMyBonusPasses(race.id);
  if (available <= 0 && reservedTeamIds.length === 0) return null;
  return (
    <div className="flex flex-col items-start gap-2">
      <SuperBonusTicket available={available} inUse={available <= 0} />
      {canStartWithPass(race, available) && (
        <Link to={`/races/${race.id}/teams/new`} className={linkClassName}>
          {t('bonusPass.start')}
        </Link>
      )}
    </div>
  );
}
