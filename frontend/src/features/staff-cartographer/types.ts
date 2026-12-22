export type CartographerJobStatus = 'pending' | 'running' | 'completed' | 'failed';

export interface CartographerStats {
  locations: number;
  ungeocoded_locations: number;
  legs: number;
  route_plans: number;
  routes: number;
  complete_routes: number;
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
