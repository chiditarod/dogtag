# frozen_string_literal: true

module Cartographer
  module RouteRanker
    BATCH_SIZE = 500
    BULK_UPDATE_SQL = <<~SQL.squish.freeze
      UPDATE cartographer_routes AS r
      SET rarity_score = v.score, updated_at = $1
      FROM UNNEST($2::bigint[], $3::numeric[]) AS v(id, score)
      WHERE r.id = v.id
    SQL

    module_function

    def call(route_plan, &progress)
      route_ids = route_plan.routes.complete.where(custom: false).order(:id).pluck(:id)
      total = route_ids.size
      return 0 if total.zero?

      num_stops = route_plan.num_stops
      if num_stops.zero?
        # rubocop:disable Rails/SkipsModelValidations
        route_plan.routes.where(id: route_ids).update_all(rarity_score: 0.0)
        # rubocop:enable Rails/SkipsModelValidations
        progress&.call(total, total)
        return total
      end

      sequences = StopSequences.for(route_plan)
      freq = Array.new(num_stops) { Hash.new(0) }
      route_ids.each do |route_id|
        (sequences[route_id] || []).each_with_index { |loc_id, pos| freq[pos][loc_id] += 1 }
      end

      updates = route_ids.map do |route_id|
        seq = sequences[route_id] || []
        raw_score = seq.each_with_index.sum { |loc_id, pos| 1.0 - (freq[pos][loc_id].to_f / total) }
        normalized = ((raw_score / num_stops) * 100.0).round(1)
        [route_id, normalized]
      end

      bulk_update_scores(updates, total: total, &progress)
      total
    end

    def bulk_update_scores(updates, total: updates.size)
      conn = Cartographer::Route.connection
      now_bind = ActiveRecord::Relation::QueryAttribute.new(
        "updated_at", Time.current, Cartographer::Route.type_for_attribute("updated_at")
      )
      string_type = ActiveRecord::Type::String.new
      completed = 0

      updates.each_slice(BATCH_SIZE) do |slice|
        ids = "{#{slice.map { |id, _| Integer(id) }.join(",")}}"
        scores = "{#{slice.map { |_, score| Float(score) }.join(",")}}"
        binds = [
          now_bind,
          ActiveRecord::Relation::QueryAttribute.new("ids", ids, string_type),
          ActiveRecord::Relation::QueryAttribute.new("scores", scores, string_type)
        ]
        conn.exec_update(BULK_UPDATE_SQL, "Cartographer::RouteRanker", binds)
        completed += slice.size
        yield(completed, total) if block_given?
      end
    end
  end
end
