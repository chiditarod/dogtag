# frozen_string_literal: true

module Cartographer
  # Lazily fetches a location's color Static Map or Street View image and caches it in
  # Postgres (Cartographer::LocationImage). Street View is checked first through the free
  # Metadata API; a location Google has no imagery for is stored as a zero-byte
  # "unavailable" row so repeat views never call Google again until the coordinates change.
  module LocationImageFetcher
    class Error < StandardError; end
    class NotGeocodedError < StandardError; end
    class InvalidKindError < StandardError; end

    Result = Data.define(:status, :data, :content_type, :cached)

    STATIC_MAPS_ENDPOINT = "https://maps.googleapis.com/maps/api/staticmap"
    STREET_VIEW_METADATA_ENDPOINT = "https://maps.googleapis.com/maps/api/streetview/metadata"
    STREET_VIEW_IMAGE_ENDPOINT = "https://maps.googleapis.com/maps/api/streetview"
    ALLOWED_CONTENT_TYPES = Cartographer::LocationImage::ALLOWED_CONTENT_TYPES
    UNAVAILABLE_METADATA_STATUSES = %w[ZERO_RESULTS NOT_FOUND].freeze

    module_function

    def call(location, kind:, force_refresh: false)
      kind_str = kind.to_s
      unless Cartographer::LocationImage::KINDS.include?(kind_str)
        raise InvalidKindError, "Unknown location image kind: #{kind_str}"
      end
      raise NotGeocodedError, "Location must be geocoded to fetch an image" unless location.geocoded?

      digest = location.compute_image_digest(kind: kind_str)

      return mock_result(location, kind_str) if GoogleApiClient.mock_map_enabled?

      unless force_refresh
        existing = Cartographer::LocationImage.find_by(location_id: location.id, kind: kind_str)
        return cached_result(existing) if existing&.digest == digest
      end

      api_key = ENV.fetch("GOOGLE_API_KEY", nil)
      if api_key.blank?
        raise GoogleApiClient::MissingApiKeyError, "GOOGLE_API_KEY env var is required to fetch location images"
      end

      if kind_str == "map"
        fetch_map(location, digest: digest, api_key: api_key)
      else
        fetch_street_view(location, digest: digest, api_key: api_key)
      end
    rescue GoogleApiClient::MissingApiKeyError, NotGeocodedError, InvalidKindError
      raise
    rescue StandardError => e
      scrubbed = GoogleApiClient.scrub_secrets(e.message)
      Rails.logger.error(
        "Cartographer location image fetch failed for location #{location&.id} (#{kind}): #{e.class}: #{scrubbed}"
      )
      raise Error, scrubbed, cause: nil
    end

    def build_map_url(location, api_key:)
      parts = [
        "format=jpg",
        "size=640x400",
        "scale=2",
        "zoom=16",
        "maptype=roadmap",
        "markers=color:0xe4002b%7C#{location.lat_lng}",
        "key=#{api_key}"
      ]
      "#{STATIC_MAPS_ENDPOINT}?#{parts.join("&")}"
    end

    def build_street_view_metadata_url(location, api_key:)
      "#{STREET_VIEW_METADATA_ENDPOINT}?location=#{location.lat_lng}&radius=100&source=outdoor&key=#{api_key}"
    end

    def build_street_view_image_url(location, pano_id:, api_key:)
      target = pano_id.present? ? "pano=#{URI.encode_www_form_component(pano_id)}" : "location=#{location.lat_lng}"
      "#{STREET_VIEW_IMAGE_ENDPOINT}?#{target}&size=640x400&return_error_code=true&key=#{api_key}"
    end

    def mock_result(location, kind_str)
      png = if kind_str == "map"
              MockMapRenderer.render_location_map(location)
            else
              MockMapRenderer.render_location_street_view(location)
            end
      Result.new(status: :available, data: png, content_type: "image/png", cached: false)
    end

    def cached_result(image)
      if image.available?
        Result.new(status: :available, data: image.data, content_type: image.content_type, cached: true)
      else
        Result.new(status: :unavailable, data: nil, content_type: nil, cached: true)
      end
    end

    def fetch_map(location, digest:, api_key:)
      response = GoogleApiClient.http_client.get(build_map_url(location, api_key: api_key))
      raise Error, "Static Maps returned HTTP #{response.status}" unless response.status == 200

      store_available(location, "map", digest: digest, response: response, label: "Static Maps")
    end

    def fetch_street_view(location, digest:, api_key:)
      payload = fetch_street_view_metadata(location, api_key: api_key)
      status = payload["status"].to_s
      unavailable = UNAVAILABLE_METADATA_STATUSES.include?(status)
      return store_unavailable(location, "street_view", digest: digest) if unavailable
      raise Error, "Street View metadata returned status #{status.presence || "(blank)"}" unless status == "OK"

      url = build_street_view_image_url(location, pano_id: payload["pano_id"], api_key: api_key)
      response = GoogleApiClient.http_client.get(url)
      return store_unavailable(location, "street_view", digest: digest) if response.status == 404
      raise Error, "Street View returned HTTP #{response.status}" unless response.status == 200

      store_available(location, "street_view", digest: digest, response: response, label: "Street View")
    end

    def fetch_street_view_metadata(location, api_key:)
      response = GoogleApiClient.http_client.get(build_street_view_metadata_url(location, api_key: api_key))
      raise Error, "Street View metadata returned HTTP #{response.status}" unless response.status == 200

      payload = begin
        JSON.parse(response.body.to_s)
      rescue JSON::ParserError
        raise Error, "Street View metadata returned invalid JSON"
      end
      raise Error, "Street View metadata returned invalid JSON" unless payload.is_a?(Hash)

      payload
    end

    def store_available(location, kind_str, digest:, response:, label:)
      content_type = response_content_type(response)
      unless ALLOWED_CONTENT_TYPES.include?(content_type)
        raise Error, "Unexpected #{label} content type: #{content_type}"
      end

      body = response.body.to_s.b
      raise Error, "#{label} returned an empty image" if body.empty?

      Cartographer::LocationImage.enforce_storage_cap!(incoming_bytes: body.bytesize)
      store_image(location, kind_str, status: "available", data: body, content_type: content_type, digest: digest)
      Result.new(status: :available, data: body, content_type: content_type, cached: false)
    end

    def store_unavailable(location, kind_str, digest:)
      store_image(location, kind_str, status: "unavailable", data: nil, content_type: nil, digest: digest)
      Result.new(status: :unavailable, data: nil, content_type: nil, cached: false)
    end

    def response_content_type(response)
      raw = response.headers["Content-Type"] || response.headers["content-type"] || response.content_type
      raw.to_s.split(";").first.to_s.strip.downcase
    end

    def store_image(location, kind_str, status:, data:, content_type:, digest:)
      attributes = {
        status: status,
        data: data,
        content_type: content_type,
        byte_size: data ? data.bytesize : 0,
        digest: digest,
        fetched_at: Time.current
      }
      Cartographer::LocationImage.transaction(requires_new: true) do
        image = Cartographer::LocationImage.find_or_initialize_by(location_id: location.id, kind: kind_str)
        image.update!(attributes)
      end
    rescue ActiveRecord::RecordNotUnique
      update_winning_row(location, kind_str, attributes)
    rescue ActiveRecord::RecordInvalid => e
      # A concurrent insert can land after find_or_initialize_by but before the uniqueness validation runs.
      raise unless kind_taken_only?(e.record)

      update_winning_row(location, kind_str, attributes)
    end

    def update_winning_row(location, kind_str, attributes)
      Cartographer::LocationImage.find_by!(location_id: location.id, kind: kind_str).update!(attributes)
    end

    def kind_taken_only?(record)
      record.errors.size == 1 && record.errors.of_kind?(:kind, :taken)
    end
  end
end
