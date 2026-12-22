# frozen_string_literal: true

module Cartographer
  module StopSequences
    module_function

    # Returns { route_id => [stop_1_id, ..., stop_k_id] } for complete routes in one query.
    # By default excludes custom routes (used by RouteRanker and RouteBalancer).
    def for(route_plan, include_custom: false)
      num_stops = route_plan.num_stops
      return {} if !include_custom && num_stops.zero?

      route_filter = { route_plan_id: route_plan.id, complete: true }
      route_filter[:custom] = false unless include_custom

      rows = Cartographer::LegsRoute
             .joins(:leg, :route)
             .where(cartographer_routes: route_filter)
             .order(:route_id, :position)
             .pluck(:route_id, "cartographer_legs.finish_id")

      grouped = Hash.new { |hash, key| hash[key] = [] }
      rows.each { |route_id, finish_id| grouped[route_id] << finish_id }

      return grouped.transform_values { |ids| ids[0...-1] || [] } if include_custom

      grouped.transform_values { |ids| ids.first(num_stops) }
    end
  end
end
