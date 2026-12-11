import { useMe } from '@/features/auth/api/use-me';
import type { Race } from '@/types/api';

export interface MyBonusPasses {
  available: number;
  reservedTeamIds: number[];
}

/** The viewer's passes for one race, from `/me`. Zeros while loading or logged out. */
export function useMyBonusPasses(raceId: number | undefined): MyBonusPasses {
  const { data } = useMe();
  const entry = data?.bonus_passes?.find((pass) => pass.race_id === raceId);
  return {
    available: entry?.available ?? 0,
    reservedTeamIds: entry?.reserved.map((team) => team.team_id) ?? [],
  };
}

/** A pass opens a full or closed race (never one that has not opened) until final edits close. */
export function canStartWithPass(race: Race, available: number, now = Date.now()): boolean {
  return (
    available > 0 &&
    (race.registration_status === 'full' || race.registration_status === 'closed') &&
    now < Date.parse(race.final_edits_close)
  );
}
