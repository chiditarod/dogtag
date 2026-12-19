# frozen_string_literal: true

module Api
  module V1
    module Staff
      module Cartographer
        class StatsController < BaseController
          def show
            @stats = {
              locations: ::Cartographer::Location.count,
              ungeocoded_locations: ::Cartographer::Location.where(lat: nil)
                                                            .or(::Cartographer::Location.where(lng: nil)).count,
              legs: ::Cartographer::Leg.count,
              route_plans: ::Cartographer::RoutePlan.count,
              routes: ::Cartographer::Route.count,
              complete_routes: ::Cartographer::Route.where(complete: true).count
            }
          end
        end
      end
    end
  end
end
