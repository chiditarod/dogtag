import { describe, expect, it } from 'vitest';
import { bucketLabel, paceSummary, pointLabel } from './pace';
import { raceProgress } from './test-fixtures';

const bucket = (start: string) => ({ start, end: start, created: 0, finalized: 0 });
const ZONE = 'America/Chicago';

describe('bucketLabel', () => {
  it('shows the clock time for an hour bucket', () => {
    expect(bucketLabel(bucket('2026-12-14T21:05:00Z'), 'hour', ZONE)).toBe('3:05 PM');
  });

  it('shows a lower-case hour for a day bucket, in the race zone', () => {
    expect(bucketLabel(bucket('2026-12-14T21:00:00Z'), 'day', ZONE)).toBe('3 pm');
    expect(bucketLabel(bucket('2026-12-14T21:00:00Z'), 'day', 'America/New_York')).toBe('4 pm');
  });

  it('shows the weekday for a week bucket and Today for the last one', () => {
    const { series } = raceProgress();
    expect(bucketLabel(series.week[0], 'week', ZONE)).toBe('Mon');
    expect(bucketLabel(series.week[6], 'week', ZONE, true)).toBe('Today');
  });
});

describe('pointLabel', () => {
  it('shows month and day, and Today for the last point', () => {
    expect(pointLabel('2026-12-07', false)).toBe('Dec 7');
    expect(pointLabel('2026-12-14', true)).toBe('Today');
  });
});

describe('paceSummary', () => {
  it('summarises a window', () => {
    expect(paceSummary(raceProgress(), 'day')).toBe('Last day: 3 created, 2 finalized.');
  });

  it('summarises since opening with the team limit', () => {
    expect(paceSummary(raceProgress({ max_teams: 150 }), 'since_opening')).toBe(
      'Since opening: 101 teams created, 48 finalized. Team limit 150.',
    );
  });

  it('leaves the limit out when the race has none', () => {
    expect(paceSummary(raceProgress({ max_teams: null }), 'since_opening')).toBe(
      'Since opening: 101 teams created, 48 finalized.',
    );
  });
});
