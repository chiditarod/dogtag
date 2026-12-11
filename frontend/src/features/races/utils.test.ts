import { describe, expect, it } from 'vitest';
import { buildRace } from '@/test/fixtures';
import { heroRace } from './utils';

describe('heroRace', () => {
  it('is the featured race while it has not opened', () => {
    const headliner = buildRace({ id: 2, featured: true, registration_status: 'not_yet_open' });
    const races = [buildRace({ id: 1 }), headliner];
    expect(heroRace(races)).toBe(headliner);
  });

  it.each(['open', 'waitlist', 'closed'] as const)('is nothing once the featured race is %s', (status) => {
    expect(heroRace([buildRace({ featured: true, registration_status: status })])).toBeUndefined();
  });

  it('is nothing when no race is featured, even if one has not opened', () => {
    expect(heroRace([buildRace({ registration_status: 'not_yet_open' })])).toBeUndefined();
  });

  it('is nothing for an empty list', () => {
    expect(heroRace([])).toBeUndefined();
  });
});
