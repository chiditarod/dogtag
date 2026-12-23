# frozen_string_literal: true

require "google_maps_service"
require "spec_helper"

describe Cartographer::LegGenerator do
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

  def stub_distance_matrix
    client = instance_double(GoogleMapsService::Client)
    allow(Cartographer::GoogleApiClient).to receive(:client).and_return(client)
    calls = []
    allow(client).to receive(:distance_matrix) do |origins, dests, **_opts|
      calls << [origins, dests]
      { rows: [{ elements: dests.map { { status: "OK", distance: { value: 1200 } } } }] }
    end
    calls
  end

  it "creates every missing pair (with mirrors), reports progress per origin and dedupes ids" do
    ENV.delete("MOCK_MAP")
    ENV["GOOGLE_API_KEY"] = "test-key"
    locs = FactoryBot.create_list(:cartographer_location, 3)
    calls = stub_distance_matrix
    progress = []

    result = described_class.call(location_ids: [*locs.map(&:id), locs.first.id.to_s]) do |done, total|
      progress << [done, total]
    end

    expect(progress).to eq([[1, 3], [2, 3], [3, 3]])
    expect(Cartographer::Leg.count).to eq(6)
    expect(result).to have_attributes(created_count: 6, skipped: 0, total_legs: 6)
    # The first origin's legs mirror to the others, so later origins need fewer destinations.
    expect(calls.map { |_origins, dests| dests.size }).to eq([2, 1])
  end

  it "makes no Google calls once every leg exists" do
    ENV.delete("MOCK_MAP")
    ENV["GOOGLE_API_KEY"] = "test-key"
    a, b = FactoryBot.create_list(:cartographer_location, 2)
    Cartographer::Leg.create!(start: a, finish: b, distance: 900)
    allow(Cartographer::GoogleApiClient).to receive(:client)

    result = described_class.call(location_ids: [a.id, b.id])

    expect(Cartographer::GoogleApiClient).not_to have_received(:client)
    expect(result).to have_attributes(created_count: 0, skipped: 0, total_legs: 2)
  end

  it "batches destinations in slices of 25 and counts non-OK elements as skipped" do
    ENV.delete("MOCK_MAP")
    ENV["GOOGLE_API_KEY"] = "test-key"
    origin = FactoryBot.create(:cartographer_location)
    dests = FactoryBot.create_list(:cartographer_location, 26)
    # Legs among destinations already exist, so only the origin's pairs need Google.
    now = Time.current
    rows = dests.permutation(2).map do |a, b|
      { start_id: a.id, finish_id: b.id, distance: 1000.0, created_at: now, updated_at: now }
    end
    Cartographer::Leg.insert_all!(rows) # rubocop:disable Rails/SkipsModelValidations
    client = instance_double(GoogleMapsService::Client)
    allow(Cartographer::GoogleApiClient).to receive(:client).and_return(client)
    sizes = []
    allow(client).to receive(:distance_matrix) do |_origins, batch, **_opts|
      sizes << batch.size
      elements = batch.map { { status: "OK", distance: { value: 1000 } } }
      elements[-1] = { status: "NOT_FOUND" } if batch.size == 1
      { rows: [{ elements: elements }] }
    end

    result = described_class.call(location_ids: [origin.id, *dests.map(&:id)])

    # The failed pair has no mirror, so the reverse direction is asked once too (and fails again).
    expect(sizes).to eq([25, 1, 1])
    expect(result.skipped).to eq(2)
    expect(Cartographer::Leg.where(start_id: origin.id).count).to eq(25)
  end

  it "uses Manhattan distance for geocoded mock pairs and explicit bounds when given" do
    allow(Rails.env).to receive(:production?).and_return(false)
    cobra = FactoryBot.create(:cartographer_location, lat: 41.8863, lng: -87.6673)
    output = FactoryBot.create(:cartographer_location, lat: 41.8911, lng: -87.6716)
    allow(Cartographer::GoogleApiClient).to receive(:client)

    described_class.call(location_ids: [cobra.id, output.id], mock: true)

    expect(Cartographer::Leg.find_by!(start: cobra, finish: output).distance).to be_between(850, 950)
    expect(Cartographer::GoogleApiClient).not_to have_received(:client)

    third = FactoryBot.create(:cartographer_location)
    described_class.call(location_ids: [cobra.id, third.id], mock: { "min" => 900, "max" => 1100 })
    expect(Cartographer::Leg.find_by!(start: cobra, finish: third).distance).to be_between(900, 1100)
  end

  it "treats a leg inserted concurrently as created" do
    allow(Rails.env).to receive(:production?).and_return(false)
    a, b = FactoryBot.create_list(:cartographer_location, 2)
    allow(Cartographer::Leg).to receive(:create!).and_raise(ActiveRecord::RecordNotUnique)

    expect { described_class.call(location_ids: [a.id, b.id], mock: true) }.not_to raise_error
  end
end
