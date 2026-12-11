import { describe, expect, it } from 'vitest';
import { buildRace } from '@/test/fixtures';
import { HERO_FAR_POLL_MS, HERO_POLL_MS, racesRefetchInterval } from './use-races';

describe('racesRefetchInterval', () => {
  const now = Date.parse('2026-12-01T12:00:00Z');
  const MINUTE = 60_000;
  const heroOpeningIn = (ms: number) => [
    buildRace({ featured: true, registration_status: 'not_yet_open', registration_open: new Date(now + ms).toISOString() }),
  ];

  it('polls every 30 seconds from 15 minutes before the opening, so a slow browser clock cannot hide the open race', () => {
    expect(racesRefetchInterval(heroOpeningIn(10 * MINUTE), now)).toBe(HERO_POLL_MS);
    // Past the browser's zero, the server has not opened it yet.
    expect(racesRefetchInterval(heroOpeningIn(-5 * MINUTE), now)).toBe(HERO_POLL_MS);
  });

  it('polls rarely further out, timed to start the 30-second polling on time', () => {
    expect(racesRefetchInterval(heroOpeningIn(3 * 24 * 60 * MINUTE), now)).toBe(HERO_FAR_POLL_MS);
    expect(racesRefetchInterval(heroOpeningIn(20 * MINUTE), now)).toBe(5 * MINUTE);
    // Never more often than every 30 seconds, even just before the window.
    expect(racesRefetchInterval(heroOpeningIn(15 * MINUTE + 10_000), now)).toBe(HERO_POLL_MS);
  });

  it('does not poll once the headliner is open, or with no headliner, or before the first response', () => {
    expect(racesRefetchInterval([buildRace({ featured: true, registration_status: 'open' })], now)).toBe(false);
    expect(racesRefetchInterval([buildRace({ registration_status: 'not_yet_open' })], now)).toBe(false);
    expect(racesRefetchInterval(undefined, now)).toBe(false);
  });
});
