# frozen_string_literal: true

module Api
  module V1
    module Staff
      module Cartographer
        class LocationsController < BaseController
          ADDRESS_FIELDS = %w[street_address city state zip country].freeze

          before_action :load_location, only: %i[show update destroy map_image street_view_image refresh_images]

          def index
            @locations = ::Cartographer::Location.order(:name).to_a
          end

          def show
            load_usage_summary(@location)
          end

          def create
            @location = ::Cartographer::Location.new(location_params)
            attempt_auto_geocode(@location)
            @location.save!
            load_usage_summary(@location)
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
            attempt_auto_geocode(@location)
            ::Cartographer::Location.transaction do
              @location.save!
              if address_changed || coords_changed ||
                 @location.saved_change_to_lat? || @location.saved_change_to_lng?
                @location.location_images.delete_all
                delete_unused_legs(@location.id)
              end
            end
            load_usage_summary(@location)
            render :show
          end

          def map_image
            serve_location_image("map")
          end

          def street_view_image
            serve_location_image("street_view")
          end

          def refresh_images
            unless @location.geocoded?
              return render_errors("Location must be geocoded to refresh previews",
                                   status: :unprocessable_entity, code: "not_geocoded")
            end

            ::Cartographer::Location.transaction do
              @location.location_images.delete_all
              # images_version is updated_at.to_i, so it must move forward even within the same second.
              next_time = [Time.current, (@location.updated_at || Time.current) + 1.second].max
              # rubocop:disable Rails/SkipsModelValidations
              @location.touch(time: next_time)
              # rubocop:enable Rails/SkipsModelValidations
            end
            load_usage_summary(@location)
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

          # Fills in coordinates for a complete address before saving. Called outside any
          # transaction (it may call Google); a failure only logs, so the save goes ahead without them.
          def attempt_auto_geocode(location)
            return unless location.valid? && location.complete_address? && !location.geocoded?

            if ::Cartographer::GoogleApiClient.mock_map_enabled?
              location.lat, location.lng = ::Cartographer::GeocodeSearch.mock_coordinates(
                "#{location.name.to_s.downcase}:#{location.full_address.downcase}"
              )
              return
            end

            response = ::Cartographer::GoogleApiClient.web_client.geocode(location.full_address)
            coords = Array(response).first&.dig(:geometry, :location)
            return if coords.nil? || coords[:lat].nil? || coords[:lng].nil?

            location.lat = coords[:lat]
            location.lng = coords[:lng]
          rescue StandardError => e
            scrubbed = ::Cartographer::GoogleApiClient.scrub_secrets(e.message)
            Rails.logger.warn("Cartographer auto-geocode skipped for location #{location.id || "new"}: " \
                              "#{e.class}: #{scrubbed}")
          end

          # Show-only usage details; never call this from index (it adds queries per location).
          def load_usage_summary(location)
            plans = ::Cartographer::RoutePlan.arel_table
            in_pool = ::Cartographer::LocationsRoutePlan.where(location_id: location.id).select(:route_plan_id)
            @used_in_route_plans = ::Cartographer::RoutePlan
                                   .joins(:race)
                                   .where(plans[:id].in(in_pool.arel)
                                          .or(plans[:start_id].eq(location.id))
                                          .or(plans[:finish_id].eq(location.id)))
                                   .order(active: :desc, created_at: :desc, id: :desc)
                                   .pluck(plans[:id], plans[:name], Race.arel_table[:name], plans[:active])
                                   .map do |id, name, race_name, active|
                                     { id: id, name: name, race_name: race_name, active: active }
                                   end
            @leg_count = ::Cartographer::Leg.where("start_id = :id OR finish_id = :id", id: location.id).count
          end

          def serve_location_image(kind)
            result = ::Cartographer::LocationImageFetcher.call(@location, kind: kind)
            if result.status == :unavailable
              return render_errors("No Street View imagery is available near this location",
                                   status: :not_found, code: "street_view_unavailable")
            end

            response.headers["X-Content-Type-Options"] = "nosniff"
            expires_in 5.minutes, public: false
            send_data result.data, type: result.content_type, disposition: "inline",
                                   filename: "location-#{@location.id}-#{kind}"
          rescue ::Cartographer::LocationImageFetcher::NotGeocodedError => e
            render_errors(e.message, status: :unprocessable_entity, code: "not_geocoded")
          rescue ::Cartographer::GoogleApiClient::MissingApiKeyError => e
            render_errors(e.message, status: :service_unavailable, code: "missing_api_key")
          rescue ::Cartographer::LocationImageFetcher::Error => e
            render_errors(e.message, status: :bad_gateway, code: "image_fetch_failed")
          end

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
