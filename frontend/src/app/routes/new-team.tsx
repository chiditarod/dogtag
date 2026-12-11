import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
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
  const raceFull = race?.registration_status === 'full';
  const rolesKnown = me.data !== undefined;
  const staffMayCreate = !!me.data?.roles?.some((role) => rolesFor('/staff/races').includes(role));
  const full = raceFull && !staffMayCreate;
  const showReminder =
    race !== undefined &&
    me.data !== undefined &&
    !full &&
    inProgress.length > 0 &&
    dismissedRace !== race.id &&
    !isReminderOff(me.data.id, race.id);

  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-semibold">{t('teams.newHeading')}</h1>
      {isPending || (raceFull && !rolesKnown && !me.isError) ? (
        <QueryLoading />
      ) : isError ? (
        <QueryError onRetry={() => void refetch()} />
      ) : (
        <>
          <p className="font-semibold">{race.name}</p>
          {full ? (
            <Card>
              <p role="status">{t('teams.raceFull')}</p>
            </Card>
          ) : (
            <Card>
              <div ref={formRef}>
                <CreateTeamForm race={race} onCreateStart={() => setDismissedRace(race.id)} />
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
