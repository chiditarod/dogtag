# frozen_string_literal: true

module Api
  module V1
    module Staff
      module Cartographer
        class OperationsController < BaseController
          def geocode
            ids = if params[:location_ids].present?
                    Array(params[:location_ids]).map(&:to_i).uniq
                  else
                    ::Cartographer::Location.where(lat: nil).or(::Cartographer::Location.where(lng: nil)).pluck(:id)
                  end

            if ids.empty?
              return render_errors("No locations need geocoding", status: :unprocessable_entity, code: "no_locations")
            end

            result = ::Cartographer::EnqueueJob.call(
              worker_class: Workers::Cartographer::GeocodeLocations,
              job_type: "geocode_locations",
              user: current_user,
              payload: { "location_ids" => ids },
              metadata: { "location_count" => ids.size }
            )
            render_enqueue_result(result)
          end

          def generate_legs
            route_plan, ids = resolve_leg_target
            if ids.size < 2
              return render_errors(
                "At least 2 locations are required to generate legs",
                status: :unprocessable_entity,
                code: "insufficient_locations"
              )
            end

            payload = { "location_ids" => ids }
            payload["route_plan_id"] = route_plan.id if route_plan
            if !Rails.env.production? && params[:mock].present?
              payload["mock"] = if route_plan
                                  {
                                    "min" => route_plan.min_leg_distance_m.to_i,
                                    "max" => route_plan.max_leg_distance_m.to_i
                                  }
                                else
                                  true
                                end
            end

            result = ::Cartographer::EnqueueJob.call(
              worker_class: Workers::Cartographer::GenerateLegs,
              job_type: "generate_legs",
              user: current_user,
              route_plan: route_plan,
              payload: payload,
              metadata: { "location_count" => ids.size }
            )
            render_enqueue_result(result)
          end

          private

          def resolve_leg_target
            if params[:route_plan_id].present?
              plan = ::Cartographer::RoutePlan.find(params[:route_plan_id])
              [plan, plan.location_ids]
            elsif params.key?(:location_ids)
              requested = Array(params[:location_ids]).map(&:to_i).uniq
              [nil, ::Cartographer::Location.where(id: requested).pluck(:id)]
            else
              [nil, ::Cartographer::Location.pluck(:id)]
            end
          end
        end
      end
    end
  end
end
