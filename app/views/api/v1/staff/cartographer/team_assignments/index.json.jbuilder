# frozen_string_literal: true

json.summary @summary
json.teams @teams do |team|
  route = @routes_by_id[@route_id_by_team_id[team.id]]
  json.partial! "api/v1/staff/cartographer/team_assignments/team", team: team, route: route
end
json.routes @routes do |route|
  json.id route.id
  json.name route.name
  json.selected route.selected
  json.complete route.complete
  json.assigned_count @assigned_counts.fetch(route.id, 0)
end
