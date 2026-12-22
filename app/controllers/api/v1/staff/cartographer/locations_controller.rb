# frozen_string_literal: true

module Api
  module V1
    module Staff
      module Cartographer
        class LocationsController < BaseController
          ADDRESS_FIELDS = %w[street_address city state zip country].freeze

          before_action :load_location, only: %i[show update destroy]

          def index
            @locations = ::Cartographer::Location.order(:name).to_a
          end

          def show; end

          def create
            @location = ::Cartographer::Location.new(location_params)
            @location.save!
            render :show, status: :created
          end

          def update
            attrs = location_params.to_h
            @location.assign_attributes(attrs)
            address_changed = ADDRESS_FIELDS.any? { |field| @location.will_save_change_to_attribute?(field) }
            coords_changed = @location.will_save_change_to_attribute?("lat") ||
                             @location.will_save_change_to_attribute?("lng")
            if address_changed && !coords_changed
              @location.lat = nil
              @location.lng = nil
            end
            ::Cartographer::Location.transaction do
              @location.save!
              delete_unused_legs(@location.id) if address_changed || coords_changed
            end
            render :show
          end

          def destroy
            destroyed = false
            ::Cartographer::Location.transaction do
              delete_unused_legs(@location.id)
              destroyed = @location.destroy
              raise ActiveRecord::Rollback unless destroyed
            end

            if destroyed
              head :no_content
            else
              render_errors(@location, status: :unprocessable_entity, code: "in_use")
            end
          end

          private

          def delete_unused_legs(location_id)
            in_use_leg_ids = ::Cartographer::LegsRoute.select(:leg_id)
            ::Cartographer::Leg.where("start_id = :id OR finish_id = :id", id: location_id)
                               .where.not(id: in_use_leg_ids)
                               .delete_all
          end

          def load_location
            @location = ::Cartographer::Location.find(params[:id])
          end

          def location_params
            params.expect(location: %i[
              name street_address city state zip country lat lng max_capacity ideal_capacity
            ])
          end
        end
      end
    end
  end
end
