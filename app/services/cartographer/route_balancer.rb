# frozen_string_literal: true

module Cartographer
  module RouteBalancer
    module_function

    def call(route_plan, count)
      return [] if count <= 0

      route_ids = route_plan.routes.complete.where(custom: false).order(:id).pluck(:id)
      return [] if route_ids.empty?

      num_stops = route_plan.num_stops
      return route_ids.first(count) if num_stops.zero?

      sequences = StopSequences.for(route_plan)
      route_data = route_ids.map { |id| { id: id, sequence: sequences[id] || [] } }
      freq = seed_frequencies(route_data, num_stops)
      select_balanced(route_data, freq, count)
    end

    def seed_frequencies(route_data, num_stops)
      locations_by_pos = Array.new(num_stops) { Set.new }
      route_data.each do |data|
        data[:sequence].each_with_index { |loc_id, pos| locations_by_pos[pos].add(loc_id) }
      end

      Array.new(num_stops) do |pos|
        counts = Hash.new(0)
        locations_by_pos[pos].each { |loc_id| counts[loc_id] = 0 }
        counts
      end
    end

    def select_balanced(route_data, freq, count)
      selected_ids = []
      selected_indices = Set.new

      count.times do
        pos_stats = compute_pos_stats(freq)
        best_index = pick_next_route(route_data, selected_indices, freq, pos_stats)
        break unless best_index

        selected_indices.add(best_index)
        chosen = route_data[best_index]
        selected_ids << chosen[:id]
        chosen[:sequence].each_with_index { |loc_id, pos| freq[pos][loc_id] += 1 }
      end

      selected_ids
    end

    def compute_pos_stats(freq)
      freq.map do |counts|
        values = counts.values
        next { max: 0, min: 0, min_count: 0 } if values.empty?

        min_val = values.min
        max_val = values.max
        { max: max_val, min: min_val, min_count: values.count(min_val) }
      end
    end

    def pick_next_route(route_data, selected_indices, freq, pos_stats)
      best_index = nil
      best_score = Float::INFINITY
      best_zeros = -1
      best_unique = -1

      route_data.each_with_index do |data, idx|
        next if selected_indices.include?(idx)

        score, zeros = candidate_score(data[:sequence], freq, pos_stats)
        unique_locs = data[:sequence].uniq.size
        next unless better_candidate?(score, zeros, unique_locs, best_score, best_zeros, best_unique)

        best_score = score
        best_zeros = zeros
        best_unique = unique_locs
        best_index = idx
      end

      best_index
    end

    def candidate_score(sequence, freq, pos_stats)
      score = 0
      zeros = 0
      sequence.each_with_index do |loc_id, pos|
        current = freq[pos][loc_id]
        zeros += 1 if current.zero?
        stats = pos_stats[pos]
        next_max = current == stats[:max] ? stats[:max] + 1 : stats[:max]
        next_min = current == stats[:min] && stats[:min_count] == 1 ? stats[:min] + 1 : stats[:min]
        score += next_max - next_min
      end
      [score, zeros]
    end

    def better_candidate?(score, zeros, unique_locs, best_score, best_zeros, best_unique)
      score < best_score ||
        (score == best_score && zeros > best_zeros) ||
        (score == best_score && zeros == best_zeros && unique_locs > best_unique)
    end
  end
end
