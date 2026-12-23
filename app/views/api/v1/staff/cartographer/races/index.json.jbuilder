# frozen_string_literal: true

json.races @races do |race|
  json.id race.id
  json.name race.name
  json.race_datetime race.race_datetime&.iso8601
  json.max_teams race.max_teams
  json.people_per_team race.people_per_team
  json.team_count @team_counts.fetch(race.id, 0)
  json.finalized_team_count @finalized_counts.fetch(race.id, 0)
  json.route_plan_count @plan_counts.fetch(race.id, 0)
  active_plan_id = @active_plan_ids[race.id]
  json.active_route_plan_id active_plan_id
  json.active_plan_name @active_plan_names[race.id]
  json.active_plan_complete_routes active_plan_id ? @active_plan_complete_routes.fetch(active_plan_id, 0) : 0
  json.active_plan_selected_routes active_plan_id ? @active_plan_selected_routes.fetch(active_plan_id, 0) : 0
  json.active_plan_assigned_teams active_plan_id ? @active_plan_assigned_teams.fetch(active_plan_id, 0) : 0
  json.has_exports @active_plan_export_ids.include?(active_plan_id)
  logo_updated_at = @race_logo_versions[race.id]
  json.has_logo !logo_updated_at.nil?
  logo_path = "/api/v1/staff/cartographer/races/#{race.id}/logo"
  json.logo_url Cartographer::LogoActions.versioned_url(logo_path, logo_updated_at)
end
