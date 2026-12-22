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
  json.active_route_plan_id @active_plan_ids[race.id]
end
