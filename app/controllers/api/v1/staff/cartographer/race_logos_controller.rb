# frozen_string_literal: true

module Api
  module V1
    module Staff
      module Cartographer
        class RaceLogosController < BaseController
          include ::Cartographer::LogoActions

          before_action :load_race

          private

          def load_race
            @race = ::Race.find(params[:race_id])
          end

          def find_logo!
            ::Cartographer::RaceLogo.find_by!(race_id: @race.id)
          end

          def find_logo
            @race.cartographer_logo
          end

          def find_or_build_logo
            @race.cartographer_logo || @race.build_cartographer_logo
          end
        end
      end
    end
  end
end
