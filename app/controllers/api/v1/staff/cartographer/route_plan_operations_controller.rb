# frozen_string_literal: true

module Api
  module V1
    module Staff
      module Cartographer
        class RoutePlanOperationsController < BaseController
          MAX_AUTO_SELECT_COUNT = 200

          before_action :load_route_plan

          def generate_routes
            result = ::Cartographer::EnqueueJob.call(
              worker_class: Workers::Cartographer::GenerateRoutes,
              job_type: "generate_routes",
              user: current_user,
              route_plan: @route_plan,
              payload: { "route_plan_id" => @route_plan.id },
              metadata: { "route_plan_id" => @route_plan.id }
            )
            render_enqueue_result(result)
          end

          def rank_routes
            result = ::Cartographer::EnqueueJob.call(
              worker_class: Workers::Cartographer::RankRoutes,
              job_type: "rank_routes",
              user: current_user,
              route_plan: @route_plan,
              payload: { "route_plan_id" => @route_plan.id },
              metadata: { "route_plan_id" => @route_plan.id }
            )
            render_enqueue_result(result)
          end

          def auto_select
            complete_count = @route_plan.routes.complete.where(custom: false).count
            max_count = [complete_count, MAX_AUTO_SELECT_COUNT].min
            count = Integer(params[:count].to_s, 10, exception: false)
            if count.nil? || count <= 0 || count > max_count
              return render_errors("Count must be between 1 and #{max_count}", code: "invalid_count")
            end

            route_ids = ::Cartographer::RouteBalancer.call(@route_plan, count)
            ::Cartographer::Route.transaction do
              # rubocop:disable Rails/SkipsModelValidations
              @route_plan.routes.where(custom: false, selected: true)
                         .where.not(id: route_ids).update_all(selected: false)
              @route_plan.routes.where(id: route_ids).update_all(selected: true) if route_ids.any?
              # rubocop:enable Rails/SkipsModelValidations
            end

            render json: { route_ids: route_ids }
          end
        end
      end
    end
  end
end
