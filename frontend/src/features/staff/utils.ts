import type { User } from '@/features/auth/api/use-me';

export const STAFF_ROLES = ['admin', 'refunder', 'operator', 'cartographer'] as const;
/** Roles allowed to query `GET /api/v1/staff/teams/:id` and view the Staff card on team pages. */
export const TEAM_STAFF_ROLES = ['admin', 'refunder', 'operator'] as const;
/** Roles allowed to access Cartographer route planning. */
export const CARTOGRAPHER_ROLES = ['admin', 'cartographer'] as const;

/** Any staff role (shows the Staff nav and opens `/staff/*`). The server stays the real gate. */
export function isStaff(user: User | undefined): boolean {
  return !!user?.roles?.some((role) => (STAFF_ROLES as readonly string[]).includes(role));
}

/** Staff roles with team-inspection access (`Api::V1::Staff::TeamsController`). */
export function isTeamStaff(user: User | undefined): boolean {
  return !!user?.roles?.some((role) => (TEAM_STAFF_ROLES as readonly string[]).includes(role));
}

/** Staff roles with Cartographer route-planning access. */
export function isCartographer(user: User | undefined): boolean {
  return !!user?.roles?.some((role) => (CARTOGRAPHER_ROLES as readonly string[]).includes(role));
}
