import { useMyTeamsByRace } from '@/features/races/api/use-my-teams-by-race';
import { useRaces } from '@/features/races/api/use-races';
import { HeadlinerBanner } from '@/features/races/components/headliner-banner';
import { HeadlinerHero } from '@/features/races/components/headliner-hero';
import { RaceList } from '@/features/races/components/race-list';
import { RegistrationIntro } from '@/features/races/components/registration-intro';
import { bannerRace, heroRace } from '@/features/races/utils';
import { t } from '@/locales/en';

export function RacesRoute() {
  const { data } = useRaces();
  const teamsByRace = useMyTeamsByRace();
  const hero = data ? heroRace(data) : undefined;
  const banner = data && !hero ? bannerRace(data) : undefined;
  const featured = hero ?? banner;
  // With the headliner the only race, the list heading would head an empty column.
  const showList = !featured || data!.length > 1;

  return (
    <div className="mx-auto max-w-xl space-y-4 lg:max-w-none lg:space-y-6">
      {hero && <HeadlinerHero race={hero} teams={teamsByRace.get(hero.id) ?? []} />}
      {banner && <HeadlinerBanner race={banner} teams={teamsByRace.get(banner.id) ?? []} />}
      <div
        className={
          showList
            ? 'space-y-4 lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start lg:gap-8 lg:space-y-0'
            : undefined
        }
      >
        <RegistrationIntro />
        {showList && (
          <div className="space-y-4">
            <h1 className="font-display text-2xl font-semibold">{t(featured ? 'races.otherHeading' : 'races.heading')}</h1>
            <RaceList />
          </div>
        )}
      </div>
    </div>
  );
}
