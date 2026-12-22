# frozen_string_literal: true

module Cartographer
  class TeamAssignment < ApplicationRecord
    belongs_to :route_plan, class_name: "Cartographer::RoutePlan", inverse_of: :team_assignments
    belongs_to :team, inverse_of: :cartographer_team_assignments
    belongs_to :route, class_name: "Cartographer::Route", inverse_of: :team_assignments

    validates :team_id, uniqueness: { scope: :route_plan_id }
    validate :route_belongs_to_route_plan
    validate :team_belongs_to_route_plan_race

    private

    def route_belongs_to_route_plan
      return if route_id.blank? || route_plan_id.blank? || route.nil?

      errors.add(:route, "must belong to the same route plan") unless route.route_plan_id == route_plan_id
    end

    def team_belongs_to_route_plan_race
      return if team_id.blank? || route_plan_id.blank? || team.nil? || route_plan.nil?

      errors.add(:team, "must belong to the route plan's race") unless team.race_id == route_plan.race_id
    end
  end
end
