import type { t } from '@/locales/en';

export type StaffNavItem = { to: string; labelKey: Parameters<typeof t>[0]; roles: string[] };

/** The one place staff nav items and the roles that see them live, in display order. */
export const STAFF_NAV: StaffNavItem[] = [
  { to: '/staff/races', labelKey: 'staff.nav.races', roles: ['admin', 'operator'] },
  { to: '/staff/users', labelKey: 'staff.nav.users', roles: ['admin', 'operator', 'refunder'] },
  { to: '/staff/emails', labelKey: 'staff.nav.emails', roles: ['admin', 'operator'] },
  { to: '/staff/payments', labelKey: 'staff.nav.payments', roles: ['admin', 'operator', 'refunder'] },
  { to: '/staff/cartographer', labelKey: 'staff.nav.cartographer', roles: ['admin', 'cartographer'] },
];

/** Items a user with these roles may see. The server stays the real gate. */
export function staffNavItems(roles: string[]): StaffNavItem[] {
  return STAFF_NAV.filter((item) => item.roles.some((role) => roles.includes(role)));
}

/** The roles allowed at a staff page, from its nav item, so a deep link is guarded by the same list the nav uses. */
export function rolesFor(to: string): string[] {
  return STAFF_NAV.find((item) => item.to === to)?.roles ?? [];
}

const RACES_PATH = '/staff/races';
const PAYMENTS_PATH = '/staff/payments';

/** Where `/staff` lands: Races, else Payments, else the first nav item the user can open. */
export function staffLandingPath(roles: string[]): string {
  const items = staffNavItems(roles);
  if (items.some((item) => item.to === RACES_PATH)) return RACES_PATH;
  if (items.some((item) => item.to === PAYMENTS_PATH)) return PAYMENTS_PATH;
  return items[0]?.to ?? PAYMENTS_PATH;
}
