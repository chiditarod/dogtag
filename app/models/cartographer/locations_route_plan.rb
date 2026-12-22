# frozen_string_literal: true

module Cartographer
  class LocationsRoutePlan < ApplicationRecord
    belongs_to :location, class_name: "Cartographer::Location", inverse_of: :locations_route_plans
    belongs_to :route_plan, class_name: "Cartographer::RoutePlan", inverse_of: :locations_route_plans

    validates :location_id, uniqueness: { scope: :route_plan_id }
  end
end
