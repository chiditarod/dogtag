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
            @race_logo_versions = ::Cartographer::RaceLogo.pluck(:race_id, :updated_at).to_h
            load_active_plan_readiness
          end

          private

          # One grouped query per figure, however many races are listed.
          def load_active_plan_readiness
            rows = ::Cartographer::RoutePlan.active.pluck(:race_id, :id, :name)
            @active_plan_ids = rows.to_h { |race_id, id, _name| [race_id, id] }
            @active_plan_names = rows.to_h { |race_id, _id, name| [race_id, name] }
            plan_ids = rows.map(&:second)
            routes = ::Cartographer::Route.where(route_plan_id: plan_ids)
            @active_plan_complete_routes = routes.where(complete: true).group(:route_plan_id).count
            @active_plan_selected_routes = routes.where(selected: true).group(:route_plan_id).count
            # Only finalized teams count: the dashboard compares this with the finalized team count.
            @active_plan_assigned_teams = ::Cartographer::TeamAssignment.joins(:team).merge(::Team.all_finalized)
                                                                        .where(route_plan_id: plan_ids)
                                                                        .group(:route_plan_id).count
            @active_plan_export_ids = ::Cartographer::Export.where(route_plan_id: plan_ids)
                                                            .where(expires_at: Time.current..)
                                                            .distinct.pluck(:route_plan_id).to_set
          end
        end
      end
    end
  end
end
