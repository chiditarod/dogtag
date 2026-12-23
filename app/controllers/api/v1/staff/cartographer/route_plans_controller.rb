# frozen_string_literal: true

module Api
  module V1
    module Staff
      module Cartographer
        class RoutePlansController < BaseController
          STRUCTURAL_FIELDS = %w[
            start_id finish_id num_stops min_total_distance max_total_distance
            min_leg_distance max_leg_distance distance_unit
          ].freeze

          before_action :load_route_plan, only: %i[show update destroy duplicate activate deactivate]

          def index
            scope = ::Cartographer::RoutePlan.includes(:race, :start, :finish).order(created_at: :desc, id: :desc)
            scope = scope.where(race_id: params[:race_id]) if params[:race_id].present?
            @route_plans = scope.to_a
            preload_plan_metadata(@route_plans)
          end

          def show
            prepare_show(@route_plan)
          end

          def create
            attrs, location_ids, has_locations = extract_plan_params
            @route_plan = ::Cartographer::RoutePlan.new(attrs)
            ::Cartographer::RoutePlan.transaction do
              @route_plan.save!
              assign_locations(@route_plan, location_ids) if has_locations
              activate_if_first_for_race(@route_plan)
            end
            prepare_show(@route_plan)
            render :show, status: :created
          end

          def update
            attrs, location_ids, has_locations = extract_plan_params
            if attrs.key?(:race_id) && attrs[:race_id].to_i != @route_plan.race_id
              return render_errors("Race cannot be changed after a route plan is created", code: "race_id_immutable")
            end

            attrs.delete(:race_id)

            if structural_change?(attrs) && @route_plan.routes.exists?
              return render_errors(
                "Cannot change route rules while routes exist; delete routes first",
                code: "plan_has_routes"
              )
            end

            ::Cartographer::RoutePlan.transaction do
              @route_plan.update!(attrs)
              assign_locations(@route_plan, location_ids) if has_locations
            end
            prepare_show(@route_plan)
            render :show
          end

          def destroy
            @route_plan.destroy!
            head :no_content
          end

          def duplicate
            copy = nil
            ::Cartographer::RoutePlan.transaction do
              copy = @route_plan.dup
              copy.active = false
              copy.name = unique_copy_name(@route_plan)
              copy.save!
              copy.location_ids = @route_plan.location_ids

              if (logo = ::Cartographer::RoutePlanLogo.find_by(route_plan_id: @route_plan.id))
                copy.create_logo!(
                  filename: logo.filename,
                  content_type: logo.content_type,
                  data: logo.data
                )
              end
            end

            @route_plan = copy
            prepare_show(@route_plan)
            render :show, status: :created
          end

          def activate
            @route_plan.activate!
            prepare_show(@route_plan)
            render :show
          end

          def deactivate
            @route_plan.update!(active: false)
            prepare_show(@route_plan)
            render :show
          end

          private

          def load_route_plan
            @route_plan = ::Cartographer::RoutePlan.find(params[:id])
          end

          def extract_plan_params
            permitted = params.expect(route_plan: [
              :race_id, :name, :num_stops,
              :min_total_distance, :max_total_distance,
              :min_leg_distance, :max_leg_distance,
              :start_id, :finish_id, :distance_unit,
              :extra_timecards, :checkin_card_content, :blank_checkin_cards,
              { location_ids: [] }
            ])
            has_locations = permitted.key?(:location_ids)
            location_ids = permitted.delete(:location_ids)
            [permitted, location_ids, has_locations]
          end

          def structural_change?(attrs)
            @route_plan.assign_attributes(attrs.except(:race_id))
            changed = STRUCTURAL_FIELDS.any? { |field| @route_plan.will_save_change_to_attribute?(field) }
            @route_plan.restore_attributes if changed
            changed
          end

          def assign_locations(plan, location_ids)
            ids = (Array(location_ids).map(&:to_i) + [plan.start_id, plan.finish_id]).compact.uniq
            plan.location_ids = ::Cartographer::Location.where(id: ids).pluck(:id)
          end

          # The race row lock (as in RoutePlan#activate!) serializes concurrent creates, so only one
          # plan per race is auto-activated; later plans (and duplicates) start inactive.
          def activate_if_first_for_race(plan)
            plan.race.lock!("FOR NO KEY UPDATE")
            return if ::Cartographer::RoutePlan.exists?(race_id: plan.race_id, active: true)

            plan.update!(active: true)
          end

          def unique_copy_name(original)
            base = "Copy of #{original.name}"
            existing = ::Cartographer::RoutePlan.where(race_id: original.race_id).pluck(:name).to_set
            return base unless existing.include?(base)

            counter = 2
            counter += 1 while existing.include?("#{base} (#{counter})")
            "#{base} (#{counter})"
          end

          def preload_plan_metadata(plans)
            plan_ids = plans.map(&:id)
            @route_counts = ::Cartographer::Route.where(route_plan_id: plan_ids).group(:route_plan_id).count
            @complete_counts = ::Cartographer::Route.where(route_plan_id: plan_ids, complete: true)
                                                    .group(:route_plan_id).count
            @selected_counts = ::Cartographer::Route.where(route_plan_id: plan_ids, selected: true)
                                                    .group(:route_plan_id).count
            @assigned_team_counts = ::Cartographer::TeamAssignment.where(route_plan_id: plan_ids)
                                                                  .group(:route_plan_id).count
            @plan_logo_versions = ::Cartographer::RoutePlanLogo.where(route_plan_id: plan_ids)
                                                               .pluck(:route_plan_id, :updated_at).to_h
            @race_logo_versions = ::Cartographer::RaceLogo.where(race_id: plans.map(&:race_id).uniq)
                                                          .pluck(:race_id, :updated_at).to_h
            @location_ids_by_plan = ::Cartographer::LocationsRoutePlan
                                    .where(route_plan_id: plan_ids)
                                    .pluck(:route_plan_id, :location_id)
                                    .each_with_object(Hash.new { |h, k| h[k] = [] }) do |(pid, lid), acc|
                                      acc[pid] << lid
                                    end
          end

          def prepare_show(plan)
            preload_plan_metadata([plan])
            @include_details = true
            @leg_count = ::Cartographer::Leg.valid_for_route_plan(plan).count
            @locations = plan.locations.order(:name).to_a
          end
        end
      end
    end
  end
end
