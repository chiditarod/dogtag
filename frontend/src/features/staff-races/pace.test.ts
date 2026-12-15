import { describe, expect, it } from 'vitest';
import { bucketDetail, bucketLabel, paceRows, paceSummary, pointLabel, zoneDate } from './pace';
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
    // Each bucket is named for the day it ends on: the oldest ends Tue 3:05 pm, so the axis never skips Sunday.
    expect(series.week.map((b, i) => bucketLabel(b, 'week', ZONE, i === 6))).toEqual([
      'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Today',
    ]);
    expect(bucketLabel(series.week[6], 'week', ZONE, true)).toBe('Today');
  });
});

describe('bucketDetail', () => {
  it('gives the exact range of a day and week bucket and the time of an hour bucket', () => {
    const b = { start: '2026-12-14T20:05:00Z', end: '2026-12-14T21:05:00Z', created: 0, finalized: 0 };
    expect(bucketDetail(b, 'hour', ZONE)).toBe('2:05 PM');
    expect(bucketDetail(b, 'day', ZONE)).toBe('2:05 PM\u20133:05 PM');
    const week = { ...b, start: '2026-12-13T21:05:00Z' };
    expect(bucketDetail(week, 'week', ZONE)).toBe('Sun 3 PM\u2013Mon 3 PM');
  });
});

describe('zoneDate', () => {
  it('reads the calendar day in the zone', () => {
    expect(zoneDate('2026-12-15T03:00:00Z', ZONE)).toBe('2026-12-14');
    expect(zoneDate('2026-12-15T03:00:00Z', 'Europe/London')).toBe('2026-12-15');
  });
});

describe('paceRows', () => {
  it('labels only the point for the race-zone day of now as Today', () => {
    const rows = paceRows(raceProgress(), 'since_opening');
    expect(rows.at(-1)?.label).toBe('Today');
    expect(rows[0].label).toBe('Dec 7');
  });

  it('does not call the last point of a finished race Today', () => {
    const base = raceProgress();
    const rows = paceRows({ ...base, now: '2027-03-20T18:00:00Z' }, 'since_opening');
    expect(rows.at(-1)?.label).toBe('Dec 14');
    expect(rows.some((r) => r.label === 'Today')).toBe(false);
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
