# frozen_string_literal: true

module Cartographer
  class RouteGenerator
    MAX_ROUTES = 5_000
    MAX_VISITED_STATES = 250_000
    BATCH_SIZE = 500
    EPSILON = 1e-6

    Result = Data.define(:created_count, :skipped_duplicates, :visited_states, :truncated)
    LegNode = Data.define(:id, :start_id, :finish_id, :distance)

    def self.call(route_plan, rng: Random.new)
      new(route_plan, rng: rng).call
    end

    def initialize(route_plan, rng: Random.new)
      @route_plan = route_plan
      @rng = rng
      @pool_ids = route_plan.location_ids
      @min_leg = route_plan.min_leg_distance_m
      @max_leg = route_plan.max_leg_distance_m
      @min_total = route_plan.min_total_distance_m
      @max_total = route_plan.max_total_distance_m
      @target_legs = route_plan.num_stops + 1
      @existing_fingerprints = route_plan.routes.where.not(leg_sequence_fingerprint: nil)
                                         .pluck(:leg_sequence_fingerprint).to_set
      @remaining_capacity = [MAX_ROUTES - @existing_fingerprints.size, 0].max
      @candidates = []
      @seen_fingerprints = @existing_fingerprints.dup
      @skipped_duplicates = 0
      @visited_states = 0
      @truncated = false
    end

    def call
      if @pool_ids.exclude?(@route_plan.start_id) || @pool_ids.exclude?(@route_plan.finish_id)
        return Result.new(created_count: 0, skipped_duplicates: 0, visited_states: 0, truncated: false)
      end

      if @remaining_capacity.zero?
        return Result.new(created_count: 0, skipped_duplicates: 0, visited_states: 0, truncated: true)
      end

      @adjacency = load_adjacency
      visited = Set[@route_plan.start_id]
      dfs(@route_plan.start_id, visited, [], 0.0, @target_legs)
      created_count = persist_candidates

      Result.new(
        created_count: created_count,
        skipped_duplicates: @skipped_duplicates,
        visited_states: @visited_states,
        truncated: @truncated
      )
    end

    private

    def load_adjacency
      legs = Cartographer::Leg.where(start_id: @pool_ids, finish_id: @pool_ids, distance: @min_leg..@max_leg)
                              .order(:id)
                              .pluck(:id, :start_id, :finish_id, :distance)
      graph = Hash.new { |hash, key| hash[key] = [] }
      legs.each do |id, start_id, finish_id, distance|
        graph[start_id] << LegNode.new(id: id, start_id: start_id, finish_id: finish_id, distance: distance.to_f)
      end
      graph.each_value { |edges| edges.shuffle!(random: @rng) }
      graph
    end

    def dfs(current_id, visited, leg_ids, running_distance, remaining)
      return if @truncated

      @visited_states += 1
      if @visited_states >= MAX_VISITED_STATES
        @truncated = true
        return
      end

      return if running_distance + (remaining * @min_leg) > @max_total + EPSILON
      return if running_distance + (remaining * @max_leg) < @min_total - EPSILON

      @adjacency[current_id].each do |edge|
        break if @truncated

        if remaining == 1
          record_candidate(leg_ids, edge, running_distance) if edge.finish_id == @route_plan.finish_id
        else
          next if edge.finish_id == @route_plan.finish_id || visited.include?(edge.finish_id)

          visited.add(edge.finish_id)
          leg_ids.push(edge.id)
          dfs(edge.finish_id, visited, leg_ids, running_distance + edge.distance, remaining - 1)
          leg_ids.pop
          visited.delete(edge.finish_id)
        end
      end
    end

    def record_candidate(leg_ids, final_edge, running_distance)
      total = running_distance + final_edge.distance
      return if total < @min_total || total > @max_total

      full_leg_ids = [*leg_ids, final_edge.id]
      fingerprint = Cartographer::Route.fingerprint_for_leg_ids(full_leg_ids)
      if @seen_fingerprints.include?(fingerprint)
        @skipped_duplicates += 1
        return
      end

      @seen_fingerprints.add(fingerprint)
      @candidates << [fingerprint, full_leg_ids]
      @truncated = true if @candidates.size >= @remaining_capacity
    end

    def persist_candidates
      return 0 if @candidates.empty?

      now = Time.current
      created = 0

      Cartographer::Route.transaction do
        @candidates.each_slice(BATCH_SIZE) do |slice|
          route_rows = slice.map do |fingerprint, _leg_ids|
            {
              route_plan_id: @route_plan.id,
              complete: true,
              leg_threshold_crossed: true,
              custom: false,
              selected: false,
              leg_sequence_fingerprint: fingerprint,
              created_at: now,
              updated_at: now
            }
          end

          # rubocop:disable Rails/SkipsModelValidations
          inserted = Cartographer::Route.insert_all!(route_rows, returning: %w[id leg_sequence_fingerprint])
          # rubocop:enable Rails/SkipsModelValidations
          ids_by_fp = inserted.rows.to_h { |id, fp| [fp, id] }
          created += ids_by_fp.size

          join_rows = slice.flat_map do |fingerprint, leg_ids|
            route_id = ids_by_fp.fetch(fingerprint)
            leg_ids.each_with_index.map do |leg_id, idx|
              { route_id: route_id, leg_id: leg_id, position: idx + 1 }
            end
          end

          join_rows.each_slice(BATCH_SIZE) do |join_slice|
            # rubocop:disable Rails/SkipsModelValidations
            Cartographer::LegsRoute.insert_all!(join_slice)
            # rubocop:enable Rails/SkipsModelValidations
          end
        end
      end

      created
    end
  end
end
