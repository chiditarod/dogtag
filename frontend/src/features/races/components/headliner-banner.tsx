import { useId } from 'react';
import { Link } from 'react-router-dom';
import { ChicagoStar } from '@/components/ui/chicago-star';
import { RacePass } from '@/features/bonus-passes/components/race-pass';
import { RaceStatus } from '@/features/races/components/race-status';
import { RaceTeams } from '@/features/races/components/race-teams';
import { formatDate, formatDeadline } from '@/lib/dates';
import { t } from '@/locales/en';
import type { Race, Team } from '@/types/api';

/**
 * The pinned race once it is past its countdown: a full-width navy block above the list in place
 * of its tile. Navy in both themes (the page is light or lake navy, so it ringed in dark mode);
 * it carries the viewer's teams in the race and the "who's registered" link like the tile does.
 */
export function HeadlinerBanner({ race, teams = [] }: { race: Race; teams?: Team[] }) {
  const nameId = useId();
  const hasTeam = teams.length > 0;
  return (
    <section
      aria-labelledby={nameId}
      className="space-y-4 rounded-2xl bg-[#12202f] px-5 py-7 text-[#e7eef5] dark:ring-1 dark:ring-flag sm:px-10 sm:py-9"
    >
      <div aria-hidden="true" className="flex gap-2.5">
        {[0, 1, 2, 3].map((i) => (
          <ChicagoStar key={i} filled className="h-6 w-6 !fill-[#ff7d8f] !stroke-[#ff7d8f]" />
        ))}
      </div>
      <h2
        id={nameId}
        className="font-display text-4xl font-bold leading-tight text-white [overflow-wrap:anywhere] sm:text-6xl"
      >
        {race.name}
      </h2>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <RaceStatus race={race} />
      </div>
      <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="text-lg font-semibold sm:text-xl">{formatDate(race.race_datetime, race.time_zone)}</p>
          <p className="text-sm text-[#c9d6e3]">
            {t('races.closes')} {formatDeadline(race.registration_close, race.time_zone)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 sm:flex-none sm:flex-nowrap">
          <Link
            to={`/races/${race.id}/registrations`}
            className="inline-flex min-h-11 items-center text-sm font-semibold text-[#8eb6ff] underline hover:no-underline"
          >
            {t('races.whoRegistered')}
          </Link>
          {race.registration_status === 'open' && (
            <Link
              to={`/races/${race.id}/teams/new`}
              className="inline-flex min-h-12 items-center justify-center rounded-md bg-star px-6 text-base font-semibold text-white hover:bg-starHover"
            >
              {hasTeam ? t('races.startAnother') : t('races.start')}
            </Link>
          )}
        </div>
      </div>
      <RacePass
        race={race}
        linkClassName="inline-flex min-h-11 items-center justify-center rounded-md bg-star px-4 py-2 text-sm font-semibold text-white hover:bg-starHover"
      />
      {hasTeam && (
        <div className="text-left">
          <RaceTeams teams={teams} onDark />
        </div>
      )}
    </section>
  );
}
