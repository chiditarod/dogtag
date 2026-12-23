# frozen_string_literal: true

require "csv"

module Api
  module V1
    module Staff
      module Cartographer
        class RoutesController < BaseController
          before_action :load_route_plan
          before_action :load_route, only: %i[show update destroy map_image]

          def index
            @routes = @route_plan.routes.complete.to_a
            @legs_by_route_id, @locations_by_id = ::Cartographer::RouteLegsPreloader.call(@routes.map(&:id))
          end

          def show
            @include_details = true
          end

          def create
            route_input = params[:route].is_a?(ActionController::Parameters) ? params[:route] : ActionController::Parameters.new
            intermediate_ids = Array(route_input[:location_ids]).map(&:to_i)
            full_ids = [@route_plan.start_id, *intermediate_ids, @route_plan.finish_id]

            pool_ids = @route_plan.location_ids
            invalid = full_ids - pool_ids
            if invalid.any?
              return render_errors("Locations not in route plan pool: #{invalid.join(", ")}",
                                   code: "invalid_locations")
            end

            legs = resolve_legs(full_ids)
            return if performed?

            fingerprint = ::Cartographer::Route.fingerprint_for_leg_ids(legs.map(&:id))
            if @route_plan.routes.exists?(leg_sequence_fingerprint: fingerprint)
              return render_errors("A route with this exact stop sequence already exists", code: "duplicate_route")
            end

            selected = route_input.key?(:selected) ? cast_bool?(route_input[:selected]) : false
            @route = nil
            ::Cartographer::Route.transaction do
              @route = @route_plan.routes.build(custom: true, name: route_input[:name].presence, selected: selected)
              legs.each_with_index { |leg, idx| @route.legs_routes.build(leg: leg, position: idx + 1) }
              @route.save!
            end

            @include_details = true
            render :show, status: :created
          end

          def update
            @route.update!(params.expect(route: %i[name selected notes]))
            @include_details = false
            render :show
          end

          def destroy
            was_generated = !@route.custom?
            @route.destroy!
            # Rarity is relative to the remaining generated routes, so deleting one re-ranks them.
            if was_generated && @route_plan.routes.complete.exists?(custom: false)
              ::Cartographer::RouteRanker.call(@route_plan)
            end
            head :no_content
          end

          def bulk_select
            return render_errors("ids must be an array", status: :bad_request) unless params[:ids].is_a?(Array)

            ids = params[:ids].map(&:to_i).uniq
            matching_ids = @route_plan.routes.where(id: ids).pluck(:id)

            ::Cartographer::Route.transaction do
              # rubocop:disable Rails/SkipsModelValidations
              @route_plan.routes.where(selected: true).where.not(id: matching_ids).update_all(selected: false)
              @route_plan.routes.where(id: matching_ids).update_all(selected: true) if matching_ids.any?
              # rubocop:enable Rails/SkipsModelValidations
            end

            render json: { selected_ids: matching_ids }
          end

          def bulk_destroy
            deleted_count = if cast_bool?(params[:all])
                              @route_plan.routes.delete_all
                            elsif params[:ids].is_a?(Array)
                              @route_plan.routes.where(id: params[:ids].map(&:to_i)).delete_all
                            else
                              return render_errors("Specify all=true or ids array", status: :bad_request)
                            end

            # Rarity is relative to the remaining generated routes, so a partial delete re-ranks them.
            if !cast_bool?(params[:all]) && deleted_count.positive? &&
               @route_plan.routes.complete.exists?(custom: false)
              ::Cartographer::RouteRanker.call(@route_plan)
            end

            render json: { deleted_count: deleted_count }
          end

          def export_csv
            scope = @route_plan.routes.complete.includes(legs_routes: { leg: %i[start finish] })
            if params[:ids].present?
              raw_ids = params[:ids].is_a?(Array) ? params[:ids] : params[:ids].to_s.split(",")
              scope = scope.where(id: raw_ids.map(&:to_i))
            end
            routes = scope.to_a

            csv_content = ::Cartographer::RouteCsvExporter.call(routes, distance_unit: @route_plan.distance_unit)
            send_data csv_content,
                      filename: "route-plan-#{@route_plan.id}-routes.csv",
                      type: "text/csv; charset=utf-8",
                      disposition: "attachment"
          end

          def map_image
            zoom = Integer(params[:zoom].to_s, 10, exception: false)&.clamp(1, 21)
            result = ::Cartographer::RouteMapFetcher.call(@route, zoom: zoom)
            response.headers["X-Content-Type-Options"] = "nosniff"
            expires_in 5.minutes, public: false
            send_data result.data, type: result.content_type, disposition: "inline", filename: "route-#{@route.id}"
          rescue ::Cartographer::RouteMapFetcher::InvalidRouteError => e
            render_errors(e.message, status: :unprocessable_entity, code: "invalid_route")
          rescue ::Cartographer::GoogleApiClient::MissingApiKeyError => e
            render_errors(e.message, status: :service_unavailable, code: "missing_api_key")
          rescue ::Cartographer::RouteMapFetcher::Error => e
            render_errors(e.message, status: :bad_gateway, code: "map_fetch_failed")
          end

          private

          def load_route
            @route = @route_plan.routes.includes(legs_routes: { leg: %i[start finish] }).find(params[:id])
          end

          def resolve_legs(full_ids)
            legs = []
            full_ids.each_cons(2) do |start_id, finish_id|
              leg = ::Cartographer::Leg.find_by(start_id: start_id, finish_id: finish_id)
              unless leg
                start_name = ::Cartographer::Location.find_by(id: start_id)&.name || "ID #{start_id}"
                finish_name = ::Cartographer::Location.find_by(id: finish_id)&.name || "ID #{finish_id}"
                render_errors("No leg exists between #{start_name} and #{finish_name}", code: "missing_leg")
                return []
              end
              legs << leg
            end
            legs
          end
        end
      end
    end
  end
end
