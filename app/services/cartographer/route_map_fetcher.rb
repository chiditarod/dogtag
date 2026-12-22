# frozen_string_literal: true

module Cartographer
  module RouteMapFetcher
    class Error < StandardError; end
    class InvalidRouteError < StandardError; end

    Result = Data.define(:data, :content_type, :cached)
    ALLOWED_CONTENT_TYPES = Cartographer::RouteMap::ALLOWED_CONTENT_TYPES
    STATIC_MAPS_ENDPOINT = "https://maps.googleapis.com/maps/api/staticmap"
    # Skip S and F so intermediate pins never collide with Start/Finish labels.
    MARKER_LABELS = (("1".."9").to_a + (("A".."Z").to_a - %w[F S])).freeze
    HIGH_CONTRAST_BW_STYLES = [
      "feature:all%7Csaturation:-100",
      "feature:landscape%7Celement:geometry%7Ccolor:0xffffff",
      "feature:poi%7Cvisibility:off",
      "feature:transit%7Cvisibility:off",
      "feature:poi.park%7Cvisibility:on",
      "feature:poi.park%7Celement:geometry%7Ccolor:0xececec",
      "feature:water%7Celement:geometry%7Ccolor:0xd0d0d0",
      "feature:road.local%7Celement:geometry.fill%7Ccolor:0xffffff",
      "feature:road.local%7Celement:geometry.stroke%7Ccolor:0x666666%7Cweight:1",
      "feature:road.arterial%7Celement:geometry.fill%7Ccolor:0xffffff",
      "feature:road.arterial%7Celement:geometry.stroke%7Ccolor:0x000000%7Cweight:2",
      "feature:road.highway%7Celement:geometry.fill%7Ccolor:0xd8d8d8",
      "feature:road.highway%7Celement:geometry.stroke%7Ccolor:0x000000%7Cweight:2.5",
      "feature:road%7Celement:labels.text.fill%7Ccolor:0x000000",
      "feature:road%7Celement:labels.text.stroke%7Ccolor:0xffffff%7Cweight:3",
      "feature:administrative%7Celement:labels.text.fill%7Ccolor:0x222222",
      "feature:administrative%7Celement:labels.text.stroke%7Ccolor:0xffffff%7Cweight:3"
    ].freeze

    module_function

    def call(route, zoom: nil)
      raise InvalidRouteError, "Route must be complete to render a map" unless route.complete

      digest = route.compute_map_digest(zoom: zoom)
      raise InvalidRouteError, "Route locations must be geocoded to render a map" unless digest

      if GoogleApiClient.mock_map_enabled?
        return Result.new(data: MockMapRenderer.render(route), content_type: "image/png", cached: false)
      end

      is_default_zoom = zoom.nil?
      if is_default_zoom
        existing = route.route_map
        if existing&.digest == digest
          return Result.new(data: existing.data, content_type: existing.content_type, cached: true)
        end
      end

      fetch_and_store(route, digest: digest, zoom: zoom, cache: is_default_zoom)
    rescue GoogleApiClient::MissingApiKeyError, InvalidRouteError
      raise
    rescue StandardError => e
      scrubbed = GoogleApiClient.scrub_secrets(e.message)
      Rails.logger.error("Cartographer map fetch failed for route #{route.id}: #{e.class}: #{scrubbed}")
      raise Error, scrubbed, cause: nil
    end

    def build_static_map_url(route, zoom:, api_key:)
      stops = route.ordered_stops
      start_stop = stops.first
      finish_stop = stops.last
      intermediates = stops.size > 2 ? stops[1...-1] : []

      parts = [
        "format=jpg",
        "size=640x480",
        "scale=2"
      ]
      parts << "zoom=#{zoom}" if zoom.present?
      parts.concat(HIGH_CONTRAST_BW_STYLES.map { |rule| "style=#{rule}" })
      parts << "path=color:0x00000099%7Cweight:3%7C#{stops.map(&:lat_lng).join("%7C")}" if stops.size >= 2
      parts << "markers=color:0x000000%7Clabel:S%7C#{start_stop.lat_lng}"
      intermediates.each_with_index do |stop, idx|
        label = marker_label(idx)
        parts << if label
                   "markers=color:0xffffff%7Clabel:#{label}%7C#{stop.lat_lng}"
                 else
                   "markers=color:0xffffff%7C#{stop.lat_lng}"
                 end
      end
      parts << "markers=color:0x000000%7Clabel:F%7C#{finish_stop.lat_lng}"
      parts << "key=#{api_key}"

      "#{STATIC_MAPS_ENDPOINT}?#{parts.join("&")}"
    end

    def marker_label(index)
      return nil if index.negative?

      MARKER_LABELS[index]
    end

    def fetch_and_store(route, digest:, zoom:, cache: true)
      api_key = ENV.fetch("GOOGLE_API_KEY", nil)
      if api_key.blank?
        raise GoogleApiClient::MissingApiKeyError, "GOOGLE_API_KEY env var is required to fetch route maps"
      end

      url = build_static_map_url(route, zoom: zoom, api_key: api_key)
      response = GoogleApiClient.http_client.get(url)
      raise Error, "Static Maps returned HTTP #{response.status}" unless response.status == 200

      content_type = response.headers["Content-Type"].to_s.split(";").first.to_s.strip.downcase
      raise Error, "Unexpected map content type: #{content_type}" unless ALLOWED_CONTENT_TYPES.include?(content_type)

      body = response.body.to_s.b
      raise Error, "Static Maps returned an empty image" if body.empty?

      if cache
        Cartographer::Export.enforce_storage_cap!(incoming_bytes: body.bytesize)
        store_map(route, content_type: content_type, digest: digest, body: body)
      end

      Result.new(data: body, content_type: content_type, cached: false)
    end

    def store_map(route, content_type:, digest:, body:)
      Cartographer::RouteMap.transaction(requires_new: true) do
        map = Cartographer::RouteMap.find_or_initialize_by(route_id: route.id)
        map.update!(content_type: content_type, digest: digest, data: body, fetched_at: Time.current)
      end
    rescue ActiveRecord::RecordNotUnique
      Cartographer::RouteMap.find_by!(route_id: route.id)
                            .update!(content_type: content_type, digest: digest, data: body, fetched_at: Time.current)
    end
  end
end
