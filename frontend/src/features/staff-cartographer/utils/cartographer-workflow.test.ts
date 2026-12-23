import { describe, expect, it } from 'vitest';
import { makeRace, makeStats } from '../test-fixtures';
import { nextStep, primaryRace, workflowStages } from './cartographer-workflow';

const NOW = new Date('2027-01-01T00:00:00Z');

describe('primaryRace', () => {
  it('picks the earliest upcoming race', () => {
    const races = [
      makeRace({ id: 1, race_datetime: '2026-03-01T12:00:00Z' }),
      makeRace({ id: 2, race_datetime: '2028-03-01T12:00:00Z' }),
      makeRace({ id: 3, race_datetime: '2027-03-01T12:00:00Z' }),
    ];
    expect(primaryRace(races, NOW)?.id).toBe(3);
  });

  it('falls back to the first race with an active plan, then the first race', () => {
    const past = [
      makeRace({ id: 1, race_datetime: '2025-03-01T12:00:00Z', active_route_plan_id: null }),
      makeRace({ id: 2, race_datetime: null, active_route_plan_id: 22 }),
    ];
    expect(primaryRace(past, NOW)?.id).toBe(2);
    expect(primaryRace([makeRace({ id: 5, race_datetime: null, active_route_plan_id: null })], NOW)?.id).toBe(5);
    expect(primaryRace([], NOW)).toBeNull();
  });
});

describe('workflowStages', () => {
  it('links to the active plan workspaces and fills stars from live numbers', () => {
    const stages = workflowStages(
      makeStats({ locations: 4, ungeocoded_locations: 0 }),
      makeRace({
        active_route_plan_id: 10,
        active_plan_selected_routes: 3,
        active_plan_assigned_teams: 95,
        finalized_team_count: 95,
        has_exports: true,
      }),
    );
    expect(stages.map((s) => [s.id, s.done, s.to])).toEqual([
      ['venues', true, '/staff/cartographer/locations'],
      ['routes', true, '/staff/cartographer/plans/10?tab=routes'],
      ['teams', true, '/staff/cartographer/plans/10/teams'],
      ['print', true, '/staff/cartographer/plans/10?tab=exports'],
    ]);
  });

  it('links to the plans list without an active plan and uses stats without a race', () => {
    const stages = workflowStages(
      makeStats({ ungeocoded_locations: 2, active_plan_selected_routes: 1, has_exports: false }),
      null,
    );
    expect(stages.map((s) => [s.done, s.to])).toEqual([
      [false, '/staff/cartographer/locations'],
      [true, '/staff/cartographer/plans'],
      [false, '/staff/cartographer/plans'],
      [false, '/staff/cartographer/plans'],
    ]);
  });

  it('leaves Teams undone while finalized teams are unplaced', () => {
    const stages = workflowStages(
      makeStats(),
      makeRace({ active_plan_assigned_teams: 10, finalized_team_count: 95 }),
    );
    expect(stages[2].done).toBe(false);
  });
});

describe('nextStep', () => {
  const ready = makeStats({ locations: 4, ungeocoded_locations: 0 });

  it.each([
    ['addVenues', makeStats({ locations: 0, ungeocoded_locations: 0 }), makeRace(), '/staff/cartographer/locations/new'],
    ['geocode', makeStats({ ungeocoded_locations: 2 }), makeRace(), undefined],
    ['noRace', ready, null, '/staff/races'],
    ['createPlan', ready, makeRace({ active_route_plan_id: null, route_plan_count: 0 }), '/staff/cartographer/plans/new?race_id=1'],
    ['activatePlan', ready, makeRace({ active_route_plan_id: null, route_plan_count: 2 }), '/staff/cartographer/plans?race_id=1'],
    ['generateRoutes', ready, makeRace({ active_plan_complete_routes: 0 }), '/staff/cartographer/plans/10?tab=routes'],
    ['selectRoutes', ready, makeRace({ active_plan_selected_routes: 0 }), '/staff/cartographer/plans/10?tab=routes'],
    ['assignTeams', ready, makeRace({ active_plan_selected_routes: 5, active_plan_assigned_teams: 3 }), '/staff/cartographer/plans/10/teams'],
    ['printPackets', ready, makeRace({ active_plan_selected_routes: 5, active_plan_assigned_teams: 95 }), '/staff/cartographer/plans/10?tab=exports'],
    ['ready', ready, makeRace({ active_plan_selected_routes: 5, active_plan_assigned_teams: 95, has_exports: true }), '/staff/cartographer/plans/10'],
  ] as const)('%s', (kind, stats, race, to) => {
    const step = nextStep(stats, race);
    expect(step.kind).toBe(kind);
    expect(step.to).toBe(to);
  });

  it('asks to assign teams while none are placed even with no finalized teams', () => {
    expect(
      nextStep(ready, makeRace({ active_plan_selected_routes: 5, active_plan_assigned_teams: 0, finalized_team_count: 0 })).kind,
    ).toBe('assignTeams');
  });
});
