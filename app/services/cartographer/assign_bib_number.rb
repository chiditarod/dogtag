# frozen_string_literal: true

module Cartographer
  module AssignBibNumber
    Result = Data.define(:ok, :code, :message, :team)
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
  end
end
