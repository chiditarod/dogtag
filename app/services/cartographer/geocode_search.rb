# frozen_string_literal: true

require "zlib"

module Cartographer
  module GeocodeSearch
    class Error < StandardError; end

    MOCK_BASE_LAT = 41.893
    MOCK_BASE_LNG = -87.673
    MOCK_SPREAD = 0.015

    module_function

    def call(query)
      trimmed = query.to_s.strip
      return [] if trimmed.empty?

      return mock_results(trimmed) if GoogleApiClient.mock_map_enabled?

      google_results(trimmed)
    rescue GoogleApiClient::MissingApiKeyError
      raise
    rescue StandardError => e
      scrubbed = GoogleApiClient.scrub_secrets(e.message)
      Rails.logger.error("Cartographer geocode search failed: #{e.class}: #{scrubbed}")
      raise Error, scrubbed
    end

    def mock_results(query)
      lat, lng = mock_coordinates(query.downcase)
      [
        {
          formatted_address: "#{query}, Chicago, IL 60601, USA",
          name: query,
          street_address: "123 #{query} St",
          city: "Chicago",
          state: "IL",
          zip: "60601",
          country: "US",
          lat: lat,
          lng: lng
        }
      ]
    end

    def mock_coordinates(seed_text)
      hash = Zlib.crc32(seed_text)
      lat_step = ((((hash & 0xFFFF) / 65_535.0) * 2.0) - 1.0)
      lng_step = (((((hash >> 16) & 0xFFFF) / 65_535.0) * 2.0) - 1.0)
      [
        (MOCK_BASE_LAT + (lat_step * MOCK_SPREAD)).round(6),
        (MOCK_BASE_LNG + (lng_step * MOCK_SPREAD)).round(6)
      ]
    end

    def google_results(query)
      response = GoogleApiClient.web_client.geocode(query)
      Array(response).map do |result|
        components = result[:address_components] || []
        geo = result.dig(:geometry, :location) || {}

        {
          formatted_address: result[:formatted_address],
          name: result[:formatted_address]&.split(",")&.first,
          street_address: extract_component(components, "street_number", "route"),
          city: find_component(components, "locality"),
          state: find_component(components, "administrative_area_level_1", short: true),
          zip: find_component(components, "postal_code"),
          country: find_component(components, "country", short: true),
          lat: geo[:lat],
          lng: geo[:lng]
        }
      end
    end

    def extract_component(components, *types)
      types.filter_map { |type| find_component(components, type) }.join(" ").presence
    end

    def find_component(components, type, short: false)
      component = components.find { |item| item[:types]&.include?(type) }
      return nil unless component

      short ? component[:short_name] : component[:long_name]
    end
  end
end
