# frozen_string_literal: true

module Cartographer
  module RouteLegsPreloader
    module_function

    def call(route_ids)
      ids = Array(route_ids)
      return [{}, {}] if ids.empty?

      legs_by_route_id = {}
      location_ids = Set.new
      leg_rows = LegsRoute
                 .joins(:leg)
                 .where(route_id: ids)
                 .order(:route_id, :position)
                 .pluck(:route_id, "cartographer_legs.id", "cartographer_legs.start_id",
                        "cartographer_legs.finish_id", "cartographer_legs.distance")
      leg_rows.each do |route_id, leg_id, start_id, finish_id, distance|
        (legs_by_route_id[route_id] ||= []) << [leg_id, start_id, finish_id, distance.to_f]
        location_ids.add(start_id)
        location_ids.add(finish_id)
      end
      locations_by_id = Location.where(id: location_ids.to_a).pluck(:id, :name).to_h
      [legs_by_route_id, locations_by_id]
    end
  end
end
