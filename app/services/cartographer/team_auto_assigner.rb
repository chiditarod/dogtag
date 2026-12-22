# frozen_string_literal: true

module Cartographer
  module TeamAutoAssigner
    Result = Data.define(:ok, :code, :error, :assigned_count, :clusters_placed, :route_counts, :warnings)
    TEAM_COLUMNS = %i[id race_id assigned_team_number bib_number finalized new_team].freeze

    module_function

    def call(route_plan:, include_unfinalized: false)
      all_selected = route_plan.routes.complete.where(selected: true).order(:id).to_a
      preserved_route_ids = all_selected.to_set(&:id)
      target_routes = resolve_target_routes(route_plan, all_selected)
      if target_routes.empty?
        message = if all_selected.any?
                    "Select at least one generated route before auto-assigning teams"
                  else
                    "Select at least one complete route before auto-assigning teams"
                  end
        return Result.new(
          ok: false, code: :no_selected_routes,
          error: message,
          assigned_count: 0, clusters_placed: 0, route_counts: {}, warnings: []
        )
      end

      all_teams = Team.where(race_id: route_plan.race_id).select(*TEAM_COLUMNS).to_a
      teams_by_id = all_teams.index_by(&:id)
      selected_route_ids = target_routes.map(&:id)
      selected_set = selected_route_ids.to_set
      existing = route_plan.team_assignments.pluck(:team_id, :route_id).to_h

      eligible = include_unfinalized ? all_teams : all_teams.select(&:finalized)
      target_ids = eligible.map(&:id).reject { |tid| preserved_route_ids.include?(existing[tid]) }.to_set

      team_counts = selected_route_ids.index_with { 0 }
      rookie_counts = selected_route_ids.index_with { 0 }
      existing.each do |tid, rid|
        next unless selected_set.include?(rid)

        team_counts[rid] += 1
        rookie_counts[rid] += 1 if teams_by_id[tid]&.new_team == true
      end

      route_capacities = compute_route_capacities(route_plan, selected_route_ids)
      components = build_components(all_teams.map(&:id))
      placements, clusters_placed = plan_placements(
        components: components, teams_by_id: teams_by_id, existing: existing,
        selected_route_ids: selected_route_ids, selected_set: selected_set,
        target_ids: target_ids, team_counts: team_counts, rookie_counts: rookie_counts,
        route_capacities: route_capacities
      )

      persist_placements(route_plan, placements)

      Result.new(
        ok: true, code: :ok, error: nil,
        assigned_count: placements.size,
        clusters_placed: clusters_placed,
        route_counts: team_counts,
        warnings: build_warnings(target_routes, team_counts, route_capacities)
      )
    end

    def build_components(team_ids)
      id_set = team_ids.to_set
      adjacency = Hash.new { |h, k| h[k] = [] }
      edges = TeamBuddy.where(team_id: team_ids).pluck(:team_id, :buddy_team_id)
      edges.each do |from_id, to_id|
        next unless id_set.include?(to_id)

        adjacency[from_id] << to_id
        adjacency[to_id] << from_id
      end

      visited = Set.new
      components = []
      team_ids.sort.each do |start_id|
        next if visited.include?(start_id)

        comp = []
        queue = [start_id]
        visited.add(start_id)
        until queue.empty?
          current = queue.shift
          comp << current
          adjacency[current].each do |neighbor|
            next if visited.include?(neighbor)

            visited.add(neighbor)
            queue << neighbor
          end
        end
        components << comp
      end
      components
    end

    def resolve_target_routes(route_plan, all_selected)
      selected_generated = all_selected.reject(&:custom)
      return selected_generated if selected_generated.any?
      return all_selected if route_plan.routes.complete.where(custom: false).none?

      []
    end

    def compute_route_capacities(route_plan, selected_route_ids)
      sequences = StopSequences.for(route_plan, include_custom: true)
      loc_ids = sequences.values.flatten.uniq
      caps_by_loc = loc_ids.empty? ? {} : Cartographer::Location.where(id: loc_ids).pluck(:id, :max_capacity).to_h
      people_per_team = [route_plan.people_per_team.to_i, 1].max

      selected_route_ids.to_h do |route_id|
        positive_caps = (sequences[route_id] || []).filter_map do |lid|
          cap = caps_by_loc[lid]
          cap if cap&.positive?
        end
        min_cap = positive_caps.min
        team_cap = min_cap ? [min_cap / people_per_team, 1].max : Float::INFINITY
        [route_id, team_cap]
      end
    end

    def plan_placements(components:, teams_by_id:, existing:, selected_route_ids:, selected_set:,
                        target_ids:, team_counts:, rookie_counts:, route_capacities:)
      placements = []
      clusters_placed = 0
      unassigned_clusters = []

      components.each do |comp|
        to_place = comp.select { |tid| target_ids.include?(tid) }
        next if to_place.empty?

        anchored_counts = comp.filter_map { |tid| existing[tid] if selected_set.include?(existing[tid]) }.tally
        if anchored_counts.any?
          rid = anchored_counts.min_by { |route_id, count| [-count, team_counts[route_id], route_id] }.first
          apply_cluster(to_place, rid, teams_by_id, placements, team_counts, rookie_counts)
          clusters_placed += 1
        else
          unassigned_clusters << to_place
        end
      end

      sorted_clusters = unassigned_clusters.sort_by do |cluster|
        members = cluster.map { |tid| teams_by_id[tid] }
        rookies = members.count { |t| t.new_team == true }
        min_num = members.map { |t| t.display_number || Float::INFINITY }.min
        [-cluster.size, -rookies, min_num, cluster.min]
      end

      sorted_clusters.each do |cluster|
        has_rookie = cluster.any? { |tid| teams_by_id[tid].new_team == true }
        rid = selected_route_ids.min_by do |route_id|
          over_cap = team_counts[route_id] + cluster.size > route_capacities.fetch(route_id, Float::INFINITY) ? 1 : 0
          [over_cap, team_counts[route_id], has_rookie ? rookie_counts[route_id] : 0, route_id]
        end
        apply_cluster(cluster, rid, teams_by_id, placements, team_counts, rookie_counts)
        clusters_placed += 1
      end

      [placements, clusters_placed]
    end

    def apply_cluster(team_ids, route_id, teams_by_id, placements, team_counts, rookie_counts)
      team_ids.each do |tid|
        placements << [tid, route_id]
        team_counts[route_id] += 1
        rookie_counts[route_id] += 1 if teams_by_id[tid].new_team == true
      end
    end

    def persist_placements(route_plan, placements)
      return if placements.empty?

      now = Time.current
      rows = placements.to_h.map do |team_id, route_id|
        { route_plan_id: route_plan.id, team_id: team_id, route_id: route_id,
          created_at: now, updated_at: now }
      end
      # rubocop:disable Rails/SkipsModelValidations
      Cartographer::TeamAssignment.upsert_all(rows, unique_by: %i[route_plan_id team_id])
      # rubocop:enable Rails/SkipsModelValidations
    end

    def build_warnings(target_routes, team_counts, route_capacities)
      warnings = []
      target_routes.each do |route|
        cap = route_capacities.fetch(route.id, Float::INFINITY)
        count = team_counts.fetch(route.id, 0)
        next unless cap.finite? && count > cap

        label = route.name.presence || "Route ##{route.id}"
        warnings << "#{label} has #{count} teams (estimated capacity: #{cap})"
      end

      if target_routes.size >= 2
        min_count, max_count = team_counts.values.minmax
        if (max_count - min_count) >= 2
          warnings << "Route counts are uneven (#{min_count} to #{max_count} teams across " \
                      "#{target_routes.size} routes) — large buddy clusters or prior manual " \
                      "assignments may require manual balancing"
        end
      end

      warnings
    end
  end
end
