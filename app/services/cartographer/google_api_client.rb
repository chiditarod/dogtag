# frozen_string_literal: true

module Cartographer
  module GoogleApiClient
    HTTP_TIMEOUT_SECONDS = 5
    GOOGLE_RETRY_TIMEOUT_SECONDS = 10
    GOOGLE_QUERIES_PER_SECOND = 10

    class MissingApiKeyError < StandardError; end

    class << self
      def client
        key = ENV.fetch("GOOGLE_API_KEY", nil)
        raise MissingApiKeyError, "GOOGLE_API_KEY env var is required to use Google API" if key.blank?

        if @client.nil? || @client_key != key
          require "google_maps_service"
          @client = GoogleMapsService::Client.new(
            key: key,
            retry_timeout: GOOGLE_RETRY_TIMEOUT_SECONDS,
            queries_per_second: GOOGLE_QUERIES_PER_SECOND
          )
          @client_key = key
        end

        @client
      end

      def http_client
        @http_client ||= HTTPClient.new.tap do |http|
          http.connect_timeout = HTTP_TIMEOUT_SECONDS
          http.send_timeout = HTTP_TIMEOUT_SECONDS
          http.receive_timeout = HTTP_TIMEOUT_SECONDS
        end
      end

      def reset!
        @client = nil
        @client_key = nil
        @http_client = nil
      end

      def scrub_secrets(text)
        scrubbed = text.to_s
        api_key = ENV.fetch("GOOGLE_API_KEY", nil)
        scrubbed = scrubbed.gsub(api_key, "[FILTERED]") if api_key.present?
        scrubbed.gsub(/([?&]key=)[^&\s"']+/i, '\1[FILTERED]')
      end

      def mock_map_enabled?
        ENV["MOCK_MAP"].present? && !Rails.env.production?
      end
    end
  end
end
