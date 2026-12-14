import { Link } from 'react-router-dom';
import { RacePass } from '@/features/bonus-passes/components/race-pass';
import { Card } from '@/components/ui/card';
import { QueryError, QueryLoading } from '@/components/ui/query-state';
import { useMyTeamsByRace } from '@/features/races/api/use-my-teams-by-race';
import { useRaces } from '@/features/races/api/use-races';
import { RaceStatus } from '@/features/races/components/race-status';
import { RaceTeams } from '@/features/races/components/race-teams';
import { bannerRace, heroRace } from '@/features/races/utils';
import { formatDate, formatDeadline } from '@/lib/dates';
import { t } from '@/locales/en';

export function RaceList() {
  const { data, isPending, isError, refetch } = useRaces();
  const teamsByRace = useMyTeamsByRace();

  if (isPending) return <QueryLoading />;
  if (isError) return <QueryError onRetry={() => void refetch()} />;
  if (data.length === 0) return <p>{t('races.empty')}</p>;

  // The headliner has its own block above this list (the countdown hero until it opens, then the
  // banner), with the race's teams. The route hides the list when nothing is left.
  const hero = heroRace(data) ?? bannerRace(data);
  const listed = data.filter((race) => race !== hero);
  if (listed.length === 0) return null;

  return (
    <ul className="space-y-4">
      {listed.map((race) => {
        const myTeams = teamsByRace.get(race.id) ?? [];
        const hasTeam = myTeams.length > 0;
        return (
          <li key={race.id}>
            <Card className="space-y-2">
              <h2 className="font-display text-xl font-semibold">{race.name}</h2>
              <p>{formatDate(race.race_datetime, race.time_zone)}</p>
              <p className="text-sm">
                {t('races.closes')}{' '}
                {formatDeadline(race.registration_close, race.time_zone)}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <RaceStatus race={race} />
              </div>
              {hasTeam && <RaceTeams teams={myTeams} />}
              <RacePass
                race={race}
                linkClassName="inline-flex min-h-11 items-center justify-center rounded-md bg-star px-4 py-2 text-sm font-semibold text-white hover:bg-starHover"
              />
              {race.registration_status === 'open' && (
                <Link
                  to={`/races/${race.id}/teams/new`}
                  className={`inline-flex min-h-11 items-center justify-center rounded-md px-4 py-2 text-sm font-semibold ${
                    hasTeam
                      ? 'border border-link text-link hover:bg-flag/20'
                      : 'bg-star text-white hover:bg-starHover'
                  }`}
                >
                  {hasTeam ? t('races.startAnother') : t('races.start')}
                </Link>
              )}
              {race.registration_status !== 'not_yet_open' && (
                <div>
                  <Link
                    to={`/races/${race.id}/registrations`}
                    className="inline-flex min-h-11 items-center text-sm font-semibold text-link hover:underline"
                  >
                    {t('races.whoRegistered')}
                  </Link>
                </div>
              )}
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
