# frozen_string_literal: true

json.summary @summary
json.filter_fields @filter_fields
json.teams @teams do |team|
  route = @routes_by_id[@route_id_by_team_id[team.id]]
  json.partial! "api/v1/staff/cartographer/team_assignments/team", team: team, route: route
end
json.routes @routes do |route|
  raw_legs = @legs_by_route_id.fetch(route.id, [])
  stops_data = raw_legs.empty? ? [] : [raw_legs.first[1], *raw_legs.pluck(2)]
  meters = raw_legs.sum { |entry| entry[3] }
  total_distance = Cartographer::Distances.m_to_unit(meters, @route_plan.distance_unit).round(2)

  json.id route.id
  json.name route.name
  json.notes route.notes
  json.selected route.selected
  json.complete route.complete
  json.custom route.custom
  json.assigned_count @assigned_counts.fetch(route.id, 0)
  json.rookie_count @rookie_counts.fetch(route.id, 0)
  json.estimated_capacity @route_capacities[route.id]
  json.distance total_distance
  json.distance_unit @route_plan.distance_unit
  json.location_sequence stops_data do |stop_id|
    json.id stop_id
    json.name @locations_by_id[stop_id]
  end
end
