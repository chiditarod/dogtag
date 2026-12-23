# frozen_string_literal: true

require "csv"

module Api
  module V1
    module Staff
      module Cartographer
        class TeamAssignmentsController < BaseController
          TEAM_COLUMNS = %i[
            id race_id name assigned_team_number bib_number finalized
            collaborating other_buddies new_team jsonform
          ].freeze

          before_action :load_route_plan

          def index
            include_unfinalized = cast_bool?(params[:include_unfinalized])
            all_teams = load_race_teams
            teams_by_id = all_teams.index_by(&:id)
            route_id_by_team_id, all_routes_by_id = load_assignment_lookup
            @filter_fields = @route_plan.race.filter_field_array

            @buddy_info = build_buddy_info(all_teams, teams_by_id, route_id_by_team_id)
            @filter_values_by_team_id = build_filter_values(all_teams, @filter_fields)
            filtered = include_unfinalized ? all_teams : all_teams.select(&:finalized)
            @summary = build_summary(all_teams, filtered, route_id_by_team_id, @buddy_info)
            @teams = sort_teams(filtered)
            @route_id_by_team_id = route_id_by_team_id
            @routes_by_id = all_routes_by_id
            @routes = all_routes_by_id.values.select(&:complete).sort_by { |r| [r.selected ? 0 : 1, r.id] }
            @assigned_counts = route_id_by_team_id.values.tally
            @rookie_counts = build_rookie_counts(teams_by_id, route_id_by_team_id)
            @legs_by_route_id, @locations_by_id = load_route_legs(@routes)
            @route_capacities = build_route_capacities(@legs_by_route_id, @route_plan.race.people_per_team)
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

          def auto_assign
            result = ::Cartographer::TeamAutoAssigner.call(
              route_plan: @route_plan,
              include_unfinalized: cast_bool?(params[:include_unfinalized])
            )
            if result.ok
              render json: {
                assigned_count: result.assigned_count,
                clusters_placed: result.clusters_placed,
                route_counts: result.route_counts,
                warnings: result.warnings
              }
            else
              render_errors(result.error, status: :unprocessable_entity, code: result.code.to_s)
            end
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
            routes_by_id = @route_plan.routes.select(:id, :name, :notes, :complete, :selected, :custom).index_by(&:id)
            [route_id_by_team_id, routes_by_id]
          end

          def load_route_legs(routes)
            ::Cartographer::RouteLegsPreloader.call(routes.map(&:id))
          end

          # Teams a route can take: its tightest intermediate stop's max_capacity (people) divided
          # by people per team, at least 1. nil when no stop has a positive capacity.
          def build_route_capacities(legs_by_route_id, people_per_team)
            stops_by_route = legs_by_route_id.transform_values { |legs| legs[0...-1].map { |entry| entry[2] } }
            stop_ids = stops_by_route.values.flatten.uniq
            return {} if stop_ids.empty?

            caps = ::Cartographer::Location.where(id: stop_ids).pluck(:id, :max_capacity).to_h
            per_team = people_per_team.to_i.positive? ? people_per_team.to_i : 1
            stops_by_route.transform_values do |ids|
              min_cap = ids.filter_map { |id| caps[id] if caps[id].to_i.positive? }.min
              min_cap && [min_cap / per_team, 1].max
            end
          end

          def build_buddy_info(all_teams, teams_by_id, route_id_by_team_id)
            team_ids = all_teams.map(&:id)
            outbound = Hash.new { |h, k| h[k] = [] }
            inbound = Hash.new { |h, k| h[k] = [] }

            TeamBuddy.where(team_id: team_ids).pluck(:team_id, :buddy_team_id).each do |from_id, to_id|
              next unless teams_by_id.key?(to_id)

              outbound[from_id] << to_id
              inbound[to_id] << from_id
            end

            all_teams.to_h do |team|
              out_ids = outbound[team.id].uniq
              in_ids = inbound[team.id].uniq
              in_set = in_ids.to_set
              out_set = out_ids.to_set

              buddies = out_ids.map do |bid|
                { team_id: bid, name: teams_by_id[bid].name, mutual: in_set.include?(bid) }
              end
              buddies.sort_by! { |entry| [entry[:name].to_s.downcase, entry[:team_id]] }

              named_by = in_ids.reject { |bid| out_set.include?(bid) }.map do |bid|
                { team_id: bid, name: teams_by_id[bid].name }
              end
              named_by.sort_by! { |entry| [entry[:name].to_s.downcase, entry[:team_id]] }

              connected = (out_ids + in_ids).uniq
              my_route = route_id_by_team_id[team.id]
              split_ids = connected.select do |bid|
                other_route = route_id_by_team_id[bid]
                my_route.present? && other_route.present? && my_route != other_route
              end.sort

              [team.id, { buddies: buddies, named_by: named_by, split_buddy_ids: split_ids }]
            end
          end

          def build_filter_values(all_teams, filter_fields)
            return {} if filter_fields.empty?

            all_teams.to_h do |team|
              parsed = parse_jsonform(team.jsonform)
              values = filter_fields.each_with_object({}) do |key, acc|
                raw = parsed[key]
                acc[key] = raw.is_a?(Array) ? raw.map(&:to_s).compact_blank.join(", ") : raw.to_s if raw.present?
              end
              [team.id, values]
            end
          end

          def parse_jsonform(raw)
            return {} if raw.blank?

            parsed = JSON.parse(raw)
            parsed.is_a?(Hash) ? parsed : {}
          rescue JSON::ParserError
            {}
          end

          def build_rookie_counts(teams_by_id, route_id_by_team_id)
            counts = Hash.new(0)
            route_id_by_team_id.each do |team_id, route_id|
              counts[route_id] += 1 if teams_by_id[team_id]&.new_team == true
            end
            counts
          end

          def build_summary(all_teams, visible_teams, route_id_by_team_id, buddy_info)
            finalized = all_teams.select(&:finalized)
            unfinalized = all_teams.reject(&:finalized)
            {
              total_teams: all_teams.size,
              finalized_teams: finalized.size,
              unfinalized_teams: unfinalized.size,
              assigned_teams: route_id_by_team_id.size,
              unassigned_finalized_teams: finalized.count { |t| !route_id_by_team_id.key?(t.id) },
              assigned_unfinalized_teams: unfinalized.count { |t| route_id_by_team_id.key?(t.id) },
              rookie_teams: finalized.count { |t| t.new_team == true },
              split_buddy_teams: visible_teams.count { |t| buddy_info.fetch(t.id)[:split_buddy_ids].any? }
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
