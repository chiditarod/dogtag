import { createTourStorage } from '@/features/tour/storage';
import type { TourStop } from '@/features/tour/stops';
import { t } from '@/locales/en';

/** Seen state of the Cartographer tour: `dogtag:tour:cartographer:v1:<user id>`; honors `dogtag:tour:off`. */
export const cartographerTourStorage = createTourStorage('cartographer');

export type CartographerTourStopId =
  | 'cartographer-workflow'
  | 'cartographer-next-step'
  | 'cartographer-stats'
  | 'cartographer-races';

const STOPS: [CartographerTourStopId, 'workflow' | 'nextStep' | 'stats' | 'races'][] = [
  ['cartographer-workflow', 'workflow'],
  ['cartographer-next-step', 'nextStep'],
  ['cartographer-stats', 'stats'],
  ['cartographer-races', 'races'],
];

/** The Dashboard's four stops, in page order; each targets `[data-tour="<id>"]`. */
export function cartographerTourStops(): TourStop<CartographerTourStopId>[] {
  return STOPS.map(([id, key]) => ({
    id,
    title: t(`staff.cartographer.tour.${key}.title`),
    body: t(`staff.cartographer.tour.${key}.body`),
  }));
}

export const workflowCollapsedKey = (userId: number) =>
  `dogtag:cartographer:workflow-collapsed:v1:${userId}`;

/** False (expanded) when nothing is stored or storage is blocked. */
export function readWorkflowCollapsed(userId: number): boolean {
  try {
    return localStorage.getItem(workflowCollapsedKey(userId)) === '1';
  } catch {
    return false;
  }
}

/** Stores the choice; swallows storage errors (the choice then lasts only for this page). */
export function writeWorkflowCollapsed(userId: number, collapsed: boolean): void {
  try {
    if (collapsed) localStorage.setItem(workflowCollapsedKey(userId), '1');
    else localStorage.removeItem(workflowCollapsedKey(userId));
  } catch {
    // Blocked site data.
  }
}
