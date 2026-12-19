# frozen_string_literal: true

module Api
  module V1
    module Staff
      module Cartographer
        class RacesController < BaseController
          def index
            @races = Race.order(Arel.sql("race_datetime DESC NULLS LAST, id DESC")).to_a
            @team_counts = Team.group(:race_id).count
            @finalized_counts = Team.all_finalized.group(:race_id).count
            @plan_counts = ::Cartographer::RoutePlan.group(:race_id).count
            @active_plan_ids = ::Cartographer::RoutePlan.active.pluck(:race_id, :id).to_h
            @race_logo_versions = ::Cartographer::RaceLogo.pluck(:race_id, :updated_at).to_h
          end
        end
      end
    end
  end
end
