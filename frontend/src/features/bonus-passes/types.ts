export type BonusPassState = 'available' | 'reserved' | 'used' | 'revoked';

export interface BonusPassPerson {
  id: number;
  name: string;
}

export interface StaffBonusPass {
  id: number;
  state: BonusPassState;
  note: string | null;
  granted_by: BonusPassPerson | null;
  created_at: string;
  team: { id: number; name: string } | null;
  reserved_at: string | null;
  used_at: string | null;
  revoked_at: string | null;
  revoked_by: BonusPassPerson | null;
}

export interface StaffBonusPassRace {
  race: { id: number; name: string; final_edits_close: string; time_zone: string };
  passes: StaffBonusPass[];
}

/** `GET /api/v1/staff/users/:user_id/bonus_passes`; the grant and revoke answers have the same shape. */
export interface StaffBonusPasses {
  can_edit: boolean;
  races: StaffBonusPassRace[];
}

export interface GrantBonusPasses {
  race_id: number;
  count: number;
  note: string;
}
