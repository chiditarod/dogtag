# frozen_string_literal: true

module Api
  module V1
    module Staff
      module Cartographer
        class RoutePlanLogosController < BaseController
          include ::Cartographer::LogoActions

          before_action :load_route_plan

          private

          def find_logo!
            ::Cartographer::RoutePlanLogo.find_by!(route_plan_id: @route_plan.id)
          end

          def find_logo
            @route_plan.logo
          end

          def find_or_build_logo
            @route_plan.logo || @route_plan.build_logo
          end
        end
      end
    end
  end
end
