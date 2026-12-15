# frozen_string_literal: true

module Api
  module V1
    module Staff
      # Permanently deletes an admin's selection of teams in one race (Teams::AdminDelete, all or nothing).
      class TeamDeletionsController < Api::V1::Staff::BaseController
        # selection_changed means "review again" and try_again "send it again" (both conflicts); every other
        # refusal is a 422.
        STATUS_BY_CODE = { selection_changed: :conflict, try_again: :conflict }.freeze

        def create
          # Operators and refunders pass the staff base check; only admins may force-delete teams.
          authorize!(:force_destroy, Team)
          race = Race.find(params.expect(:race_id))
          result = Teams::AdminDelete.call(
            user: current_user,
            race: race,
            team_ids: team_ids_param,
            reviewed: reviewed_param,
            confirmation: params[:confirmation]
          )
          result.ok ? render(json: { deleted: result.deleted }) : render_refusal(result)
        end

        private

        # expect(team_ids: []) treats an empty list as missing (a 400), but an empty selection is the
        # service's 422 empty_selection; any other non-list (a string, a missing key) stays the standard 400.
        # Nested values become nil so the service refuses them as bad_request instead of dropping them.
        def team_ids_param
          ids = params[:team_ids]
          return params.expect(team_ids: []) unless ids.is_a?(Array)

          ids.map { |id| id if id.is_a?(Integer) || id.is_a?(String) }
        end

        # `reviewed` maps team ids (arbitrary keys) to counts, which expect/permit cannot list in advance, so
        # it is read whole; the service validates every key and value. Absent stays nil (service: bad_request).
        def reviewed_param
          params[:reviewed].respond_to?(:to_unsafe_h) ? params[:reviewed].to_unsafe_h : params[:reviewed]
        end

        def render_refusal(result)
          body = { error: result.message, errors: result.errors, code: result.code.to_s }
          body[:blocked_teams] = result.blocked_teams if result.code == :teams_have_unrefunded_payments
          render json: body, status: STATUS_BY_CODE.fetch(result.code, :unprocessable_entity)
        end
      end
    end
  end
end
