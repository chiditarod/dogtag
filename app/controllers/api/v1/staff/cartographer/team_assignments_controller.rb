# frozen_string_literal: true

require "csv"

module Api
  module V1
    module Staff
      module Cartographer
        class TeamAssignmentsController < BaseController
          TEAM_COLUMNS = %i[id race_id name assigned_team_number bib_number finalized].freeze

          before_action :load_route_plan

          def index
            include_unfinalized = cast_bool?(params[:include_unfinalized])
            all_teams = load_race_teams
            route_id_by_team_id, all_routes_by_id = load_assignment_lookup

            @summary = build_summary(all_teams, route_id_by_team_id)
            filtered = include_unfinalized ? all_teams : all_teams.select(&:finalized)
            @teams = sort_teams(filtered)
            @route_id_by_team_id = route_id_by_team_id
            @routes_by_id = all_routes_by_id
            @routes = all_routes_by_id.values.select(&:complete).sort_by { |r| [r.selected ? 0 : 1, r.id] }
            @assigned_counts = route_id_by_team_id.values.tally
          end

          def upsert
            team = @route_plan.race.teams.select(*TEAM_COLUMNS).find(params[:team_id])
            route_id = params[:route_id]

            if route_id.blank?
              @route_plan.team_assignments.where(team_id: team.id).delete_all
              @team = team
              @route = nil
              return render :upsert
            end

            route = @route_plan.routes.complete.find_by(id: route_id)
            unless route
              return render_errors("Route must be a complete route in this route plan", code: "invalid_route")
            end

            now = Time.current
            # rubocop:disable Rails/SkipsModelValidations
            ::Cartographer::TeamAssignment.upsert_all(
              [{ route_plan_id: @route_plan.id, team_id: team.id, route_id: route.id,
                 created_at: now, updated_at: now }],
              unique_by: %i[route_plan_id team_id]
            )
            # rubocop:enable Rails/SkipsModelValidations

            @team = team
            @route = route
            render :upsert
          end

          def destroy
            team = @route_plan.race.teams.select(:id).find(params[:team_id])
            @route_plan.team_assignments.where(team_id: team.id).delete_all
            head :no_content
          end

          def bulk
            unless params[:assignments].is_a?(Array)
              return render_errors("assignments must be an array", status: :bad_request)
            end

            items = parse_bulk_items(params[:assignments])
            replace = cast_bool?(params[:replace])

            return unless valid_bulk_references?(items)

            ::Cartographer::TeamAssignment.transaction do
              @route_plan.team_assignments.delete_all if replace
              final_by_team = items.to_h
              delete_team_ids = final_by_team.select { |_tid, rid| rid.nil? }.keys
              @route_plan.team_assignments.where(team_id: delete_team_ids).delete_all if delete_team_ids.any?

              now = Time.current
              upserts = final_by_team.compact.map do |team_id, route_id|
                { route_plan_id: @route_plan.id, team_id: team_id, route_id: route_id,
                  created_at: now, updated_at: now }
              end
              if upserts.any?
                # rubocop:disable Rails/SkipsModelValidations
                ::Cartographer::TeamAssignment.upsert_all(upserts, unique_by: %i[route_plan_id team_id])
                # rubocop:enable Rails/SkipsModelValidations
              end
            end

            render json: {
              updated_count: items.size,
              assigned_teams: @route_plan.team_assignments.count
            }
          end

          def clear
            deleted = @route_plan.team_assignments.delete_all
            render json: { deleted_count: deleted }
          end

          def export_csv
            include_unfinalized = cast_bool?(params[:include_unfinalized])
            all_teams = load_race_teams
            route_id_by_team_id, routes_by_id = load_assignment_lookup
            teams = sort_teams(include_unfinalized ? all_teams : all_teams.select(&:finalized))

            send_data build_csv(teams, route_id_by_team_id, routes_by_id),
                      filename: "route-plan-#{@route_plan.id}-team-assignments.csv",
                      type: "text/csv; charset=utf-8",
                      disposition: "attachment"
          end

          private

          def load_race_teams
            ::Team.where(race_id: @route_plan.race_id).select(*TEAM_COLUMNS).to_a
          end

          def load_assignment_lookup
            route_id_by_team_id = @route_plan.team_assignments.pluck(:team_id, :route_id).to_h
            routes_by_id = @route_plan.routes.select(:id, :name, :complete, :selected).index_by(&:id)
            [route_id_by_team_id, routes_by_id]
          end

          def build_summary(all_teams, route_id_by_team_id)
            finalized = all_teams.select(&:finalized)
            unfinalized = all_teams.reject(&:finalized)
            {
              total_teams: all_teams.size,
              finalized_teams: finalized.size,
              unfinalized_teams: unfinalized.size,
              assigned_teams: route_id_by_team_id.size,
              unassigned_finalized_teams: finalized.count { |t| !route_id_by_team_id.key?(t.id) },
              assigned_unfinalized_teams: unfinalized.count { |t| route_id_by_team_id.key?(t.id) }
            }
          end

          def sort_teams(teams)
            teams.sort_by { |team| [team.display_number || Float::INFINITY, team.id] }
          end

          def parse_bulk_items(raw_assignments)
            raw_assignments.filter_map do |entry|
              next unless entry.is_a?(ActionController::Parameters) || entry.is_a?(Hash)

              team_id = Integer(entry[:team_id].to_s, 10, exception: false)
              next unless team_id

              raw_route_id = entry[:route_id]
              route_id = raw_route_id.blank? ? nil : Integer(raw_route_id.to_s, 10, exception: false)
              [team_id, route_id, raw_route_id.present? && route_id.nil?]
            end
          end

          def valid_bulk_references?(items)
            if items.any? { |_tid, _rid, bad| bad }
              render_errors("One or more route_id values are invalid", code: "invalid_route")
              return false
            end

            team_ids = items.map(&:first).uniq
            valid_team_ids = ::Team.where(race_id: @route_plan.race_id, id: team_ids).pluck(:id).to_set
            invalid_team_ids = team_ids.reject { |id| valid_team_ids.include?(id) }
            if invalid_team_ids.any?
              render_errors("Teams not in this race: #{invalid_team_ids.join(", ")}", code: "invalid_team")
              return false
            end

            route_ids = items.pluck(1).compact.uniq
            valid_route_ids = @route_plan.routes.complete.where(id: route_ids).pluck(:id).to_set
            invalid_route_ids = route_ids.reject { |id| valid_route_ids.include?(id) }
            if invalid_route_ids.any?
              render_errors(
                "Routes must be complete routes in this route plan: #{invalid_route_ids.join(", ")}",
                code: "invalid_route"
              )
              return false
            end

            items.map! { |team_id, route_id, _bad| [team_id, route_id] }
            true
          end

          def build_csv(teams, route_id_by_team_id, routes_by_id)
            CSV.generate do |csv|
              csv << %w[team_id assigned_team_number bib_number display_number name finalized route_id route_name]
              teams.each do |team|
                route = routes_by_id[route_id_by_team_id[team.id]]
                csv << [
                  team.id,
                  team.assigned_team_number,
                  team.bib_number,
                  team.display_number,
                  ::SpreadsheetSafe.call(team.name),
                  team.finalized == true,
                  route&.id,
                  route ? ::SpreadsheetSafe.call(route.name) : ""
                ]
              end
            end
          end
        end
      end
    end
  end
end
