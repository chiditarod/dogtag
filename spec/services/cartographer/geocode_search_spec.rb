# frozen_string_literal: true

require "google_maps_service"
require "spec_helper"

describe Cartographer::GeocodeSearch do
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

  it "returns empty array for blank query" do
    expect(described_class.call("   ")).to eq([])
  end

  it "returns distinct deterministic mock coordinates for different queries when MOCK_MAP is enabled" do
    ENV["MOCK_MAP"] = "1"
    allow(Rails.env).to receive(:production?).and_return(false)

    results = described_class.call("Cobra Lounge")
    other = described_class.call("Roots Pizza")
    repeat = described_class.call("cobra lounge")

    expect(results.size).to eq(1)
    expect(results.first).to include(city: "Chicago", state: "IL", zip: "60601", country: "US")
    expect(results.first[:lat]).to be_a(Numeric)
    expect(results.first[:lng]).to be_a(Numeric)
    expect([results.first[:lat], results.first[:lng]]).to eq([repeat.first[:lat], repeat.first[:lng]])
    expect([results.first[:lat], results.first[:lng]]).not_to eq([other.first[:lat], other.first[:lng]])
  end

  it "maps Google geocode responses" do
    ENV.delete("MOCK_MAP")
    ENV["GOOGLE_API_KEY"] = "test-key"
    client = instance_double(GoogleMapsService::Client)
    allow(Cartographer::GoogleApiClient).to receive(:web_client).and_return(client)
    allow(client).to receive(:geocode).with("235 N Ashland").and_return([
      {
        formatted_address: "235 N Ashland Ave, Chicago, IL 60607, USA",
        address_components: [
          { long_name: "235", short_name: "235", types: ["street_number"] },
          { long_name: "North Ashland Avenue", short_name: "N Ashland Ave", types: ["route"] },
          { long_name: "Chicago", short_name: "Chicago", types: ["locality"] },
          { long_name: "Illinois", short_name: "IL", types: ["administrative_area_level_1"] },
          { long_name: "60607", short_name: "60607", types: ["postal_code"] },
          { long_name: "United States", short_name: "US", types: ["country"] }
        ],
        geometry: { location: { lat: 41.8863, lng: -87.6668 } }
      }
    ])

    results = described_class.call("235 N Ashland")

    expect(results).to eq([
      {
        formatted_address: "235 N Ashland Ave, Chicago, IL 60607, USA",
        name: "235 N Ashland Ave",
        street_address: "235 North Ashland Avenue",
        city: "Chicago",
        state: "IL",
        zip: "60607",
        country: "US",
        lat: 41.8863,
        lng: -87.6668
      }
    ])
  end

  it "scrubs API keys from upstream failures and re-raises MissingApiKeyError" do
    ENV.delete("MOCK_MAP")
    ENV.delete("GOOGLE_API_KEY")
    expect { described_class.call("Chicago") }.to raise_error(Cartographer::GoogleApiClient::MissingApiKeyError)

    ENV["GOOGLE_API_KEY"] = "SecretGoogleKey"
    client = instance_double(GoogleMapsService::Client)
    allow(Cartographer::GoogleApiClient).to receive(:web_client).and_return(client)
    allow(client).to receive(:geocode).and_raise(StandardError, "GET ?key=SecretGoogleKey failed")

    expect { described_class.call("Chicago") }.to raise_error(described_class::Error) do |error|
      expect(error.message).not_to include("SecretGoogleKey")
      expect(error.message).to include("[FILTERED]")
    end
  end
end
