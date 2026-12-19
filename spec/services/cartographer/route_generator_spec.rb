# frozen_string_literal: true

require "spec_helper"

describe Cartographer::RouteGenerator do
  let(:start_loc) { FactoryBot.create(:cartographer_location, name: "Start") }
  let(:stop_a) { FactoryBot.create(:cartographer_location, name: "Stop A") }
  let(:stop_b) { FactoryBot.create(:cartographer_location, name: "Stop B") }
  let(:stop_too_far) { FactoryBot.create(:cartographer_location, name: "Far Stop") }
  let(:finish_loc) { FactoryBot.create(:cartographer_location, name: "Finish") }

  let(:plan) do
    p = FactoryBot.create(
      :cartographer_route_plan,
      start: start_loc, finish: finish_loc, num_stops: 2,
      min_total_distance: 2.0, max_total_distance: 4.0,
      min_leg_distance: 0.5, max_leg_distance: 2.0, distance_unit: :mi
    )
    p.locations << [start_loc, stop_a, stop_b, stop_too_far, finish_loc]
    p
  end

  before do
    Cartographer::Leg.create!(start: start_loc, finish: stop_a, distance: 1609.34)
    Cartographer::Leg.create!(start: start_loc, finish: stop_b, distance: 1609.34)
    Cartographer::Leg.create!(start: stop_a, finish: stop_b, distance: 1609.34)
    Cartographer::Leg.create!(start: stop_a, finish: finish_loc, distance: 1609.34)
    Cartographer::Leg.create!(start: stop_b, finish: finish_loc, distance: 1609.34)
    # Too long for leg limit (5 km > 2 mi)
    Cartographer::Leg.create!(start: start_loc, finish: stop_too_far, distance: 5000.0)
    Cartographer::Leg.create!(start: stop_too_far, finish: finish_loc, distance: 1609.34)
  end

  it "enumerates valid routes in memory, skips duplicates on rerun, and writes no stdout" do
    result = nil
    expect { result = described_class.call(plan) }.not_to output.to_stdout

    expect(result.created_count).to eq(2)
    expect(result.skipped_duplicates).to eq(0)
    expect(result.truncated).to be(false)
    expect(plan.routes.where(complete: true, leg_threshold_crossed: true, custom: false).count).to eq(2)

    rerun = described_class.call(plan)
    expect(rerun.created_count).to eq(0)
    expect(rerun.skipped_duplicates).to eq(2)
  end

  it "supports num_stops: 0 direct routes" do
    direct_plan = FactoryBot.create(
      :cartographer_route_plan,
      start: start_loc, finish: finish_loc, num_stops: 0,
      min_total_distance: 0.5, max_total_distance: 2.0,
      min_leg_distance: 0.5, max_leg_distance: 2.0, distance_unit: :mi
    )
    direct_plan.locations << [start_loc, finish_loc]
    Cartographer::Leg.create!(start: start_loc, finish: finish_loc, distance: 1609.34)

    result = described_class.call(direct_plan)
    expect(result.created_count).to eq(1)
    expect(direct_plan.routes.first.ordered_stops.map(&:id)).to eq([start_loc.id, finish_loc.id])
  end

  it "truncates cleanly when MAX_ROUTES or MAX_VISITED_STATES is hit" do
    stub_const("#{described_class}::MAX_ROUTES", 1)
    result = described_class.call(plan)
    expect(result.truncated).to be(true)
    expect(result.created_count).to eq(1)

    # Second run sees existing route count already equals MAX_ROUTES and stops immediately.
    second = described_class.call(plan)
    expect(second.truncated).to be(true)
    expect(second.created_count).to eq(0)

    stub_const("#{described_class}::MAX_ROUTES", 5_000)
    stub_const("#{described_class}::MAX_VISITED_STATES", 1)
    capped_states = described_class.call(plan)
    expect(capped_states.truncated).to be(true)
  end
end
