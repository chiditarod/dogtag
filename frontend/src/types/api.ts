/** Shared shapes returned by /api/v1. */

export interface PaymentRequirement {
  id: number;
  name: string;
  type: string;
  current_price_cents: number | null;
  next_tier: { price_cents: number; begins_at: string } | null;
}

export type RegistrationStatus = 'open' | 'full' | 'closed' | 'not_yet_open';

export interface Race {
  id: number;
  name: string;
  race_datetime: string;
  registration_open: string;
  registration_close: string;
  final_edits_close: string;
  /** IANA zone the race's dates are shown in, e.g. America/Chicago. */
  time_zone: string;
  open_for_registration: boolean;
  full: boolean;
  /** Server-decided group: open, full, closed (registration over) or not_yet_open. */
  registration_status: RegistrationStatus;
  /** The one race staff pinned as the headliner (shown first, with the countdown hero while not yet open). */
  featured: boolean;
  people_per_team: number;
  experience_labels: string[];
  jsonform: Record<string, unknown> | null;
  stripe_publishable_key: string | null;
  payment_requirements: PaymentRequirement[];
}

/** The viewer's Super Bonus Passes for one race (available or reserved, race still taking edits). */
export interface BonusPassSummary {
  race_id: number;
  available: number;
  reserved: { team_id: number; team_name: string }[];
}

export interface Person {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  experience: number | null;
  instagram: string | null;
  tiktok: string | null;
}

export interface ChecklistNextTier {
  price_cents: number;
  begins_at: string;
}

/** One payment requirement of the fee, e.g. a cart deposit or the race registration. */
export interface FeeItem {
  requirement_id: number;
  name: string;
  done: boolean;
  /** Current price; null once paid or before its first tier opens. */
  amount_due_cents: number | null;
  paid_cents: number;
  /** Upcoming price change; null once paid. */
  next_tier: ChecklistNextTier | null;
  /**
   * Paid, then refunded by staff. The requirement stays complete and this row keeps its paid_cents
   * (shown with a Refunded badge), but the fee's paid_cents total leaves it out.
   */
  refunded: boolean;
}

export interface Checklist {
  /** `done` means the roster is full and a captain is chosen. */
  racers: { filled: number; total: number; captain: boolean; done: boolean };
  questions: { required: boolean; done: boolean };
  fee: {
    done: boolean;
    amount_due_cents: number | null;
    /** Net of refunds (Team#money_paid_in_cents). */
    paid_cents: number;
    next_tier: ChecklistNextTier | null;
    requirement_id: number | null;
    items: FeeItem[];
  };
  finalized: boolean;
  remaining: number;
  team_number: number | null;
  classy_fundraising_url: string | null;
  /** The race has a Classy campaign, so a fundraising page will be created. */
  classy_expected: boolean;
  /** The race's confirmation text rendered to safe HTML, or null when it has none. */
  confirmation_html: string | null;
  /** The captain has not yet seen the completion confirmation. */
  show_confirmation: boolean;
}

/** What the server lets this viewer do on a team right now (time and capacity only; ownership is separate). */
export interface TeamAccess {
  edit_team: boolean;
  add_racers: boolean;
  edit_racers: boolean;
  set_captain: boolean;
  edit_questions: boolean;
  pay: boolean;
  /** Time and capacity allow deleting (ownership and `deletable` are separate). */
  delete_team: boolean;
}

export interface Team {
  id: number;
  name: string;
  description: string | null;
  experience: number | null;
  /** Not finalized and nothing paid, so it can still be deleted. */
  deletable: boolean;
  /** The racer (a person on this team) who is the captain; null until chosen. */
  captain_id: number | null;
  race: Race;
  people: Person[];
  checklist: Checklist;
  access: TeamAccess;
}
