/** A completed payment that still holds money (paid, or a refund queued); it blocks an admin team delete. */
export type UnrefundedPayment = {
  amount_cents: number;
  fee_name: string;
  paid_at: string;
  status: 'paid' | 'refunding';
  /** An SPA path without the `/register` basename, e.g. `/staff/payments?race_id=1&team_id=2&status=all`. */
  payments_path: string;
};

export type RegistrationStaffInfo = {
  assigned_team_number: number | null;
  payments_paid: number;
  payments_total: number;
  updated_at: string;
  new_team: boolean | null;
  unrefunded_payments: UnrefundedPayment[];
  /** Every payment row the team has, history included: what an admin delete sends as `reviewed`. */
  payment_rows: number;
  finalized: boolean;
  racers: number;
};

export type RegistrationRow = {
  id: number;
  name: string;
  description: string | null;
  mine: boolean;
  can_show: boolean;
  deletable: boolean;
  percent_complete: number;
  experience_label: string;
  racer_years: number;
  answers: Record<string, string | null>;
  created_at: string;
  staff: RegistrationStaffInfo | null;
};

export type EmailLists = { owners: string[]; racers: string[] };

export type RegistrationsResponse = {
  race: {
    id: number;
    name: string;
    time_zone: string;
    max_teams: number;
    finalized_count: number;
    full: boolean;
    open_for_registration: boolean;
  };
  filter_fields: { key: string; label: string }[];
  /**
   * `can_force_destroy`: admins only, who may delete several teams at once (payments refunded first).
   * `delete_limit`: the most teams one such delete takes (the server's cap).
   */
  viewer: { staff: boolean; can_email: boolean; can_force_destroy: boolean; delete_limit: number };
  finalized: RegistrationRow[];
  registering: RegistrationRow[];
  emails: { to: string; finalized: EmailLists; registering: EmailLists } | null;
};

export type RegistrationsTab = 'registered' | 'registering';

export type DeleteTeamsVariables = {
  teamIds: number[];
  /** Team id to the payment row count the admin reviewed; the server refuses if it changed since. */
  reviewed: Record<string, number>;
  /** The canonical `DELETE N TEAMS` (`DELETE 1 TEAM` for one). */
  confirmation: string;
};

export type DeletedTeam = { id: number; name: string };

export type DeleteTeamsResponse = { deleted: DeletedTeam[] };

/** One per team refused for holding money, from a `teams_have_unrefunded_payments` refusal. */
export type BlockedTeam = { id: number; payments_path: string };
