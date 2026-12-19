# frozen_string_literal: true

module Cartographer
  module AssignBibNumber
    Result = Data.define(:ok, :code, :message, :team)
    AutoFillResult = Data.define(:ok, :code, :message, :assigned_count, :assignments)
    MAX_BIB_NUMBER = 2_147_483_647

    module_function

    def call(race:, team_id:, bib_number:)
      valid, normalized = normalize(bib_number)
      unless valid
        return Result.new(
          ok: false,
          code: :invalid_bib_number,
          message: "Bib number must be a positive whole number up to #{MAX_BIB_NUMBER}, or blank to clear",
          team: nil
        )
      end

      # Single-statement SQL update avoids Team#update! failing on orphaned teams (NOT VALID FK
      # double-write) and legacy teams whose saved answers no longer pass current JSONForm validation.
      # Lock the race row so bib_number and finalize's assigned_team_number cannot collide.
      collision_message = nil
      updated = Team.transaction(requires_new: true) do
        race.lock!("FOR NO KEY UPDATE")
        if normalized
          if Team.where(race_id: race.id).where.not(id: team_id)
                 .exists?(["COALESCE(bib_number, assigned_team_number) = ?", normalized])
            collision_message = "Bib number #{normalized} is already in use by another team in this race"
            0
          else
            # rubocop:disable Rails/SkipsModelValidations
            Team.where(id: team_id, race_id: race.id).update_all(bib_number: normalized)
            # rubocop:enable Rails/SkipsModelValidations
          end
        else
          existing_team_num = Team.where(id: team_id, race_id: race.id).pick(:assigned_team_number)
          if existing_team_num && Team.where(race_id: race.id).where.not(id: team_id)
                                      .exists?(["COALESCE(bib_number, assigned_team_number) = ?", existing_team_num])
            collision_message =
              "Cannot clear bib because team number #{existing_team_num} is already in use by another team in this race"
            0
          else
            # rubocop:disable Rails/SkipsModelValidations
            Team.where(id: team_id, race_id: race.id).update_all(bib_number: nil)
            # rubocop:enable Rails/SkipsModelValidations
          end
        end
      end

      if collision_message
        return Result.new(
          ok: false,
          code: :duplicate_bib_number,
          message: collision_message,
          team: nil
        )
      end

      return Result.new(ok: false, code: :not_found, message: "Team not found in this race", team: nil) if updated.zero?

      Result.new(ok: true, code: :ok, message: nil, team: Team.find_by(id: team_id, race_id: race.id))
    rescue ActiveRecord::RecordNotUnique
      Result.new(
        ok: false,
        code: :duplicate_bib_number,
        message: "Bib number #{normalized} is already assigned to another team in this race",
        team: nil
      )
    end

    def auto_fill(race:, team_ids:, start_number:)
      valid_start, start_num = normalize(start_number)
      if !valid_start || start_num.nil?
        return AutoFillResult.new(
          ok: false, code: :invalid_bib_number,
          message: "Starting bib number must be a positive whole number up to #{MAX_BIB_NUMBER}",
          assigned_count: 0, assignments: {}
        )
      end

      parsed_ids = parse_team_ids(team_ids)
      unless parsed_ids
        return AutoFillResult.new(
          ok: false, code: :invalid_team,
          message: "Team IDs must be positive integers",
          assigned_count: 0, assignments: {}
        )
      end

      ordered_ids = parsed_ids.uniq
      if ordered_ids.empty?
        return AutoFillResult.new(
          ok: false, code: :invalid_team,
          message: "Provide at least one team to auto-fill",
          assigned_count: 0, assignments: {}
        )
      end

      if start_num + ordered_ids.size - 1 > MAX_BIB_NUMBER
        return AutoFillResult.new(
          ok: false, code: :invalid_bib_number,
          message: "Bib range exceeds #{MAX_BIB_NUMBER}",
          assigned_count: 0, assignments: {}
        )
      end

      end_num = start_num + ordered_ids.size - 1
      assignments = ordered_ids.each_with_index.to_h { |tid, idx| [tid, start_num + idx] }
      error_code = nil
      error_message = nil

      Team.transaction(requires_new: true) do
        race.lock!("FOR NO KEY UPDATE")
        found_count = Team.where(race_id: race.id, id: ordered_ids).count
        if found_count != ordered_ids.size
          error_code = :invalid_team
          error_message = "One or more teams were not found in this race"
          raise ActiveRecord::Rollback
        end

        conflict_num = Team.where(race_id: race.id).where.not(id: ordered_ids)
                           .where("COALESCE(bib_number, assigned_team_number) BETWEEN ? AND ?", start_num, end_num)
                           .pick(Arel.sql("COALESCE(bib_number, assigned_team_number)"))
        if conflict_num
          error_code = :duplicate_bib_number
          error_message = "Bib number #{conflict_num} is already in use by another team in this race"
          raise ActiveRecord::Rollback
        end

        # rubocop:disable Rails/SkipsModelValidations
        Team.where(race_id: race.id, id: ordered_ids).update_all(bib_number: nil)
        case_node = Arel::Nodes::Case.new(Team.arel_table[:id])
        assignments.each { |tid, bib| case_node.when(tid).then(bib) }
        Team.where(race_id: race.id, id: ordered_ids).update_all(bib_number: case_node)
        # rubocop:enable Rails/SkipsModelValidations
      end

      if error_code
        return AutoFillResult.new(
          ok: false, code: error_code, message: error_message, assigned_count: 0, assignments: {}
        )
      end

      AutoFillResult.new(
        ok: true, code: :ok, message: nil,
        assigned_count: ordered_ids.size, assignments: assignments
      )
    rescue ActiveRecord::RecordNotUnique
      AutoFillResult.new(
        ok: false, code: :duplicate_bib_number,
        message: "One or more bib numbers in #{start_num}..#{end_num} are already assigned",
        assigned_count: 0, assignments: {}
      )
    end

    def normalize(raw)
      return [true, nil] if raw.nil?

      case raw
      when Integer
        (1..MAX_BIB_NUMBER).cover?(raw) ? [true, raw] : [false, nil]
      when String
        stripped = raw.strip
        return [true, nil] if stripped.empty?
        return [false, nil] unless stripped.match?(/\A\d+\z/)

        value = stripped.to_i
        (1..MAX_BIB_NUMBER).cover?(value) ? [true, value] : [false, nil]
      else
        [false, nil]
      end
    end

    def parse_team_ids(raw_ids)
      Array(raw_ids).map do |raw|
        str = raw.to_s.strip
        return nil unless str.match?(/\A\d+\z/)

        val = str.to_i
        return nil unless val.positive?

        val
      end
    end
  end
end
