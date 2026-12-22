# frozen_string_literal: true

require "spec_helper"

describe Cartographer::RouteMapFetcher do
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

  let(:start_loc) { FactoryBot.create(:cartographer_location, lat: 41.88, lng: -87.63) }
  let(:finish_loc) { FactoryBot.create(:cartographer_location, lat: 41.90, lng: -87.65) }
  let(:plan) do
    p = FactoryBot.create(:cartographer_route_plan, start: start_loc, finish: finish_loc, num_stops: 0)
    p.locations << [start_loc, finish_loc]
    p
  end
  let(:route) do
    leg = Cartographer::Leg.create!(start: start_loc, finish: finish_loc, distance: 1609.34)
    r = plan.routes.build(custom: true, complete: true)
    r.legs_routes.build(leg: leg, position: 1)
    r.save!
    r
  end

  it "builds a high-contrast B&W Static Maps URL with style rules, path, and black/white markers" do
    url = described_class.build_static_map_url(route, zoom: nil, api_key: "test-key")
    expect(url).to include(
      "format=jpg", "size=640x480", "scale=2", "key=test-key",
      "style=feature:all%7Csaturation:-100",
      "style=feature:landscape%7Celement:geometry%7Ccolor:0xffffff",
      "style=feature:poi.park%7Cvisibility:on",
      "style=feature:road.arterial%7Celement:geometry.stroke%7Ccolor:0x000000%7Cweight:2",
      "path=color:0x00000099%7Cweight:3%7C#{start_loc.lat_lng}%7C#{finish_loc.lat_lng}",
      "markers=color:0x000000%7Clabel:S%7C#{start_loc.lat_lng}",
      "markers=color:0x000000%7Clabel:F%7C#{finish_loc.lat_lng}"
    )
    expect(url).not_to include("zoom=", "label:1", "grn-stars", "red-stars")

    explicit = described_class.build_static_map_url(route, zoom: 12, api_key: "test-key")
    expect(explicit).to include("zoom=12")

    expect(described_class::MARKER_LABELS).not_to include("F", "S")
    expect(described_class::MARKER_LABELS.size).to eq(33)
    expect(described_class.marker_label(14)).to eq("G")
    expect(described_class.marker_label(26)).to eq("T")
    expect(described_class.marker_label(-1)).to be_nil

    mid_loc = FactoryBot.create(:cartographer_location, lat: 41.89, lng: -87.64)
    multi_plan = FactoryBot.create(:cartographer_route_plan, start: start_loc, finish: finish_loc, num_stops: 1)
    multi_plan.locations << [start_loc, mid_loc, finish_loc]
    leg1 = Cartographer::Leg.create!(start: start_loc, finish: mid_loc, distance: 1000)
    leg2 = Cartographer::Leg.create!(start: mid_loc, finish: finish_loc, distance: 1100)
    multi_route = multi_plan.routes.build(complete: true)
    multi_route.legs_routes.build(leg: leg1, position: 1)
    multi_route.legs_routes.build(leg: leg2, position: 2)
    multi_route.save!

    multi_url = described_class.build_static_map_url(multi_route.reload, zoom: nil, api_key: "test-key")
    expect(multi_url).to include(
      "path=color:0x00000099%7Cweight:3%7C#{start_loc.lat_lng}%7C#{mid_loc.lat_lng}%7C#{finish_loc.lat_lng}",
      "markers=color:0xffffff%7Clabel:1%7C#{mid_loc.lat_lng}"
    )
  end

  it "returns a rendered 480x360 PNG reflecting coordinates in non-production mock mode without hitting HTTP" do
    ENV["MOCK_MAP"] = "1"
    allow(Rails.env).to receive(:production?).and_return(false)
    expect(Cartographer::GoogleApiClient).not_to receive(:http_client)

    result = described_class.call(route)
    expect(result.content_type).to eq("image/png")
    expect(result.cached).to be(false)
    expect(result.data.byteslice(0, 8)).to eq("\x89PNG\r\n\x1a\n".b)
    width, height = result.data.byteslice(16, 8).unpack("NN")
    expect([width, height]).to eq([480, 360])

    # Coincident coordinates render safely without divide-by-zero and produce a distinct image.
    finish_loc.update!(lat: start_loc.lat, lng: start_loc.lng)
    coincident = described_class.call(route.reload)
    expect(coincident.data.byteslice(0, 8)).to eq("\x89PNG\r\n\x1a\n".b)
    expect(coincident.data).not_to eq(result.data)
  end

  it "fetches, caches, serves cache hits, busts on coordinate change, and scrubs secrets on errors" do
    ENV.delete("MOCK_MAP")
    ENV["GOOGLE_API_KEY"] = "SecretMapKey123"
    jpeg_bytes = "\xff\xd8\xfffake-jpeg".b
    ok_response = instance_double(
      HTTP::Message,
      status: 200,
      headers: { "Content-Type" => "image/jpeg" },
      body: jpeg_bytes
    )
    http = instance_double(HTTPClient)
    allow(Cartographer::GoogleApiClient).to receive(:http_client).and_return(http)
    allow(http).to receive(:get).and_return(ok_response)

    first = described_class.call(route)
    expect(first.cached).to be(false)
    expect(first.content_type).to eq("image/jpeg")
    expect(route.reload.route_map&.digest).to be_present

    second = described_class.call(route)
    expect(second.cached).to be(true)
    expect(http).to have_received(:get).once

    non_default = described_class.call(route, zoom: 12)
    expect(non_default.cached).to be(false)
    expect(http).to have_received(:get).twice
    expect(route.reload.route_map.digest).to eq(route.compute_map_digest(zoom: nil))

    finish_loc.update!(lat: 41.91)
    third = described_class.call(route.reload)
    expect(third.cached).to be(false)
    expect(http).to have_received(:get).exactly(3).times

    allow(http).to receive(:get).and_raise(StandardError, "GET ?key=SecretMapKey123 timeout")
    finish_loc.update!(lat: 41.92)
    expect { described_class.call(route.reload) }.to raise_error(described_class::Error) do |error|
      expect(error.message).not_to include("SecretMapKey123")
      expect(error.message).to include("[FILTERED]")
      expect(error.cause).to be_nil
    end
  end

  it "raises InvalidRouteError for incomplete or ungeocoded routes" do
    incomplete = FactoryBot.create(:cartographer_route, route_plan: plan, complete: false)
    expect { described_class.call(incomplete) }.to raise_error(described_class::InvalidRouteError)

    finish_loc.update!(lat: nil, lng: nil)
    expect { described_class.call(route.reload) }.to raise_error(described_class::InvalidRouteError)
  end
end
