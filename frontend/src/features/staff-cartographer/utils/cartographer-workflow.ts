import type { CartographerRace, CartographerStats } from '../types';

const BASE = '/staff/cartographer';

/**
 * The race the Dashboard plans for: the earliest race still to come, else the
 * first race with an active plan, else the first race listed.
 */
export function primaryRace(
  races: CartographerRace[],
  now: Date = new Date(),
): CartographerRace | null {
  const upcoming = races
    .filter((race) => race.race_datetime && new Date(race.race_datetime).getTime() >= now.getTime())
    .sort((a, b) => new Date(a.race_datetime!).getTime() - new Date(b.race_datetime!).getTime());
  return upcoming[0] ?? races.find((race) => race.active_route_plan_id) ?? races[0] ?? null;
}

export const planPath = (planId: number) => `${BASE}/plans/${planId}`;
export const planRoutesPath = (planId: number) => `${planPath(planId)}?tab=routes`;
export const planExportsPath = (planId: number) => `${planPath(planId)}?tab=exports`;
export const teamBoardPath = (planId: number) => `${planPath(planId)}/teams`;
export const locationsPath = `${BASE}/locations`;
export const plansPath = `${BASE}/plans`;
export const racePlansPath = (raceId: number) => `${plansPath}?race_id=${raceId}`;
export const newPlanPath = (raceId: number) => `${plansPath}/new?race_id=${raceId}`;

export type WorkflowStageId = 'venues' | 'routes' | 'teams' | 'print';

export interface WorkflowStage {
  id: WorkflowStageId;
  done: boolean;
  to: string;
}

/** Readiness numbers for the race's active plan, falling back to the totals over every active plan. */
export function activePlanNumbers(stats: CartographerStats | undefined, race: CartographerRace | null) {
  return {
    complete: race ? (race.active_plan_complete_routes ?? 0) : (stats?.complete_routes ?? 0),
    selected: race ? (race.active_plan_selected_routes ?? 0) : (stats?.active_plan_selected_routes ?? 0),
    assigned: race ? (race.active_plan_assigned_teams ?? 0) : (stats?.active_plan_assigned_teams ?? 0),
    finalized: race?.finalized_team_count ?? 0,
    hasExports: race ? !!race.has_exports : !!stats?.has_exports,
  };
}

/** The four stars: done flags from live numbers, links to each stage's workspace. */
export function workflowStages(
  stats: CartographerStats | undefined,
  race: CartographerRace | null,
): WorkflowStage[] {
  const planId = race?.active_route_plan_id ?? null;
  const n = activePlanNumbers(stats, race);
  const locations = stats?.locations ?? 0;
  return [
    {
      id: 'venues',
      done: locations > 0 && (stats?.ungeocoded_locations ?? 0) === 0,
      to: locationsPath,
    },
    { id: 'routes', done: n.selected > 0, to: planId ? planRoutesPath(planId) : plansPath },
    {
      id: 'teams',
      done: n.assigned > 0 && n.assigned >= n.finalized,
      to: planId ? teamBoardPath(planId) : plansPath,
    },
    { id: 'print', done: n.hasExports, to: planId ? planExportsPath(planId) : plansPath },
  ];
}

export type NextStepKind =
  | 'addVenues'
  | 'geocode'
  | 'noRace'
  | 'createPlan'
  | 'activatePlan'
  | 'generateRoutes'
  | 'selectRoutes'
  | 'assignTeams'
  | 'printPackets'
  | 'ready';

export interface NextStep {
  kind: NextStepKind;
  /** Absent for `geocode`, which runs a job instead of navigating. */
  to?: string;
  vars: Record<string, string | number>;
}

/** The highest-leverage action for the primary race, in workflow order. */
export function nextStep(stats: CartographerStats | undefined, race: CartographerRace | null): NextStep {
  const locations = stats?.locations ?? 0;
  const ungeocoded = stats?.ungeocoded_locations ?? 0;
  if (locations === 0) return { kind: 'addVenues', to: `${locationsPath}/new`, vars: {} };
  if (ungeocoded > 0) return { kind: 'geocode', vars: { count: ungeocoded } };
  if (!race) return { kind: 'noRace', to: '/staff/races', vars: {} };

  const planId = race.active_route_plan_id;
  if (!planId) {
    return race.route_plan_count > 0
      ? { kind: 'activatePlan', to: racePlansPath(race.id), vars: { race: race.name } }
      : { kind: 'createPlan', to: newPlanPath(race.id), vars: { race: race.name } };
  }

  const plan = race.active_plan_name ?? race.name;
  const n = activePlanNumbers(stats, race);
  if (n.complete === 0) return { kind: 'generateRoutes', to: planRoutesPath(planId), vars: { plan } };
  if (n.selected === 0) {
    return { kind: 'selectRoutes', to: planRoutesPath(planId), vars: { plan, count: n.complete } };
  }
  if (n.assigned === 0 || n.assigned < n.finalized) {
    return {
      kind: 'assignTeams',
      to: teamBoardPath(planId),
      vars: { assigned: n.assigned, finalized: n.finalized },
    };
  }
  if (!n.hasExports) return { kind: 'printPackets', to: planExportsPath(planId), vars: { plan } };
  return { kind: 'ready', to: planPath(planId), vars: { plan } };
}
