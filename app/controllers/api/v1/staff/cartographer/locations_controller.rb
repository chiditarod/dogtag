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
              if address_changed || coords_changed
                @location.location_images.delete_all
                delete_unused_legs(@location.id)
              end
            end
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
