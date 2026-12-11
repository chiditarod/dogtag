# frozen_string_literal: true

module Api
  module V1
    module Staff
      # Staff view of one user's Super Bonus Passes: list, grant (1-5 at once) and revoke.
      class BonusPassesController < BaseController
        MAX_GRANT = 5
        REVOKE_ERRORS = {
          already_final: "pass_already_final",
          pass_in_use_by_paid_team: "pass_in_use_by_paid_team"
        }.freeze

        before_action -> { authorize!(:read, SuperBonusPass) }, only: [:index]
        before_action -> { authorize!(:create, SuperBonusPass) }, only: [:create]
        before_action -> { authorize!(:destroy, SuperBonusPass) }, only: [:destroy]

        def index
          @user = User.find(params[:user_id])
          load_races
        end

        def create
          @user = User.find(params[:user_id])
          attrs = params.expect(bonus_pass: %i[race_id count note])
          race = Race.find_by(id: attrs[:race_id])
          count = Integer(attrs[:count].to_s, exception: false)
          note = attrs[:note].presence

          errors = {}
          errors[:count] = [t_error("pass_count_range")] unless count&.between?(1, MAX_GRANT)
          race_error = race_error(race)
          errors[:race_id] = [race_error] if race_error
          note_errors = SuperBonusPass.new(note:).tap(&:validate).errors[:note]
          errors[:note] = note_errors if note_errors.any?
          return render_failure("invalid", errors) if errors.any?

          SuperBonusPass.transaction do
            count.times do
              SuperBonusPass.create!(user: @user, race: race, note:, granted_by: current_user)
            end
          end
          load_races
          render :index, status: :created
        end

        def destroy
          pass = SuperBonusPass.find(params[:id])
          @user = pass.user
          result = pass.revoke!(by: current_user)
          return render_failure(t_error(REVOKE_ERRORS.fetch(result)), {}, code: result) unless result == :ok

          load_races
          render :index
        end

        private

        # Why a race can't take a grant (unknown, or past final edits), or nil when it can.
        def race_error(race)
          return t_error("pass_race_missing") if race.nil?

          t_error("pass_race_over") if race.final_edits_close <= Time.zone.now
        end

        def t_error(key)
          I18n.t("api.errors.#{key}")
        end

        def render_failure(message, errors, code: nil)
          body = { error: message, errors: errors.transform_keys(&:to_s), can_edit: can?(:create, SuperBonusPass) }
          body[:code] = code.to_s if code
          render json: body, status: :unprocessable_entity
        end

        # Races still open to final edits plus any race the user has a pass for, by race date.
        def load_races
          passes = SuperBonusPass.where(user_id: @user.id).includes(:team, :granted_by, :revoked_by).order(:id).to_a
          by_race = passes.group_by(&:race_id)
          @races = Race.where("final_edits_close > ? OR id IN (?)", Time.zone.now, by_race.keys.presence || [0])
                       .order(:race_datetime, :id)
                       .to_a
          @passes_by_race = by_race
          @can_edit = can?(:create, SuperBonusPass)
        end
      end
    end
  end
end
