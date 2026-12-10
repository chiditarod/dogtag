import { describe, expect, it } from 'vitest';
import { buildRace } from '@/test/fixtures';
import { HERO_POLL_MS, racesRefetchInterval } from './use-races';

describe('racesRefetchInterval', () => {
  it('polls while the headliner countdown is showing, so a slow browser clock cannot hide the open race', () => {
    const races = [buildRace({ featured: true, registration_status: 'not_yet_open' })];
    expect(racesRefetchInterval(races)).toBe(HERO_POLL_MS);
  });

  it('does not poll once the headliner is open, or with no headliner, or before the first response', () => {
    expect(racesRefetchInterval([buildRace({ featured: true, registration_status: 'open' })])).toBe(false);
    expect(racesRefetchInterval([buildRace({ registration_status: 'not_yet_open' })])).toBe(false);
    expect(racesRefetchInterval(undefined)).toBe(false);
  });

  it('polls slowly enough to be cheap during a launch rush', () => {
    expect(HERO_POLL_MS).toBeGreaterThanOrEqual(30_000);
  });
});
