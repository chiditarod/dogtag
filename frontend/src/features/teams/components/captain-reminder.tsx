import { ChicagoStar } from '@/components/ui/chicago-star';
import { InfoTip } from '@/components/ui/info-tip';
import type { TeamPermissions } from '@/features/teams/permissions';
import { t } from '@/locales/en';
import type { Team } from '@/types/api';

/**
 * Page-level reminder to choose a captain. Shows only to whoever can make one
 * (the owner while registration is open, staff any time) and only once the
 * roster has a racer to pick. Not on a finalized team: the copy is about
 * finalizing, and teams finalized before captains existed may have none.
 */
export function CaptainReminder({
  team,
  permissions,
  staff = false,
}: {
  team: Team;
  permissions: TeamPermissions;
  /** The viewer is staff: the copy speaks about the team, not "your team". */
  staff?: boolean;
}) {
  if (
    !permissions.setCaptain ||
    team.checklist.finalized ||
    team.people.length === 0 ||
    team.captain_id !== null
  ) {
    return null;
  }
  return (
    <section
      aria-labelledby="captain-reminder-title"
      data-testid="captain-reminder"
      className="flex items-start gap-3 rounded-lg border border-star bg-white p-4 text-navy"
    >
      <ChicagoStar filled className="mt-0.5 h-6 w-6 shrink-0" />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-2">
          <h2 id="captain-reminder-title" className="font-display text-lg font-semibold text-starText">
            {staff ? t('team.captainStaffTitle') : t('team.captainReminderTitle')}
          </h2>
          <InfoTip label={t('team.captainTip')} openOnHover>
            <p>{t('team.captainTipBody')}</p>
          </InfoTip>
        </div>
        <p className="text-sm">{staff ? t('team.captainStaffBody') : t('team.captainReminderBody')}</p>
      </div>
    </section>
  );
}
