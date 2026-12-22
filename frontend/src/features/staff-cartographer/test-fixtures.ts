import type { CartographerJob, CartographerLocation, CartographerRace, CartographerStats } from './types';

export function makeStats(overrides: Partial<CartographerStats> = {}): CartographerStats {
  return {
    locations: 4,
    ungeocoded_locations: 1,
    legs: 6,
    route_plans: 2,
    routes: 10,
    complete_routes: 8,
    ...overrides,
  };
}

export function makeRace(overrides: Partial<CartographerRace> = {}): CartographerRace {
  return {
    id: 1,
    name: 'CHIditarod XXII',
    race_datetime: '2027-03-06T12:00:00Z',
    max_teams: 150,
    people_per_team: 5,
    team_count: 120,
    finalized_team_count: 95,
    route_plan_count: 2,
    active_route_plan_id: 10,
    ...overrides,
  };
}

export function makeLocation(overrides: Partial<CartographerLocation> = {}): CartographerLocation {
  return {
    id: 1,
    name: 'Cobra Lounge',
    street_address: '235 N Ashland Ave',
    city: 'Chicago',
    state: 'IL',
    zip: '60607',
    country: 'USA',
    lat: 41.8863,
    lng: -87.6668,
    max_capacity: 400,
    ideal_capacity: 250,
    full_address: '235 N Ashland Ave Chicago IL 60607',
    geocoded: true,
    created_at: '2026-12-19T00:00:00Z',
    updated_at: '2026-12-19T00:00:00Z',
    ...overrides,
  };
}

export function makeJob(overrides: Partial<CartographerJob> = {}): CartographerJob {
  return {
    id: 7,
    route_plan_id: null,
    job_type: 'geocode_locations',
    status: 'running',
    progress: 1,
    total: 2,
    percent_complete: 50,
    message: 'Geocoding Cobra Lounge',
    metadata: {},
    started_at: '2026-12-19T12:00:00Z',
    finished_at: null,
    created_at: '2026-12-19T12:00:00Z',
    updated_at: '2026-12-19T12:00:00Z',
    ...overrides,
  };
}
