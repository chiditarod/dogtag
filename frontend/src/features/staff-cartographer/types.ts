export type CartographerJobStatus = 'pending' | 'running' | 'completed' | 'failed';

export interface CartographerStats {
  locations: number;
  ungeocoded_locations: number;
  legs: number;
  route_plans: number;
  routes: number;
  complete_routes: number;
  /** Selected routes across active route plans. Absent in older payloads. */
  active_plan_selected_routes?: number;
  /** Team assignments across active route plans. Absent in older payloads. */
  active_plan_assigned_teams?: number;
  /** True when any active route plan has a stored export. */
  has_exports?: boolean;
}

export interface CartographerRace {
  id: number;
  name: string;
  race_datetime: string | null;
  max_teams: number | null;
  people_per_team: number | null;
  team_count: number;
  finalized_team_count: number;
  route_plan_count: number;
  active_route_plan_id: number | null;
  active_plan_name?: string | null;
  active_plan_complete_routes?: number;
  active_plan_selected_routes?: number;
  active_plan_assigned_teams?: number;
  has_exports?: boolean;
  has_logo?: boolean;
  logo_url?: string | null;
}

export interface CartographerLocationPlanUsage {
  id: number;
  name: string;
  race_name: string;
  active: boolean;
}

export interface CartographerLocation {
  id: number;
  name: string;
  street_address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  country: string | null;
  lat: number | null;
  lng: number | null;
  max_capacity: number;
  ideal_capacity: number;
  full_address: string;
  geocoded: boolean;
  images_version?: number | null;
  map_image_url?: string | null;
  street_view_image_url?: string | null;
  /** Location show only (never index). */
  used_in_route_plans?: CartographerLocationPlanUsage[];
  /** Location show only (never index). */
  leg_count?: number;
  created_at: string | null;
  updated_at: string | null;
}

export interface CartographerLocationInput {
  name: string;
  street_address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  country: string | null;
  lat: number | null;
  lng: number | null;
  max_capacity: number;
  ideal_capacity: number;
}

export interface GeocodeResult {
  formatted_address: string;
  name: string | null;
  street_address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  country: string | null;
  lat: number | null;
  lng: number | null;
}

export interface CartographerJob {
  id: number;
  route_plan_id: number | null;
  job_type: string;
  status: CartographerJobStatus;
  progress: number;
  total: number;
  percent_complete: number;
  message: string | null;
  metadata: Record<string, unknown>;
  started_at: string | null;
  finished_at: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export type DistanceUnit = 'mi' | 'km';

export interface CartographerLocationRef {
  id: number;
  name: string;
}

export interface CartographerPlanLocation extends CartographerLocationRef {
  street_address: string | null;
  geocoded: boolean;
  max_capacity?: number;
  ideal_capacity?: number;
}

export interface CartographerRoutePlan {
  id: number;
  race_id: number;
  race_name: string;
  name: string;
  active: boolean;
  num_stops: number;
  max_teams: number | null;
  people_per_team: number | null;
  min_total_distance: number;
  max_total_distance: number;
  min_leg_distance: number;
  max_leg_distance: number;
  start_id: number;
  finish_id: number;
  distance_unit: DistanceUnit;
  extra_timecards: number;
  checkin_card_content: string | null;
  blank_checkin_cards: number;
  location_ids: number[];
  route_count: number;
  complete_route_count: number;
  selected_route_count: number;
  assigned_team_count?: number;
  has_logo: boolean;
  logo_url: string | null;
  has_plan_logo?: boolean;
  has_race_logo?: boolean;
  race_logo_url?: string | null;
  created_at: string | null;
  updated_at: string | null;
  start?: CartographerLocationRef;
  finish?: CartographerLocationRef;
  locations?: CartographerPlanLocation[];
  leg_count?: number;
}

export interface CartographerRoutePlanInput {
  race_id?: number;
  name: string;
  num_stops: number;
  min_total_distance: number;
  max_total_distance: number;
  min_leg_distance: number;
  max_leg_distance: number;
  start_id: number;
  finish_id: number;
  distance_unit: DistanceUnit;
  extra_timecards: number;
  blank_checkin_cards: number;
  checkin_card_content: string | null;
  location_ids: number[];
}

export interface CartographerLeg {
  id: number;
  start: CartographerLocationRef;
  finish: CartographerLocationRef;
  distance: number;
  created_at: string | null;
}

export interface CartographerRouteLegDistance {
  distance: number;
  distance_display: string;
}

export interface CartographerRouteLegEndpoint extends CartographerLocationRef {
  lat: number | null;
  lng: number | null;
  geocoded?: boolean;
  map_image_url?: string | null;
  street_view_image_url?: string | null;
}

export interface CartographerRouteLeg {
  id: number;
  start: CartographerRouteLegEndpoint;
  finish: CartographerRouteLegEndpoint;
  distance: number;
  distance_display: string;
}

export interface CartographerRouteSummary {
  id: number;
  route_plan_id: number;
  name: string | null;
  complete: boolean;
  custom: boolean;
  selected: boolean;
  rarity_score: number | null;
  notes: string | null;
  distance: number;
  distance_unit: DistanceUnit;
  leg_count: number;
  target_leg_count: number;
  created_at: string | null;
  location_sequence: CartographerLocationRef[];
  leg_distances: CartographerRouteLegDistance[];
}

export interface CartographerRouteDetail extends CartographerRouteSummary {
  legs: CartographerRouteLeg[];
  map_image_url: string;
}

export interface CartographerLogoResponse {
  has_logo: boolean;
  filename: string;
  content_type: string;
  byte_size: number;
}

export interface CartographerTeamBuddyRef {
  team_id: number;
  name: string;
  mutual?: boolean;
}

export interface CartographerBoardTeam {
  id: number;
  name: string;
  library_name: string;
  assigned_team_number: number | null;
  bib_number: number | null;
  display_number: number | null;
  finalized: boolean;
  route_id: number | null;
  route_name: string | null;
  collaborating: boolean | null;
  new_team: boolean | null;
  other_buddies: string | null;
  buddies?: CartographerTeamBuddyRef[];
  named_by?: CartographerTeamBuddyRef[];
  split_buddy_ids?: number[];
  filter_values?: Record<string, string>;
}

export interface CartographerBoardRoute {
  id: number;
  name: string | null;
  notes: string | null;
  selected: boolean;
  complete: boolean;
  custom: boolean;
  assigned_count: number;
  rookie_count: number;
  /** Teams the route can take (smallest ideal capacity along it); null when unknown. */
  estimated_capacity?: number | null;
  distance: number;
  distance_unit: DistanceUnit;
  location_sequence: CartographerLocationRef[];
}

export interface CartographerTeamAssignmentsSummary {
  total_teams: number;
  finalized_teams: number;
  unfinalized_teams: number;
  assigned_teams: number;
  unassigned_finalized_teams: number;
  assigned_unfinalized_teams: number;
  rookie_teams: number;
  split_buddy_teams: number;
}

export interface CartographerTeamAssignmentsResponse {
  summary: CartographerTeamAssignmentsSummary;
  filter_fields: string[];
  teams: CartographerBoardTeam[];
  routes: CartographerBoardRoute[];
}

export type CartographerExportType = 'route_pdf' | 'timecard_pdf' | 'checkin_card_pdf';

export interface CartographerExport {
  id: number;
  route_plan_id: number;
  job_id: number | null;
  export_type: CartographerExportType;
  filename: string;
  content_type: string;
  byte_size: number;
  download_url: string;
  expires_at: string | null;
  created_at: string | null;
}
