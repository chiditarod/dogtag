# frozen_string_literal: true

json.id route_plan.id
json.race_id route_plan.race_id
json.race_name route_plan.race.name
json.name route_plan.name
json.active route_plan.active
json.num_stops route_plan.num_stops
json.max_teams route_plan.max_teams
json.people_per_team route_plan.people_per_team
json.min_total_distance route_plan.min_total_distance
json.max_total_distance route_plan.max_total_distance
json.min_leg_distance route_plan.min_leg_distance
json.max_leg_distance route_plan.max_leg_distance
json.start_id route_plan.start_id
json.finish_id route_plan.finish_id
json.distance_unit route_plan.distance_unit
json.extra_timecards route_plan.extra_timecards
json.checkin_card_content route_plan.checkin_card_content
json.blank_checkin_cards route_plan.blank_checkin_cards
json.location_ids @location_ids_by_plan.fetch(route_plan.id, [])
json.route_count @route_counts.fetch(route_plan.id, 0)
json.complete_route_count @complete_counts.fetch(route_plan.id, 0)
json.selected_route_count @selected_counts.fetch(route_plan.id, 0)
json.assigned_team_count @assigned_team_counts.fetch(route_plan.id, 0)
plan_logo_updated_at = @plan_logo_versions[route_plan.id]
race_logo_updated_at = @race_logo_versions[route_plan.race_id]
has_plan_logo = !plan_logo_updated_at.nil?
has_race_logo = !race_logo_updated_at.nil?
race_logo_url = Cartographer::LogoActions.versioned_url(
  "/api/v1/staff/cartographer/races/#{route_plan.race_id}/logo", race_logo_updated_at
)
plan_logo_url = Cartographer::LogoActions.versioned_url(
  "/api/v1/staff/cartographer/route_plans/#{route_plan.id}/logo", plan_logo_updated_at
)
json.has_plan_logo has_plan_logo
json.has_race_logo has_race_logo
json.race_logo_url race_logo_url
json.has_logo(has_plan_logo || has_race_logo)
json.logo_url(has_plan_logo ? plan_logo_url : race_logo_url)
json.created_at route_plan.created_at&.iso8601
json.updated_at route_plan.updated_at&.iso8601

if @include_details
  json.start do
    json.id route_plan.start.id
    json.name route_plan.start.name
  end
  json.finish do
    json.id route_plan.finish.id
    json.name route_plan.finish.name
  end
  json.locations @locations do |location|
    json.id location.id
    json.name location.name
    json.street_address location.street_address
    json.geocoded location.geocoded?
    json.max_capacity location.max_capacity
    json.ideal_capacity location.ideal_capacity
  end
  json.leg_count @leg_count
end
