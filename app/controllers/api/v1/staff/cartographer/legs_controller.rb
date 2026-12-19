# frozen_string_literal: true

module Api
  module V1
    module Staff
      module Cartographer
        class LegsController < BaseController
          DEFAULT_LIMIT = 100
          MAX_LIMIT = 500

          def index
            if params[:route_plan_id].present?
              plan = ::Cartographer::RoutePlan.find(params[:route_plan_id])
              scope = ::Cartographer::Leg.valid_for_route_plan(plan)
              @total_count = scope.count
              @legs = scope.includes(:start, :finish).order(:id).to_a
            else
              scope = ::Cartographer::Leg.all
              limit = (Integer(params[:limit].to_s, 10, exception: false) || DEFAULT_LIMIT).clamp(1, MAX_LIMIT)
              @total_count = scope.count
              @legs = scope.includes(:start, :finish).order(:id).limit(limit).to_a
            end
          end

          def destroy
            leg = ::Cartographer::Leg.find(params[:id])
            if leg.destroy
              head :no_content
            else
              render_errors(leg, status: :unprocessable_entity, code: "in_use")
            end
          end
        end
      end
    end
  end
end
