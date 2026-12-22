# frozen_string_literal: true

# Cartographer staff endpoints (cartographer, admin): 401 when logged out, 403 for racers and
# other staff roles without :cartographer. Never inherit Api::V1::Staff::BaseController here,
# because that base requires :refund on :charges.
module Api
  module V1
    module Staff
      module Cartographer
        class BaseController < Api::V1::BaseController
          before_action :require_api_user!
          before_action { authorize!(:manage, :cartographer) }

          protected

          def load_route_plan
            @route_plan = ::Cartographer::RoutePlan.find(params[:route_plan_id])
          end

          def cast_bool?(value)
            ActiveModel::Type::Boolean.new.cast(value) == true
          end

          def render_enqueue_result(result)
            if result.ok
              @job = result.job
              render "api/v1/staff/cartographer/jobs/show", status: :accepted
            else
              render json: {
                error: result.error,
                errors: {},
                code: "job_already_running",
                active_job_id: result.active_job_id
              }, status: :conflict
            end
          end
        end
      end
    end
  end
end
