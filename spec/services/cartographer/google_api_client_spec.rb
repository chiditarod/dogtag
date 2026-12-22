# frozen_string_literal: true

require "google_maps_service"
require "spec_helper"

describe Cartographer::GoogleApiClient do
  around do |example|
    original_key = ENV.fetch("GOOGLE_API_KEY", nil)
    original_mock = ENV.fetch("MOCK_MAP", nil)
    described_class.reset!
    example.run
  ensure
    ENV["GOOGLE_API_KEY"] = original_key
    ENV["MOCK_MAP"] = original_mock
    described_class.reset!
  end

  it "raises MissingApiKeyError when GOOGLE_API_KEY is absent" do
    ENV.delete("GOOGLE_API_KEY")

    expect { described_class.client }.to raise_error(described_class::MissingApiKeyError)
  end

  it "memoizes GoogleMapsService::Client per key and rebuilds when the key changes" do
    fake_client_a = instance_double(GoogleMapsService::Client)
    fake_client_b = instance_double(GoogleMapsService::Client)
    allow(GoogleMapsService::Client).to receive(:new).and_return(fake_client_a, fake_client_b)

    ENV["GOOGLE_API_KEY"] = "key-alpha"
    expect(described_class.client).to equal(fake_client_a)
    expect(described_class.client).to equal(fake_client_a)
    expect(GoogleMapsService::Client).to have_received(:new).once

    ENV["GOOGLE_API_KEY"] = "key-beta"
    expect(described_class.client).to equal(fake_client_b)
    expect(GoogleMapsService::Client).to have_received(:new).twice
  end

  it "memoizes an HTTPClient with 5 second timeouts" do
    http = described_class.http_client

    expect(described_class.http_client).to equal(http)
    expect(http.connect_timeout).to eq(5)
    expect(http.send_timeout).to eq(5)
    expect(http.receive_timeout).to eq(5)
  end

  it "scrubs API keys and key query parameters from error text" do
    ENV["GOOGLE_API_KEY"] = "AIzaSecretValue123"
    raw = "Failed GET https://maps.googleapis.com/maps/api/staticmap?zoom=14&key=otherKey&foo=1 " \
          "using AIzaSecretValue123"

    scrubbed = described_class.scrub_secrets(raw)

    expect(scrubbed).not_to include("AIzaSecretValue123")
    expect(scrubbed).not_to include("otherKey")
    expect(scrubbed).to include("key=[FILTERED]")
  end

  it "hard-disables MOCK_MAP in production and respects falsy values outside production" do
    allow(Rails.env).to receive(:production?).and_return(false)
    %w[1 true yes on].each do |truthy|
      ENV["MOCK_MAP"] = truthy
      expect(described_class.mock_map_enabled?).to be(true)
    end

    %w[0 false no off FALSE].each do |falsy|
      ENV["MOCK_MAP"] = falsy
      expect(described_class.mock_map_enabled?).to be(false)
    end

    ENV["MOCK_MAP"] = "true"
    allow(Rails.env).to receive(:production?).and_return(true)
    expect(described_class.mock_map_enabled?).to be(false)

    ENV.delete("MOCK_MAP")
    allow(Rails.env).to receive(:production?).and_return(false)
    expect(described_class.mock_map_enabled?).to be(false)
  end
end
