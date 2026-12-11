import type { Race } from '@/types/api';

/**
 * The race that gets the big countdown hero: the one staff pinned as the headliner, while it
 * has not opened. Once it opens (or if it is closed, or nothing is pinned) the page shows the
 * ordinary race list. The server's `registration_status` decides, never the browser clock.
 */
export function heroRace(races: Race[]): Race | undefined {
  return races.find((race) => race.featured && race.registration_status === 'not_yet_open');
}

/**
 * The pinned race once it has opened (or is full or closed): it gets a full-width banner above the
 * list in place of its tile. While it has not opened, `heroRace` shows the countdown instead.
 */
export function bannerRace(races: Race[]): Race | undefined {
  return races.find((race) => race.featured && race.registration_status !== 'not_yet_open');
}
