import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { SuperBonusTicket } from '@/features/bonus-passes/components/super-bonus-ticket';
import { canStartWithPass, useMyBonusPasses } from '@/features/bonus-passes/use-my-bonus-passes';
import { Card } from '@/components/ui/card';
import { QueryError, QueryLoading } from '@/components/ui/query-state';
import { useMe } from '@/features/auth/api/use-me';
import { useMyTeamsByRace } from '@/features/races/api/use-my-teams-by-race';
import { useRace } from '@/features/races/api/use-races';
import { rolesFor } from '@/features/staff/nav';
import { CreateTeamForm } from '@/features/teams/components/create-team-form';
import { InProgressTeamsDialog } from '@/features/teams/components/in-progress-teams-dialog';
import { isReminderOff, setReminderOff } from '@/features/teams/new-team-reminder';
import { t } from '@/locales/en';

export function NewTeamRoute() {
  const { raceId } = useParams();
  const { data: race, isPending, isError, refetch } = useRace(raceId);
  const me = useMe();
  const teamsByRace = useMyTeamsByRace();
  // Which race the dialog was set aside for; a submit sets it too, so the team being created never opens it.
  const [dismissedRace, setDismissedRace] = useState<number | null>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const focusNameNext = useRef(false);
  // Creating a team on a full or closed race reserves the pass, so `me` refetches with one pass fewer
  // before the navigation runs; the form must stay mounted or its onSuccess never fires. A failed
  // create clears it, so a refusal (the pass taken meanwhile) shows the full or closed copy.
  const [creating, setCreating] = useState(false);
  // Runs after the dialog's own cleanup has returned focus, so this wins.
  useEffect(() => {
    if (!focusNameNext.current) return;
    focusNameNext.current = false;
    formRef.current?.querySelector<HTMLInputElement>('input[name="name"]')?.focus();
  }, [dismissedRace]);

  const inProgress = race
    ? (teamsByRace.get(race.id) ?? []).filter((team) => !team.checklist.finalized)
    : [];
  // A full race refuses racers a new team; the staff who may create one (the races roles) still can.
  // Until `me` is known we cannot tell a racer from an operator, so a full race waits.
  const passes = useMyBonusPasses(race?.id);
  const hasPass = race !== undefined && canStartWithPass(race, passes.available);
  const raceFull = race?.registration_status === 'full';
  const raceClosed = race?.registration_status === 'closed';
  const rolesKnown = me.data !== undefined;
  const staffMayCreate = !!me.data?.roles?.some((role) => rolesFor('/staff/races').includes(role));
  const full = raceFull && !staffMayCreate && !hasPass && !creating;
  // A closed race takes no new team from a racer without a pass; the server refuses it anyway.
  const closed = raceClosed && !staffMayCreate && !hasPass && !creating;
  const showReminder =
    race !== undefined &&
    me.data !== undefined &&
    !full &&
    !closed &&
    inProgress.length > 0 &&
    dismissedRace !== race.id &&
    !isReminderOff(me.data.id, race.id);

  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-semibold">{t('teams.newHeading')}</h1>
      {isPending || ((raceFull || raceClosed) && !rolesKnown && !me.isError) ? (
        <QueryLoading />
      ) : isError ? (
        <QueryError onRetry={() => void refetch()} />
      ) : (
        <>
          <p className="font-semibold">{race.name}</p>
          {passes.available > 0 && <SuperBonusTicket available={passes.available} inUse={false} />}
          {full || closed ? (
            <Card>
              <p role="status">{t(full ? 'teams.raceFull' : 'teams.raceClosed')}</p>
            </Card>
          ) : (
            <Card>
              <div ref={formRef}>
                <CreateTeamForm
                  race={race}
                  onCreateStart={() => {
                    setDismissedRace(race.id);
                    setCreating(true);
                  }}
                  onCreateError={() => setCreating(false)}
                />
              </div>
            </Card>
          )}
          {showReminder && me.data ? (
            <InProgressTeamsDialog
              teams={inProgress}
              onStartNew={(dontRemind) => {
                if (dontRemind) setReminderOff(me.data.id, race.id);
                focusNameNext.current = true;
                setDismissedRace(race.id);
              }}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
