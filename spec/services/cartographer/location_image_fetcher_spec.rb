# frozen_string_literal: true

require "spec_helper"

describe Cartographer::LocationImageFetcher do
  around do |example|
    original_key = ENV.fetch("GOOGLE_API_KEY", nil)
    original_mock = ENV.fetch("MOCK_MAP", nil)
    Cartographer::GoogleApiClient.reset!
    example.run
  ensure
    ENV["GOOGLE_API_KEY"] = original_key
    ENV["MOCK_MAP"] = original_mock
    Cartographer::GoogleApiClient.reset!
  end

  let(:api_key) { "SecretImageKey123" }
  let(:location) { FactoryBot.create(:cartographer_location, lat: 41.88, lng: -87.63) }
  let(:jpeg_bytes) { "\xff\xd8\xfffake-jpeg-bytes".b }
  let(:map_endpoint) { described_class::STATIC_MAPS_ENDPOINT }
  let(:metadata_endpoint) { described_class::STREET_VIEW_METADATA_ENDPOINT }
  let(:image_endpoint) { described_class::STREET_VIEW_IMAGE_ENDPOINT }

  before do
    ENV.delete("MOCK_MAP")
    ENV["GOOGLE_API_KEY"] = api_key
  end

  def image_response(body: jpeg_bytes, content_type: "image/jpeg", status: 200)
    { status: status, body: body, headers: { "Content-Type" => content_type } }
  end

  def json_response(payload, status: 200)
    body = payload.is_a?(String) ? payload : payload.to_json
    { status: status, body: body, headers: { "Content-Type" => "application/json" } }
  end

  def stub_map(response = image_response)
    stub_request(:get, map_endpoint).with(query: hash_including({})).to_return(response)
  end

  def stub_metadata(payload, status: 200)
    stub_request(:get,
                 metadata_endpoint).with(query: hash_including({})).to_return(json_response(payload, status: status))
  end

  def stored(kind)
    Cartographer::LocationImage.find_by(location_id: location.id, kind: kind)
  end

  def png_dimensions(data)
    data.byteslice(16, 8).unpack("NN")
  end

  describe "map" do
    it "builds a color roadmap Static Maps URL with a Chicago-star-red marker and no B&W styles" do
      url = described_class.build_map_url(location, api_key: "test-key")
      expect(url).to start_with("#{map_endpoint}?")
      expect(url).to include(
        "format=jpg", "size=640x400", "scale=2", "zoom=16", "maptype=roadmap",
        "markers=color:0xe4002b%7C#{location.lat_lng}", "key=test-key"
      )
      expect(url).not_to include("style=", "saturation")
    end

    it "fetches, stores, serves cache hits, busts on coordinate change and refetches on force_refresh" do
      stub = stub_map

      first = described_class.call(location, kind: :map)
      expect(first).to have_attributes(status: :available, data: jpeg_bytes, content_type: "image/jpeg", cached: false)
      expect(
        a_request(:get, map_endpoint).with(
          query: hash_including(
            "format" => "jpg", "size" => "640x400", "scale" => "2", "zoom" => "16", "maptype" => "roadmap",
            "markers" => "color:0xe4002b|#{location.lat_lng}", "key" => api_key
          )
        )
      ).to have_been_made.once

      image = stored("map")
      expect(image).to have_attributes(
        status: "available", content_type: "image/jpeg", byte_size: jpeg_bytes.bytesize,
        digest: location.compute_image_digest(kind: "map")
      )
      expect(image.data).to eq(jpeg_bytes)

      second = described_class.call(location, kind: "map")
      expect(second).to have_attributes(status: :available, data: jpeg_bytes, content_type: "image/jpeg", cached: true)
      expect(stub).to have_been_requested.once

      location.update!(lat: 41.89)
      third = described_class.call(location, kind: :map)
      expect(third.cached).to be(false)
      expect(stub).to have_been_requested.twice
      expect(stored("map").digest).to eq(location.compute_image_digest(kind: "map"))

      refreshed = described_class.call(location, kind: :map, force_refresh: true)
      expect(refreshed.cached).to be(false)
      expect(stub).to have_been_requested.times(3)
      expect(Cartographer::LocationImage.where(location_id: location.id, kind: "map").count).to eq(1)
    end

    it "enforces the location image storage cap before storing" do
      stub_map
      allow(Cartographer::LocationImage).to receive(:enforce_storage_cap!).and_call_original

      described_class.call(location, kind: :map)

      expect(Cartographer::LocationImage).to have_received(:enforce_storage_cap!)
        .with(incoming_bytes: jpeg_bytes.bytesize)
    end

    it "raises Error on a non-200 response, an unexpected content type or an empty body without storing" do
      stub_map(image_response(status: 500, body: "oops", content_type: "text/plain"))
      expect { described_class.call(location, kind: :map) }.to raise_error(described_class::Error, /HTTP 500/)

      stub_map(image_response(body: "<html></html>", content_type: "text/html; charset=UTF-8"))
      expect do
        described_class.call(location, kind: :map)
      end.to raise_error(described_class::Error, %r{content type: text/html})

      stub_map(image_response(body: ""))
      expect { described_class.call(location, kind: :map) }.to raise_error(described_class::Error, /empty image/)

      expect(stored("map")).to be_nil
    end

    it "scrubs the API key from errors and logs and drops the cause" do
      stub_request(:get, map_endpoint).with(query: hash_including({}))
                                      .to_raise(StandardError.new("GET #{map_endpoint}?key=#{api_key} timeout"))
      allow(Rails.logger).to receive(:error)

      expect { described_class.call(location, kind: :map) }.to raise_error(described_class::Error) do |error|
        expect(error.message).not_to include(api_key)
        expect(error.message).to include("[FILTERED]")
        expect(error.cause).to be_nil
      end
      logged_safely = a_string_including("[FILTERED]").and(satisfy { |msg| msg.exclude?(api_key) })
      expect(Rails.logger).to have_received(:error).with(logged_safely)
    end

    it "retries as an update when a concurrent insert wins the unique index" do
      stub_map
      FactoryBot.create(:cartographer_location_image, location: location, kind: "map", digest: "stale-digest")
      allow(Cartographer::LocationImage).to receive(:find_or_initialize_by).and_raise(ActiveRecord::RecordNotUnique)

      result = described_class.call(location, kind: :map)

      expect(result).to have_attributes(status: :available, cached: false)
      image = stored("map")
      expect(image.digest).to eq(location.compute_image_digest(kind: "map"))
      expect(image.data).to eq(jpeg_bytes)
      expect(Cartographer::LocationImage.where(location_id: location.id, kind: "map").count).to eq(1)
    end
  end

  describe "concurrent insert between lookup and validation" do
    it "updates the winning row instead of failing on the uniqueness validation" do
      stub_map
      # The lookup saw no row; the winner commits before update!'s uniqueness validation runs.
      FactoryBot.create(:cartographer_location_image, location: location, kind: "map", digest: "stale-digest")
      allow(Cartographer::LocationImage).to receive(:find_or_initialize_by)
        .and_return(Cartographer::LocationImage.new(location_id: location.id, kind: "map"))

      result = described_class.call(location, kind: :map)

      expect(result).to have_attributes(status: :available, cached: false)
      expect(stored("map").digest).to eq(location.compute_image_digest(kind: "map"))
      expect(Cartographer::LocationImage.where(location_id: location.id, kind: "map").count).to eq(1)
    end
  end

  describe "street_view" do
    it "checks metadata, fetches the image by pano id and serves the cached image" do
      metadata = stub_metadata({ status: "OK", pano_id: "pano/abc+1" })
      image = stub_request(:get, image_endpoint).with(query: hash_including({})).to_return(image_response)

      result = described_class.call(location, kind: :street_view)
      expect(result).to have_attributes(status: :available, data: jpeg_bytes, content_type: "image/jpeg", cached: false)
      expect(
        a_request(:get, metadata_endpoint).with(
          query: { "location" => location.lat_lng, "radius" => "100", "source" => "outdoor", "key" => api_key }
        )
      ).to have_been_made.once
      expect(
        a_request(:get, image_endpoint).with(
          query: { "pano" => "pano/abc+1", "size" => "640x400", "return_error_code" => "true", "key" => api_key }
        )
      ).to have_been_made.once
      expect(stored("street_view")).to have_attributes(status: "available", byte_size: jpeg_bytes.bytesize)

      cached = described_class.call(location, kind: :street_view)
      expect(cached).to have_attributes(status: :available, data: jpeg_bytes, cached: true)
      expect(metadata).to have_been_requested.once
      expect(image).to have_been_requested.once
    end

    it "encodes the pano id and falls back to the location when metadata has no pano id" do
      url = described_class.build_street_view_image_url(location, pano_id: "a b&c", api_key: "k")
      expect(url).to eq("#{image_endpoint}?pano=a+b%26c&size=640x400&return_error_code=true&key=k")

      stub_metadata({ status: "OK" })
      stub_request(:get, image_endpoint).with(query: hash_including({})).to_return(image_response)

      described_class.call(location, kind: :street_view)

      expect(
        a_request(:get, image_endpoint).with(
          query: { "location" => location.lat_lng, "size" => "640x400", "return_error_code" => "true",
                   "key" => api_key }
        )
      ).to have_been_made.once
    end

    %w[ZERO_RESULTS NOT_FOUND].each do |status|
      it "negative-caches metadata #{status} and answers repeats from the cache" do
        metadata = stub_metadata({ status: status })
        image = stub_request(:get, image_endpoint).with(query: hash_including({}))

        result = described_class.call(location, kind: :street_view)
        expect(result).to have_attributes(status: :unavailable, data: nil, content_type: nil, cached: false)
        expect(stored("street_view")).to have_attributes(
          status: "unavailable", data: nil, content_type: nil, byte_size: 0,
          digest: location.compute_image_digest(kind: "street_view")
        )

        repeat = described_class.call(location, kind: :street_view)
        expect(repeat).to have_attributes(status: :unavailable, data: nil, content_type: nil, cached: true)
        expect(metadata).to have_been_requested.once
        expect(image).not_to have_been_requested
      end
    end

    it "negative-caches an image HTTP 404" do
      stub_metadata({ status: "OK", pano_id: "pano123" })
      image = stub_request(:get, image_endpoint).with(query: hash_including({}))
                                                .to_return(image_response(status: 404, body: "",
                                                                          content_type: "text/plain"))

      result = described_class.call(location, kind: :street_view)
      expect(result).to have_attributes(status: :unavailable, cached: false)
      expect(stored("street_view")).to have_attributes(status: "unavailable", data: nil, byte_size: 0)

      expect(described_class.call(location, kind: :street_view)).to have_attributes(status: :unavailable, cached: true)
      expect(image).to have_been_requested.once
    end

    it "refetches a negative-cached location on force_refresh" do
      FactoryBot.create(:cartographer_location_image, :street_view, :unavailable, location: location)
      metadata = stub_metadata({ status: "OK", pano_id: "pano123" })
      stub_request(:get, image_endpoint).with(query: hash_including({})).to_return(image_response)

      expect(described_class.call(location, kind: :street_view)).to have_attributes(status: :unavailable, cached: true)
      expect(metadata).not_to have_been_requested

      result = described_class.call(location, kind: :street_view, force_refresh: true)
      expect(result).to have_attributes(status: :available, cached: false)
      expect(stored("street_view")).to have_attributes(status: "available", byte_size: jpeg_bytes.bytesize)
    end

    [
      ["REQUEST_DENIED", { status: "REQUEST_DENIED", error_message: "bad key" }, 200],
      ["OVER_QUERY_LIMIT", { status: "OVER_QUERY_LIMIT" }, 200],
      ["UNKNOWN_ERROR", { status: "UNKNOWN_ERROR" }, 200],
      ["HTTP 500", { status: "OK" }, 500],
      ["invalid JSON", "not json{", 200],
      ["a non-object JSON body", "[]", 200]
    ].each do |label, payload, http_status|
      it "raises Error without negative-caching on #{label}" do
        stub_metadata(payload, status: http_status)
        image = stub_request(:get, image_endpoint).with(query: hash_including({}))

        expect { described_class.call(location, kind: :street_view) }.to raise_error(described_class::Error)
        expect(stored("street_view")).to be_nil
        expect(image).not_to have_been_requested
      end
    end

    it "raises Error on an unexpected image content type or empty body" do
      stub_metadata({ status: "OK", pano_id: "pano123" })
      stub_request(:get, image_endpoint).with(query: hash_including({}))
                                        .to_return(image_response(body: "{}", content_type: "application/json"))
      expect do
        described_class.call(location, kind: :street_view)
      end.to raise_error(described_class::Error, /content type/)

      stub_request(:get, image_endpoint).with(query: hash_including({})).to_return(image_response(body: ""))
      expect do
        described_class.call(location, kind: :street_view)
      end.to raise_error(described_class::Error, /empty image/)

      stub_request(:get, image_endpoint).with(query: hash_including({}))
                                        .to_return(image_response(status: 503, body: "", content_type: "text/plain"))
      expect { described_class.call(location, kind: :street_view) }.to raise_error(described_class::Error, /HTTP 503/)

      expect(stored("street_view")).to be_nil
    end
  end

  describe "argument and configuration errors" do
    it "raises InvalidKindError for an unknown kind" do
      expect { described_class.call(location, kind: :satellite) }.to raise_error(described_class::InvalidKindError)
    end

    it "raises NotGeocodedError for a location without coordinates" do
      ungeocoded = FactoryBot.create(:cartographer_location, lat: nil, lng: nil)
      expect { described_class.call(ungeocoded, kind: :map) }.to raise_error(described_class::NotGeocodedError)
    end

    it "raises MissingApiKeyError without a key and makes no request" do
      ENV.delete("GOOGLE_API_KEY")
      expect do
        described_class.call(location, kind: :street_view)
      end.to raise_error(Cartographer::GoogleApiClient::MissingApiKeyError)
      expect(a_request(:any, /maps\.googleapis\.com/)).not_to have_been_made
    end
  end

  describe "MOCK_MAP" do
    it "renders deterministic 480x300 color PNGs for both kinds without HTTP or an API key" do
      ENV["MOCK_MAP"] = "1"
      ENV.delete("GOOGLE_API_KEY")
      allow(Rails.env).to receive(:production?).and_return(false)
      expect(Cartographer::GoogleApiClient).not_to receive(:http_client)

      map = described_class.call(location, kind: :map)
      street = described_class.call(location, kind: :street_view)

      [map, street].each do |result|
        expect(result).to have_attributes(status: :available, content_type: "image/png", cached: false)
        expect(result.data.byteslice(0, 8)).to eq("\x89PNG\r\n\x1a\n".b)
        expect(png_dimensions(result.data)).to eq([480, 300])
        expect(result.data.byteslice(24, 2).unpack("CC")).to eq([8, 2])
      end
      expect(map.data).not_to eq(street.data)
      expect(described_class.call(location, kind: :map).data).to eq(map.data)
      expect(described_class.call(location, kind: :street_view).data).to eq(street.data)

      other = FactoryBot.create(:cartographer_location, lat: 41.95, lng: -87.70)
      expect(described_class.call(other, kind: :map).data).not_to eq(map.data)
      expect(described_class.call(other, kind: :street_view).data).not_to eq(street.data)
      expect(Cartographer::LocationImage.count).to eq(0)
    end

    it "ignores MOCK_MAP in production" do
      ENV["MOCK_MAP"] = "1"
      allow(Rails.env).to receive(:production?).and_return(true)
      stub = stub_map

      result = described_class.call(location, kind: :map)

      expect(result).to have_attributes(status: :available, content_type: "image/jpeg")
      expect(stub).to have_been_requested.once
    end
  end
end
