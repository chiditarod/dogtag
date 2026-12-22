# frozen_string_literal: true

require "google_maps_service"
require "spec_helper"

describe Workers::Cartographer::GenerateLegs do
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

  it "scopes lock args per route plan or global" do
    expect(described_class.lock_args([{ "route_plan_id" => 42 }])).to eq(["generate_legs", 42])
    expect(described_class.lock_args([{}])).to eq(%w[generate_legs global])
  end

  it "batches Distance Matrix calls in slices of 25 and skips non-OK elements and existing legs" do
    ENV.delete("MOCK_MAP")
    ENV["GOOGLE_API_KEY"] = "test-key"

    origin = FactoryBot.create(:cartographer_location, street_address: "100 Origin St")
    destinations = Array.new(30) do |idx|
      FactoryBot.create(:cartographer_location, street_address: "#{idx + 1} Dest St")
    end
    # Pre-create legs between all destinations so only origin's 30 destinations need API calls.
    now = Time.current
    pair_rows = destinations.permutation(2).map do |a, b|
      { start_id: a.id, finish_id: b.id, distance: 1000.0, created_at: now, updated_at: now }
    end
    Cartographer::Leg.insert_all!(pair_rows) # rubocop:disable Rails/SkipsModelValidations

    batch_sizes = []
    origin_batch_sizes = []
    client = instance_double(GoogleMapsService::Client)
    allow(Cartographer::GoogleApiClient).to receive(:client).and_return(client)
    allow(client).to receive(:distance_matrix) do |origins, dests, **_opts|
      batch_sizes << dests.size
      origin_batch_sizes << dests.size if origins == [origin.lat_lng || origin.full_address]
      elements = dests.each_with_index.map do |_addr, idx|
        if origins == [origin.lat_lng || origin.full_address] && dests.size == 5 && idx == 4
          { status: "ZERO_RESULTS" }
        else
          { status: "OK", distance: { value: 1500 + idx } }
        end
      end
      { rows: [{ elements: elements }] }
    end

    job = FactoryBot.create(:cartographer_job, job_type: "generate_legs")
    all_ids = [origin.id, *destinations.map(&:id)]
    described_class.new.perform("job_id" => job.id, "location_ids" => all_ids)

    expect(origin_batch_sizes).to eq([25, 5])
    expect(batch_sizes.first(2)).to eq([25, 5])
    # Destination 30 failed from origin (no mirror created), so it is checked once from the reverse direction too.
    expect(batch_sizes.size).to eq(3)
    expect(Cartographer::Leg.where(start_id: origin.id).count).to eq(30)
    expect(job.reload.status).to eq("completed")
    expect(job.metadata["skipped"]).to eq(1)
  end

  it "computes symmetric Manhattan walking distance for geocoded mock legs and respects explicit bounds" do
    cobra = FactoryBot.create(:cartographer_location, lat: 41.8863, lng: -87.6673)
    output = FactoryBot.create(:cartographer_location, lat: 41.8911, lng: -87.6716)
    job = FactoryBot.create(:cartographer_job, job_type: "generate_legs")

    allow(Rails.env).to receive(:production?).and_return(false)
    described_class.new.perform("job_id" => job.id, "location_ids" => [cobra.id, output.id], "mock" => true)

    forward = Cartographer::Leg.find_by!(start: cobra, finish: output)
    reverse = Cartographer::Leg.find_by!(start: output, finish: cobra)
    expect(forward.distance).to eq(reverse.distance)
    expect(forward.distance).to be_between(850, 950)
  end

  it "generates mock legs outside production and ignores mock in production" do
    loc1 = FactoryBot.create(:cartographer_location)
    loc2 = FactoryBot.create(:cartographer_location)
    job = FactoryBot.create(:cartographer_job, job_type: "generate_legs")

    allow(Rails.env).to receive(:production?).and_return(false)
    described_class.new.perform(
      "job_id" => job.id,
      "location_ids" => [loc1.id, loc2.id],
      "mock" => { "min" => 900, "max" => 1100 }
    )
    expect(Cartographer::Leg.count).to eq(2)
    expect(Cartographer::Leg.first.distance).to be_between(900, 1100)

    loc3 = FactoryBot.create(:cartographer_location)
    ENV.delete("GOOGLE_API_KEY")
    ENV["MOCK_MAP"] = "1"
    allow(Rails.env).to receive(:production?).and_return(true)
    job2 = FactoryBot.create(:cartographer_job, job_type: "generate_legs")

    described_class.new.perform("job_id" => job2.id, "location_ids" => [loc1.id, loc3.id], "mock" => true)
    expect(job2.reload.status).to eq("failed")
    expect(job2.message).to include("GOOGLE_API_KEY")
  end

  it "ignores RecordInvalid when a concurrent run inserted the same leg" do
    loc1 = FactoryBot.create(:cartographer_location)
    loc2 = FactoryBot.create(:cartographer_location)
    job = FactoryBot.create(:cartographer_job, job_type: "generate_legs")
    allow(Rails.env).to receive(:production?).and_return(false)

    now = Time.current
    allow(Cartographer::Leg).to receive(:create!).and_wrap_original do |orig, **attrs|
      # rubocop:disable Rails/SkipsModelValidations
      Cartographer::Leg.insert(
        { start_id: attrs[:start].id, finish_id: attrs[:finish].id, distance: 777.0,
          created_at: now, updated_at: now },
        unique_by: %i[start_id finish_id]
      )
      # rubocop:enable Rails/SkipsModelValidations
      orig.call(**attrs)
    end

    described_class.new.perform("job_id" => job.id, "location_ids" => [loc1.id, loc2.id], "mock" => true)

    expect(job.reload.status).to eq("completed")
    expect(Cartographer::Leg.exists?(start_id: loc1.id, finish_id: loc2.id)).to be(true)
  end
end
