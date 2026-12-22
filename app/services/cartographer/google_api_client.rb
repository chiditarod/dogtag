# frozen_string_literal: true

module Cartographer
  module GoogleApiClient
    HTTP_TIMEOUT_SECONDS = 5
    GOOGLE_RETRY_TIMEOUT_SECONDS = 10
    WEB_RETRY_TIMEOUT_SECONDS = 4
    GOOGLE_QUERIES_PER_SECOND = 10
    FALSE_VALUES = %w[0 false no off].freeze

    class MissingApiKeyError < StandardError; end

    class << self
      def client
        cached_client(:client, retry_timeout: GOOGLE_RETRY_TIMEOUT_SECONDS)
      end

      def web_client
        cached_client(:web_client, retry_timeout: WEB_RETRY_TIMEOUT_SECONDS)
      end

      def http_client
        @http_client ||= HTTPClient.new.tap do |http|
          http.connect_timeout = HTTP_TIMEOUT_SECONDS
          http.send_timeout = HTTP_TIMEOUT_SECONDS
          http.receive_timeout = HTTP_TIMEOUT_SECONDS
        end
      end

      def reset!
        @clients = nil
        @http_client = nil
      end

      def scrub_secrets(text)
        scrubbed = text.to_s
        api_key = ENV.fetch("GOOGLE_API_KEY", nil)
        scrubbed = scrubbed.gsub(api_key, "[FILTERED]") if api_key.present?
        scrubbed.gsub(/([?&]key=)[^&\s"']+/i, '\1[FILTERED]')
      end

      def mock_map_enabled?
        return false if Rails.env.production?

        raw = ENV.fetch("MOCK_MAP", nil)&.strip&.downcase
        return false if raw.blank?

        FALSE_VALUES.exclude?(raw)
      end

      private

      def cached_client(slot, retry_timeout:)
        require "google_maps_service"
        key = ENV.fetch("GOOGLE_API_KEY", nil)
        raise MissingApiKeyError, "GOOGLE_API_KEY env var is required to use Google API" if key.blank?

        @clients ||= {}
        entry = @clients[slot]
        if entry.nil? || entry[:key] != key
          instance = GoogleMapsService::Client.new(
            key: key,
            retry_timeout: retry_timeout,
            queries_per_second: GOOGLE_QUERIES_PER_SECOND
          )
          @clients[slot] = { key: key, client: instance }
        end

        @clients[slot][:client]
      end
    end
  end
end
