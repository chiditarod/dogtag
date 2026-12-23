import type {
  CartographerBoardRoute,
  CartographerBoardTeam,
  CartographerExport,
  CartographerJob,
  CartographerLeg,
  CartographerLocation,
  CartographerRace,
  CartographerRouteDetail,
  CartographerRoutePlan,
  CartographerRouteSummary,
  CartographerStats,
  CartographerTeamAssignmentsResponse,
} from './types';

export function makeStats(overrides: Partial<CartographerStats> = {}): CartographerStats {
  return {
    locations: 4,
    ungeocoded_locations: 1,
    legs: 6,
    route_plans: 2,
    routes: 10,
    complete_routes: 8,
    active_plan_selected_routes: 0,
    active_plan_assigned_teams: 0,
    has_exports: false,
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
    active_plan_name: 'Main Plan',
    active_plan_complete_routes: 8,
    active_plan_selected_routes: 0,
    active_plan_assigned_teams: 0,
    has_exports: false,
    has_logo: false,
    logo_url: null,
    ...overrides,
  };
}

export function makeLocation(overrides: Partial<CartographerLocation> = {}): CartographerLocation {
  const id = overrides.id ?? 1;
  const geocoded = overrides.geocoded ?? true;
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
    images_version: 1766102400,
    map_image_url: geocoded
      ? `/api/v1/staff/cartographer/locations/${id}/map_image?v=1766102400`
      : null,
    street_view_image_url: geocoded
      ? `/api/v1/staff/cartographer/locations/${id}/street_view_image?v=1766102400`
      : null,
    used_in_route_plans: [],
    leg_count: 0,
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

export function makeRoutePlan(
  overrides: Partial<CartographerRoutePlan> = {},
): CartographerRoutePlan {
  return {
    id: 10,
    race_id: 1,
    race_name: 'CHIditarod XXII',
    name: 'Main Plan',
    active: false,
    num_stops: 2,
    max_teams: 150,
    people_per_team: 5,
    min_total_distance: 2,
    max_total_distance: 6,
    min_leg_distance: 0.2,
    max_leg_distance: 2,
    start_id: 1,
    finish_id: 4,
    distance_unit: 'mi',
    extra_timecards: 2,
    checkin_card_content: 'Bring dog food.',
    blank_checkin_cards: 5,
    location_ids: [1, 2, 3, 4],
    route_count: 2,
    complete_route_count: 2,
    selected_route_count: 1,
    assigned_team_count: 0,
    has_logo: false,
    logo_url: null,
    has_plan_logo: false,
    has_race_logo: false,
    race_logo_url: null,
    created_at: '2026-12-19T00:00:00Z',
    updated_at: '2026-12-19T00:00:00Z',
    start: { id: 1, name: 'Cobra Lounge' },
    finish: { id: 4, name: 'Empty Bottle' },
    locations: [
      { id: 1, name: 'Cobra Lounge', street_address: '235 N Ashland', geocoded: true, max_capacity: 400, ideal_capacity: 250 },
      { id: 2, name: 'Five Star Bar', street_address: '1424 W Chicago', geocoded: true, max_capacity: 400, ideal_capacity: 250 },
      { id: 3, name: 'Phyllis Musical Inn', street_address: '1800 W Division', geocoded: true, max_capacity: 400, ideal_capacity: 250 },
      { id: 4, name: 'Empty Bottle', street_address: '1035 N Western', geocoded: true, max_capacity: 400, ideal_capacity: 250 },
    ],
    leg_count: 12,
    ...overrides,
  };
}

export function makeLeg(overrides: Partial<CartographerLeg> = {}): CartographerLeg {
  return {
    id: 100,
    start: { id: 1, name: 'Cobra Lounge' },
    finish: { id: 2, name: 'Five Star Bar' },
    distance: 1609.34,
    created_at: '2026-12-19T00:00:00Z',
    ...overrides,
  };
}

export function makeRouteSummary(
  overrides: Partial<CartographerRouteSummary> = {},
): CartographerRouteSummary {
  return {
    id: 50,
    route_plan_id: 10,
    name: 'Alpha Route',
    complete: true,
    custom: false,
    selected: false,
    rarity_score: 0.75,
    notes: null,
    distance: 3.1,
    distance_unit: 'mi',
    leg_count: 3,
    target_leg_count: 3,
    created_at: '2026-12-19T00:00:00Z',
    location_sequence: [
      { id: 1, name: 'Cobra Lounge' },
      { id: 2, name: 'Five Star Bar' },
      { id: 3, name: 'Phyllis Musical Inn' },
      { id: 4, name: 'Empty Bottle' },
    ],
    leg_distances: [
      { distance: 1609, distance_display: '1.00 mi' },
      { distance: 1770, distance_display: '1.10 mi' },
      { distance: 1609, distance_display: '1.00 mi' },
    ],
    ...overrides,
  };
}

function legEndpoint(id: number, name: string, lat: number, lng: number) {
  return {
    id,
    name,
    lat,
    lng,
    geocoded: true,
    map_image_url: `/api/v1/staff/cartographer/locations/${id}/map_image?v=1766102400`,
    street_view_image_url: `/api/v1/staff/cartographer/locations/${id}/street_view_image?v=1766102400`,
  };
}

export function makeRouteDetail(
  overrides: Partial<CartographerRouteDetail> = {},
): CartographerRouteDetail {
  return {
    ...makeRouteSummary(),
    legs: [
      {
        id: 1,
        start: legEndpoint(1, 'Cobra Lounge', 41.88, -87.66),
        finish: legEndpoint(2, 'Five Star Bar', 41.89, -87.66),
        distance: 1609,
        distance_display: '1.00 mi',
      },
      {
        id: 2,
        start: legEndpoint(2, 'Five Star Bar', 41.89, -87.66),
        finish: legEndpoint(3, 'Phyllis Musical Inn', 41.9, -87.67),
        distance: 1770,
        distance_display: '1.10 mi',
      },
      {
        id: 3,
        start: legEndpoint(3, 'Phyllis Musical Inn', 41.9, -87.67),
        finish: legEndpoint(4, 'Empty Bottle', 41.9, -87.68),
        distance: 1609,
        distance_display: '1.00 mi',
      },
    ],
    map_image_url: '/api/v1/staff/cartographer/route_plans/10/routes/50/map_image',
    ...overrides,
  };
}

export function makeBoardTeam(
  overrides: Partial<CartographerBoardTeam> = {},
): CartographerBoardTeam {
  return {
    id: 1,
    name: 'Alpha Dogs',
    library_name: 'Alpha Dogs',
    assigned_team_number: 10,
    bib_number: null,
    display_number: 10,
    finalized: true,
    route_id: null,
    route_name: null,
    collaborating: null,
    new_team: null,
    other_buddies: null,
    buddies: [],
    named_by: [],
    split_buddy_ids: [],
    filter_values: {},
    ...overrides,
  };
}

export function makeBoardRoute(
  overrides: Partial<CartographerBoardRoute> = {},
): CartographerBoardRoute {
  return {
    id: 50,
    name: 'North Loop',
    notes: null,
    selected: true,
    complete: true,
    custom: false,
    assigned_count: 0,
    rookie_count: 0,
    estimated_capacity: 250,
    distance: 3.1,
    distance_unit: 'mi',
    location_sequence: [
      { id: 1, name: 'Cobra Lounge' },
      { id: 2, name: 'Five Star Bar' },
      { id: 4, name: 'Empty Bottle' },
    ],
    ...overrides,
  };
}

export function makeTeamAssignmentsResponse(
  overrides: Partial<CartographerTeamAssignmentsResponse> = {},
): CartographerTeamAssignmentsResponse {
  return {
    summary: {
      total_teams: 2,
      finalized_teams: 2,
      unfinalized_teams: 0,
      assigned_teams: 0,
      unassigned_finalized_teams: 2,
      assigned_unfinalized_teams: 0,
      rookie_teams: 0,
      split_buddy_teams: 0,
    },
    filter_fields: [],
    teams: [makeBoardTeam({ id: 1, name: 'Alpha Dogs' }), makeBoardTeam({ id: 2, name: 'Beta Pack', assigned_team_number: 11, display_number: 11 })],
    routes: [makeBoardRoute({ id: 50, name: 'North Loop' }), makeBoardRoute({ id: 51, name: 'South Loop' })],
    ...overrides,
  };
}

export function makeExport(overrides: Partial<CartographerExport> = {}): CartographerExport {
  return {
    id: 21,
    route_plan_id: 10,
    job_id: 7,
    export_type: 'route_pdf',
    filename: 'route-plan-10-routes.pdf',
    content_type: 'application/pdf',
    byte_size: 4096,
    download_url: '/api/v1/staff/cartographer/exports/21/download',
    expires_at: '2026-12-20T00:00:00Z',
    created_at: '2026-12-19T20:00:00Z',
    ...overrides,
  };
}
