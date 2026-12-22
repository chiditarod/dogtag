import type { PaceBucket, RaceProgress, StaffRace, StaffRaceSummary } from './api/types';

/** A short stand-in for the zone list the API sends. */
export const TIME_ZONES = ['America/Chicago', 'America/New_York', 'Europe/London'];

export function staffRaceSummary(overrides: Partial<StaffRaceSummary> = {}): StaffRaceSummary {
  return {
    id: 1,
    name: 'CHIditarod 2027',
    race_datetime: '2027-03-13T17:00:00Z',
    registration_open: '2026-12-07T18:00:00Z',
    registration_close: '2027-02-02T06:00:00Z',
    final_edits_close: '2027-03-02T06:00:00Z',
    time_zone: 'America/Chicago',
    max_teams: 100,
    registration_status: 'open',
    featured: false,
    setup_problems: [],
    over_limit_by: 0,
    teams: { finalized: 40, total: 52 },
    ...overrides,
  };
}

const { teams: _summaryTeams, ...summaryBase } = staffRaceSummary();

/** The full race as `GET /staff/races/:id` returns it (an operator's view: no delete). */
export function staffRace(overrides: Partial<StaffRace> = {}): StaffRace {
  return {
    ...summaryBase,
    people_per_team: 5,
    jsonform: JSON.stringify({
      schema: { type: 'object', properties: { a: { type: 'string' }, b: { type: 'string' } } },
      form: ['a', 'b'],
    }),
    classy_campaign_id: 12345,
    classy_default_goal: 1500,
    confirmation_text: 'See you at the start line.',
    confirmation_text_max_length: 5000,
    full: false,
    filter_field: ['racer-type'],
    experience_labels_text: 'New\nVeteran',
    money: { gross_cents: 710000, refunded_cents: 10000, net_cents: 700000 },
    teams: { finalized: 40, total: 52, registering: 12, newbie: 9 },
    racer_emails: ['ada@example.com', 'bo@example.com'],
    payment_requirements: [
      {
        id: 9,
        name: 'Registration Fee',
        type: 'PaymentRequirement',
        enabled: true,
        current_price_cents: 11500,
        tier_count: 3,
      },
    ],
    can_destroy: false,
    has_teams: true,
    has_print_logo: false,
    print_logo_url: null,
    ...overrides,
  };
}

const NOW = Date.parse('2026-12-14T21:05:00Z');

function buckets(count: number, ms: number, created: number[], finalized: number[]): PaceBucket[] {
  return Array.from({ length: count }, (_, i) => ({
    start: new Date(NOW - (count - i) * ms).toISOString(),
    end: new Date(NOW - (count - 1 - i) * ms).toISOString(),
    created: created[i] ?? 0,
    finalized: finalized[i] ?? 0,
  }));
}

/** Sample for `GET /staff/races/:id/progress`; the day, hour and week series sum to `recent`. */
export function raceProgress(overrides: Partial<RaceProgress> = {}): RaceProgress {
  const created = [52, 66, 75, 81, 89, 93, 96, 101];
  const finalized = [4, 15, 24, 31, 36, 42, 46, 48];
  return {
    now: new Date(NOW).toISOString(),
    time_zone: 'America/Chicago',
    max_teams: 150,
    closed: false,
    // The race fixture's registration_close (midnight Feb 2 in Chicago) reads as Feb 1.
    closes_on: '2027-02-01',
    totals: { created: 101, finalized: 48 },
    recent: {
      hour: { created: 1, finalized: 0 },
      day: { created: 3, finalized: 2 },
      week: { created: 49, finalized: 44 },
    },
    series: {
      hour: buckets(12, 5 * 60_000, [0, 0, 0, 1], []),
      day: buckets(24, 3_600_000, [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1], [
        0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
      ]),
      week: buckets(7, 86_400_000, [14, 9, 6, 5, 8, 4, 3], [11, 9, 7, 5, 6, 4, 2]),
      since_opening: created.map((c, i) => ({
        date: `2026-12-${String(7 + i).padStart(2, '0')}`,
        created: c,
        finalized: finalized[i],
      })),
    },
    ...overrides,
  };
}
