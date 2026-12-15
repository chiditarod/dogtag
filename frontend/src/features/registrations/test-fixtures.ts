import type { RegistrationRow, RegistrationStaffInfo, RegistrationsResponse, UnrefundedPayment } from './types';

export function staffInfo(overrides: Partial<RegistrationStaffInfo> = {}): RegistrationStaffInfo {
  return {
    assigned_team_number: 7,
    payments_paid: 2,
    payments_total: 2,
    updated_at: '2026-01-08T15:00:00Z',
    new_team: null,
    unrefunded_payments: [],
    payment_rows: 0,
    finalized: true,
    racers: 5,
    ...overrides,
  };
}

export function unrefunded(teamId: number, overrides: Partial<UnrefundedPayment> = {}): UnrefundedPayment {
  return {
    amount_cents: 7500,
    fee_name: 'Race Registration',
    paid_at: '2026-12-08T15:00:00Z',
    status: 'paid',
    payments_path: `/staff/payments?race_id=7&team_id=${teamId}&status=all`,
    ...overrides,
  };
}

export function registrationRow(overrides: Partial<RegistrationRow> = {}): RegistrationRow {
  return {
    id: 1,
    name: 'Doge Sled',
    description: null,
    mine: false,
    can_show: true,
    deletable: false,
    percent_complete: 100,
    experience_label: 'Twice',
    racer_years: 14,
    answers: {},
    created_at: '2026-01-07T15:00:00Z',
    staff: staffInfo(),
    ...overrides,
  };
}

export function registrationsResponse(overrides: Partial<RegistrationsResponse> = {}): RegistrationsResponse {
  return {
    race: {
      id: 7,
      name: 'CHIditarod 2027',
      time_zone: 'America/Chicago',
      max_teams: 150,
      finalized_count: 2,
      full: false,
      open_for_registration: true,
    },
    filter_fields: [],
    viewer: { staff: true, can_email: false, can_force_destroy: true, delete_limit: 50 },
    finalized: [],
    registering: [],
    emails: null,
    ...overrides,
  };
}
