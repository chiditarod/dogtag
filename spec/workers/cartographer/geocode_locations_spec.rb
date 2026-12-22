# frozen_string_literal: true

require "google_maps_service"
require "spec_helper"

describe Workers::Cartographer::GeocodeLocations do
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

  it "uses deterministic lock args and queue cartographer with retry 0" do
    expect(described_class.sidekiq_options["queue"]).to eq(:cartographer)
    expect(described_class.sidekiq_options["retry"]).to eq(0)
    expect(described_class.lock_args([{ "location_ids" => [1, 2] }])).to eq(["geocode_locations"])
  end

  it "geocodes missing locations, skips already geocoded and empty matches, and updates job progress" do
    ENV.delete("MOCK_MAP")
    ENV["GOOGLE_API_KEY"] = "test-key"
    already = FactoryBot.create(:cartographer_location, lat: 41.88, lng: -87.63)
    needs_geo = FactoryBot.create(:cartographer_location, street_address: "1758 W Grand Ave", lat: nil, lng: nil)
    unmatched = FactoryBot.create(:cartographer_location, street_address: "999 Unknown Rd", lat: nil, lng: nil)
    job = FactoryBot.create(:cartographer_job, job_type: "geocode_locations")

    client = instance_double(GoogleMapsService::Client)
    allow(Cartographer::GoogleApiClient).to receive(:client).and_return(client)
    allow(client).to receive(:geocode).with(needs_geo.full_address).and_return([
      { geometry: { location: { lat: 41.891, lng: -87.672 } } }
    ])
    allow(client).to receive(:geocode).with(unmatched.full_address).and_return([])

    described_class.new.perform("job_id" => job.id, "location_ids" => [already.id, needs_geo.id, unmatched.id])

    expect(needs_geo.reload).to have_attributes(lat: 41.891, lng: -87.672)
    expect(unmatched.reload).not_to be_geocoded
    expect(job.reload).to have_attributes(
      status: "completed",
      progress: 3,
      total: 3,
      metadata: { "geocoded" => 1, "skipped" => 2 }
    )
  end

  it "geocodes in mock mode when MOCK_MAP is enabled outside production" do
    ENV["MOCK_MAP"] = "1"
    allow(Rails.env).to receive(:production?).and_return(false)
    loc = FactoryBot.create(:cartographer_location, lat: nil, lng: nil)
    job = FactoryBot.create(:cartographer_job, job_type: "geocode_locations")

    described_class.new.perform("job_id" => job.id, "location_ids" => [loc.id])

    expect(loc.reload).to be_geocoded
    expect(job.reload.status).to eq("completed")
  end

  it "fails the job with a scrubbed message when the Google API errors" do
    ENV.delete("MOCK_MAP")
    ENV["GOOGLE_API_KEY"] = "TopSecretKey99"
    loc = FactoryBot.create(:cartographer_location, lat: nil, lng: nil)
    job = FactoryBot.create(:cartographer_job, job_type: "geocode_locations")
    client = instance_double(GoogleMapsService::Client)
    allow(Cartographer::GoogleApiClient).to receive(:client).and_return(client)
    allow(client).to receive(:geocode).and_raise(StandardError, "boom key=TopSecretKey99")

    described_class.new.perform("job_id" => job.id, "location_ids" => [loc.id])

    expect(job.reload.status).to eq("failed")
    expect(job.message).not_to include("TopSecretKey99")
    expect(job.message).to include("[FILTERED]")
  end
end
