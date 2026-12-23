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
              complete_routes: ::Cartographer::Route.where(complete: true).count,
              **active_plan_readiness
            }
          end

          private

          def active_plan_readiness
            active_ids = ::Cartographer::RoutePlan.active.select(:id)
            {
              active_plan_selected_routes: ::Cartographer::Route.where(route_plan_id: active_ids, selected: true).count,
              active_plan_assigned_teams: ::Cartographer::TeamAssignment.joins(:team).merge(::Team.all_finalized)
                                                                        .where(route_plan_id: active_ids).count,
              has_exports: ::Cartographer::Export.where(route_plan_id: active_ids)
                                                 .exists?(expires_at: Time.current..)
            }
          end
        end
      end
    end
  end
end
