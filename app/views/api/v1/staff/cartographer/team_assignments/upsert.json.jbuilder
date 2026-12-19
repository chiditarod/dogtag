# frozen_string_literal: true

json.team do
  json.partial! "api/v1/staff/cartographer/team_assignments/team", team: @team, route: @route
end
