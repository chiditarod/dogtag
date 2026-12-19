import type { CartographerRouteSummary } from '../types';

export function buildPositionUsage(
  routes: CartographerRouteSummary[],
): Map<number, Map<number, number>> {
  const positionUsage = new Map<number, Map<number, number>>();
  for (const route of routes) {
    const seq = route.location_sequence;
    // Skip start (0) and finish (length - 1); count intermediate checkpoints only.
    for (let i = 1; i < seq.length - 1; i += 1) {
      const loc = seq[i];
      const existing = positionUsage.get(loc.id) ?? new Map<number, number>();
      existing.set(i, (existing.get(i) ?? 0) + 1);
      positionUsage.set(loc.id, existing);
    }
  }
  return positionUsage;
}

export function buildColBounds(
  positionUsage: Map<number, Map<number, number>>,
  numStops: number,
): Map<number, { min: number; max: number }> {
  const bounds = new Map<number, { min: number; max: number }>();
  for (let cp = 1; cp <= numStops; cp += 1) {
    let min = Infinity;
    let max = -Infinity;
    for (const locMap of positionUsage.values()) {
      const count = locMap.get(cp) ?? 0;
      if (count < min) min = count;
      if (count > max) max = count;
    }
    bounds.set(cp, {
      min: min === Infinity ? 0 : min,
      max: max === -Infinity ? 0 : max,
    });
  }
  return bounds;
}

const HEAT_CLASSES = [
  'bg-sky-50 text-sky-950 dark:bg-sky-950/60 dark:text-sky-100',
  'bg-sky-100 text-sky-950 dark:bg-sky-900/60 dark:text-sky-100',
  'bg-sky-200 text-sky-950 dark:bg-sky-800/70 dark:text-sky-50',
  'bg-sky-300 text-sky-950 dark:bg-sky-700/80 dark:text-white',
  'bg-sky-400 text-white dark:bg-sky-600/90 dark:text-white',
] as const;

export function heatCellClass(count: number, min: number, max: number): string {
  if (count === 0) return 'bg-flag/20 text-navy/60';
  if (min === max) return HEAT_CLASSES[2];
  const ratio = Math.min(1, Math.max(0, (count - min) / (max - min)));
  const index = Math.min(HEAT_CLASSES.length - 1, Math.floor(ratio * HEAT_CLASSES.length));
  return HEAT_CLASSES[index];
}
