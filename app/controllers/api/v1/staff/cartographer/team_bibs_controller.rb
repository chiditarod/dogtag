# frozen_string_literal: true

module Api
  module V1
    module Staff
      module Cartographer
        class TeamBibsController < BaseController
          before_action :load_race

          def update
            result = ::Cartographer::AssignBibNumber.call(
              race: @race,
              team_id: params[:team_id],
              bib_number: params[:bib_number]
            )

            if result.ok
              team = result.team
              render json: {
                team: {
                  id: team.id,
                  assigned_team_number: team.assigned_team_number,
                  bib_number: team.bib_number,
                  display_number: team.display_number
                }
              }
            elsif result.code == :not_found
              render_errors(result.message, status: :not_found, code: "not_found")
            else
              render_errors(result.message, status: :unprocessable_entity, code: result.code.to_s)
            end
          end

          def auto_fill
            result = ::Cartographer::AssignBibNumber.auto_fill(
              race: @race,
              team_ids: params[:team_ids],
              start_number: params[:start_number]
            )

            if result.ok
              render json: {
                assigned_count: result.assigned_count,
                assignments: result.assignments.transform_keys(&:to_s)
              }
            else
              render_errors(result.message, status: :unprocessable_entity, code: result.code.to_s)
            end
          end

          def destroy_all
            # rubocop:disable Rails/SkipsModelValidations
            cleared = ::Team.where(race_id: @race.id).where.not(bib_number: nil).update_all(bib_number: nil)
            # rubocop:enable Rails/SkipsModelValidations
            render json: { cleared_count: cleared }
          end

          private

          def load_race
            @race = ::Race.find(params[:race_id])
          end
        end
      end
    end
  end
end
