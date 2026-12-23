# frozen_string_literal: true

require "google_maps_service"
require "spec_helper"

describe Workers::Cartographer::GenerateRoutes do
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

  it "scopes lock args per route plan and records truncation metadata" do
    expect(described_class.lock_args([{ "route_plan_id" => 9 }])).to eq(["generate_routes", 9])

    plan = FactoryBot.create(:cartographer_route_plan)
    job = FactoryBot.create(:cartographer_job, route_plan: plan, job_type: "generate_routes")
    fake_result = Cartographer::RouteGenerator::Result.new(
      created_count: 5, skipped_duplicates: 1, visited_states: 120, truncated: true
    )
    allow(Cartographer::RouteGenerator).to receive(:call).with(plan).and_return(fake_result)

    described_class.new.perform("job_id" => job.id, "route_plan_id" => plan.id)

    expect(job.reload.status).to eq("completed")
    expect(job.message).to include("search limit reached")
    expect(job.metadata).to include("created_count" => 5, "skipped_duplicates" => 1, "truncated" => true)
  end

  describe "the four-stage pipeline" do
    let(:start_loc) { FactoryBot.create(:cartographer_location, name: "Start") }
    let(:stop_a) { FactoryBot.create(:cartographer_location, name: "Stop A") }
    let(:stop_b) { FactoryBot.create(:cartographer_location, name: "Stop B", lat: nil, lng: nil) }
    let(:finish_loc) { FactoryBot.create(:cartographer_location, name: "Finish") }
    let(:outside_pool) { FactoryBot.create(:cartographer_location, name: "Elsewhere", lat: nil, lng: nil) }
    let(:pool) { [start_loc, stop_a, stop_b, finish_loc] }
    let(:plan) do
      p = FactoryBot.create(
        :cartographer_route_plan,
        start: start_loc, finish: finish_loc, num_stops: 1,
        min_total_distance: 1.0, max_total_distance: 5.0,
        min_leg_distance: 0.5, max_leg_distance: 3.0, distance_unit: :mi
      )
      p.locations << pool
      p
    end
    let(:job) { FactoryBot.create(:cartographer_job, route_plan: plan, job_type: "generate_routes") }
    let(:client) { instance_double(GoogleMapsService::Client) }

    before do
      ENV.delete("MOCK_MAP")
      ENV["GOOGLE_API_KEY"] = "test-key"
      outside_pool
      allow(Cartographer::GoogleApiClient).to receive(:client).and_return(client)
      allow(client).to receive(:geocode).and_return([{ geometry: { location: { lat: 41.9, lng: -87.7 } } }])
      allow(client).to receive(:distance_matrix) do |_origins, dests, **_opts|
        { rows: [{ elements: dests.map { { status: "OK", distance: { value: 1609.34 } } } }] }
      end
    end

    it "geocodes the pool, creates only pool legs, generates and ranks routes in one job" do
      described_class.new.perform("job_id" => job.id, "route_plan_id" => plan.id)

      job.reload
      expect(job.status).to eq("completed")
      expect(job.total).to eq(1 + pool.size + 2)
      expect(job.progress).to eq(job.total)
      expect(job.metadata).to include(
        "geocoded_count" => 1, "legs_created" => 12, "created_count" => 2, "ranked_count" => 2,
        "skipped_duplicates" => 0, "truncated" => false
      )
      expect(job.metadata).to have_key("visited_states")
      expect(job.message).to include("Generated 2 new routes", "ranked 2")

      expect(stop_b.reload).to have_attributes(lat: 41.9, lng: -87.7)
      expect(outside_pool.reload.geocoded?).to be(false)
      expect(client).to have_received(:geocode).once
      expect(Cartographer::Leg.where(start_id: outside_pool.id).or(Cartographer::Leg.where(finish_id: outside_pool.id)))
        .to be_empty
      expect(plan.routes.complete.pluck(:rarity_score)).to all(be_present)
    end

    it "makes no Google calls when the pool is geocoded and every leg is cached" do
      stop_b.update!(lat: 41.9, lng: -87.7)
      pool.permutation(2).each do |a, b|
        Cartographer::Leg.find_or_create_by!(start: a, finish: b) { |leg| leg.distance = 1609.34 }
      end

      described_class.new.perform("job_id" => job.id, "route_plan_id" => plan.id)

      job.reload
      expect(job.status).to eq("completed")
      expect(job.total).to eq(2)
      expect(job.metadata).to include("geocoded_count" => 0, "legs_created" => 0, "ranked_count" => 2)
      expect(Cartographer::GoogleApiClient).not_to have_received(:client)
    end

    it "geocodes with mock coordinates under MOCK_MAP" do
      ENV["MOCK_MAP"] = "1"
      ENV.delete("GOOGLE_API_KEY")

      described_class.new.perform("job_id" => job.id, "route_plan_id" => plan.id)

      expected = Cartographer::GeocodeSearch.mock_coordinates("#{stop_b.id}:stop b")
      expect(job.reload.status).to eq("completed")
      expect([stop_b.reload.lat, stop_b.lng]).to eq(expected)
      expect(Cartographer::Leg.where(start_id: pool.map(&:id), finish_id: pool.map(&:id)).count).to eq(12)
      expect(Cartographer::GoogleApiClient).not_to have_received(:client)
    end

    it "carries on when geocoding raises and every leg is cached" do
      allow(client).to receive(:geocode).and_raise(StandardError, "boom key=test-key")
      pool.permutation(2).each do |a, b|
        Cartographer::Leg.find_or_create_by!(start: a, finish: b) { |leg| leg.distance = 1609.34 }
      end

      described_class.new.perform("job_id" => job.id, "route_plan_id" => plan.id)

      job.reload
      expect(job.status).to eq("completed")
      expect(job.metadata).to include("geocoded_count" => 0, "legs_created" => 0, "ranked_count" => 2)
      expect(stop_b.reload.geocoded?).to be(false)
      expect(plan.routes.complete.pluck(:rarity_score)).to all(be_present)
    end

    it "skips geocoding without failing when no API key is set and MOCK_MAP is off" do
      ENV.delete("GOOGLE_API_KEY")
      pool.permutation(2).each do |a, b|
        Cartographer::Leg.find_or_create_by!(start: a, finish: b) { |leg| leg.distance = 1609.34 }
      end

      described_class.new.perform("job_id" => job.id, "route_plan_id" => plan.id)

      expect(job.reload.status).to eq("completed")
      expect(job.metadata).to include("geocoded_count" => 0)
      expect(client).not_to have_received(:geocode)
    end

    it "fails the job with a scrubbed message when Google errors while measuring legs" do
      allow(client).to receive(:distance_matrix).and_raise(StandardError, "boom key=test-key")

      described_class.new.perform("job_id" => job.id, "route_plan_id" => plan.id)

      expect(job.reload.status).to eq("failed")
      expect(job.message).not_to include("test-key")
    end
  end
end
