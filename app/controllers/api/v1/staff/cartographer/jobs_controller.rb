# frozen_string_literal: true

module Api
  module V1
    module Staff
      module Cartographer
        class JobsController < BaseController
          def index
            scope = ::Cartographer::Job.order(created_at: :desc, id: :desc)
            if params.key?(:route_plan_id)
              scope = if params[:route_plan_id].blank? || params[:route_plan_id].to_s == "none"
                        scope.where(route_plan_id: nil)
                      else
                        scope.where(route_plan_id: params[:route_plan_id].to_i)
                      end
            end
            scope = scope.where(status: ::Cartographer::Job::ACTIVE_STATUSES) if cast_bool?(params[:active])
            @jobs = scope.limit(20).to_a
          end

          def show
            @job = ::Cartographer::Job.find(params[:id])
          end
        end
      end
    end
  end
end
