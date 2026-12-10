import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { QueryError, QueryLoading } from '@/components/ui/query-state';
import { useMe } from '@/features/auth/api/use-me';
import { useMyTeamsByRace } from '@/features/races/api/use-my-teams-by-race';
import { useRace } from '@/features/races/api/use-races';
import { CreateTeamForm } from '@/features/teams/components/create-team-form';
import { InProgressTeamsDialog } from '@/features/teams/components/in-progress-teams-dialog';
import { isReminderOff, setReminderOff } from '@/features/teams/new-team-reminder';
import { t } from '@/locales/en';

export function NewTeamRoute() {
  const { raceId } = useParams();
  const { data: race, isPending, isError, refetch } = useRace(raceId);
  const me = useMe();
  const teamsByRace = useMyTeamsByRace();
  const [dismissed, setDismissed] = useState(false);

  const inProgress = race
    ? (teamsByRace.get(race.id) ?? []).filter((team) => !team.checklist.finalized)
    : [];
  const showReminder =
    race !== undefined &&
    me.data !== undefined &&
    inProgress.length > 0 &&
    !dismissed &&
    !isReminderOff(me.data.id, race.id);

  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-semibold">{t('teams.newHeading')}</h1>
      {isPending ? (
        <QueryLoading />
      ) : isError ? (
        <QueryError onRetry={() => void refetch()} />
      ) : (
        <>
          <p className="font-semibold">{race.name}</p>
          <Card>
            <CreateTeamForm race={race} />
          </Card>
          {showReminder && me.data ? (
            <InProgressTeamsDialog
              teams={inProgress}
              onStartNew={(dontRemind) => {
                if (dontRemind) setReminderOff(me.data.id, race.id);
                setDismissed(true);
              }}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
