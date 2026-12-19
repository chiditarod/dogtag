# frozen_string_literal: true

module Api
  module V1
    module Staff
      module Cartographer
        class GeocodeSearchController < BaseController
          def show
            query = params[:query].to_s.strip
            return render_errors("Query is required", status: :bad_request) if query.blank?

            @results = ::Cartographer::GeocodeSearch.call(query)
          rescue ::Cartographer::GoogleApiClient::MissingApiKeyError => e
            render_errors(e.message, status: :service_unavailable, code: "missing_api_key")
          rescue ::Cartographer::GeocodeSearch::Error => e
            render_errors(e.message, status: :bad_gateway, code: "geocode_failed")
          end
        end
      end
    end
  end
end
