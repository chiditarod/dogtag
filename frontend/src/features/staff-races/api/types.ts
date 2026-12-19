import type { RegistrationStatus } from '@/types/api';

/** One race in the staff list (`GET /staff/races`), also the base of the full race. */
export interface StaffRaceSummary {
  id: number;
  name: string;
  /** ISO moments; show them in `time_zone`. */
  race_datetime: string;
  registration_open: string;
  registration_close: string;
  final_edits_close: string;
  /** IANA zone the race's dates are read and shown in. */
  time_zone: string;
  max_teams: number | null;
  registration_status: RegistrationStatus;
  /** The one race pinned as the headliner (shown first, with the countdown hero until it opens). */
  featured: boolean;
  setup_problems: string[];
  /** Finalized teams beyond `max_teams` (staff can let teams in past the limit). */
  over_limit_by: number;
  /** Counts of teams (the list has no `registering`; the full race adds it). */
  teams: { finalized: number; total: number };
}

export interface StaffRacePaymentRequirement {
  id: number;
  name: string;
  type: string;
  /** False while no tier is active, which is also when `current_price_cents` is null. */
  enabled: boolean;
  current_price_cents: number | null;
  tier_count: number;
}

export interface RaceMoney {
  gross_cents: number;
  refunded_cents: number;
  net_cents: number;
}

/** The full race (`GET /staff/races/:id`, and the body of create and update). */
export interface StaffRace extends Omit<StaffRaceSummary, 'teams'> {
  people_per_team: number | null;
  /** The questions as stored text (a JSON string), not a parsed object. */
  jsonform: string | null;
  classy_campaign_id: number | null;
  classy_default_goal: number | null;
  confirmation_text: string | null;
  confirmation_text_max_length: number;
  full: boolean;
  filter_field: string[];
  /** One label per line. */
  experience_labels_text: string;
  money: RaceMoney;
  /** `newbie`: finalized teams flagged as new teams (first-time racers or staff override). */
  teams: { finalized: number; total: number; registering: number; newbie: number };
  /** Distinct emails of racers on finalized teams. */
  racer_emails: string[];
  payment_requirements: StaffRacePaymentRequirement[];
  can_destroy: boolean;
  has_teams: boolean;
  has_print_logo?: boolean;
  print_logo_url?: string | null;
}

/** `GET /staff/races/:id`, and the body of create and update. */
export interface StaffRaceResponse {
  race: StaffRace;
  /** The IANA zones the time zone select offers. */
  time_zones: string[];
}

/** The blank form's starting values (`GET /staff/races/new`); dates and most fields are empty. */
export type StaffRaceDefaults = Pick<
  StaffRace,
  | 'featured'
  | 'time_zone'
  | 'people_per_team'
  | 'experience_labels_text'
  | 'jsonform'
  | 'filter_field'
  | 'classy_campaign_id'
  | 'classy_default_goal'
  | 'confirmation_text'
  | 'confirmation_text_max_length'
  | 'max_teams'
> & {
  name: string | null;
  registration_open: string | null;
  registration_close: string | null;
  final_edits_close: string | null;
  race_datetime: string | null;
};

export interface NewStaffRaceResponse {
  race: StaffRaceDefaults;
  time_zones: string[];
}

/**
 * The body of `POST /staff/races` and `PUT /staff/races/:id` (sent as `{ race }`). Dates are wall-clock
 * strings (`2026-12-07T12:00`) read in `time_zone`; when the zone of a saved race changes, send every date.
 * Fields left out are left unchanged.
 */
export interface RacePayload {
  name?: string;
  time_zone?: string;
  max_teams?: number | null;
  people_per_team?: number | null;
  jsonform?: string | null;
  experience_labels_text?: string;
  classy_campaign_id?: number | null;
  classy_default_goal?: number | null;
  confirmation_text?: string | null;
  /** Pinning a race unpins the current headliner. */
  featured?: boolean;
  registration_open?: string;
  registration_close?: string;
  final_edits_close?: string;
  race_datetime?: string;
  filter_field?: string[];
}

export type PacePeriod = 'hour' | 'day' | 'week' | 'since_opening';

export interface PaceCounts {
  created: number;
  finalized: number;
}

/** A trailing window bucket; `start` and `end` are ISO 8601 UTC. */
export interface PaceBucket extends PaceCounts {
  start: string;
  end: string;
}

/** A cumulative count at the end of one calendar day (`YYYY-MM-DD`) in the race's zone. */
export interface PacePoint extends PaceCounts {
  date: string;
}

/** `GET /staff/races/:id/progress` (`progress`). */
export interface RaceProgress {
  now: string;
  time_zone: string;
  max_teams: number | null;
  /** Registration has closed: the card opens on the full run. */
  closed: boolean;
  /** The race-zone day (`YYYY-MM-DD`) registration closes or closed, for the chart's marker. */
  closes_on: string | null;
  totals: PaceCounts;
  recent: Record<'hour' | 'day' | 'week', PaceCounts>;
  series: {
    hour: PaceBucket[];
    day: PaceBucket[];
    week: PaceBucket[];
    since_opening: PacePoint[];
  };
}
