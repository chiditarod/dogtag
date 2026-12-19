# frozen_string_literal: true

require "csv"
require "spec_helper"

describe Cartographer::RouteCsvExporter do
  let(:start_loc) { FactoryBot.create(:cartographer_location, name: "Start Spot", lat: 41.88, lng: -87.63) }
  let(:stop_loc) { FactoryBot.create(:cartographer_location, name: "Mid Stop", lat: 41.89, lng: -87.64) }
  let(:finish_loc) { FactoryBot.create(:cartographer_location, name: "Finish Spot", lat: 41.90, lng: -87.65) }
  let(:plan) do
    p = FactoryBot.create(:cartographer_route_plan,
                          start: start_loc, finish: finish_loc, num_stops: 1,
                          min_total_distance: 1.0, max_total_distance: 5.0,
                          min_leg_distance: 0.5, max_leg_distance: 3.0, distance_unit: :mi)
    p.locations << [start_loc, stop_loc, finish_loc]
    p
  end
  let(:leg1) { Cartographer::Leg.create!(start: start_loc, finish: stop_loc, distance: 1609.34) }
  let(:leg2) { Cartographer::Leg.create!(start: stop_loc, finish: finish_loc, distance: 1609.34) }

  def build_route(legs:, **attrs)
    route = Cartographer::Route.new(route_plan: plan, **attrs)
    legs.each_with_index { |leg, idx| route.legs_routes.build(leg: leg, position: idx + 1) }
    route
  end

  it "generates properly quoted and formula-safe CSV for 0, 1, and multiple legs" do
    empty = FactoryBot.create(:cartographer_route, route_plan: plan)
    empty_rows = CSV.parse(described_class.call([empty], distance_unit: plan.distance_unit))
    expect(empty_rows).to eq([
      ["Route ID", "Name", "Custom", "Leg Count", "Target Leg Count",
       "Total Distance", "Rarity Score", "Unit", "Start"],
      [empty.id.to_s, empty.name, "false", "0", "2", "0.0", "", "mi", ""]
    ])

    start_loc.update!(name: "=Start, One")
    direct = Cartographer::Leg.create!(start: start_loc, finish: finish_loc, distance: 1609.34)
    one_leg = build_route(legs: [direct], custom: true)
    one_leg.save!
    one_rows = CSV.parse(described_class.call([one_leg], distance_unit: plan.distance_unit))
    expect(one_rows[0]).to eq(["Route ID", "Name", "Custom", "Leg Count", "Target Leg Count", "Total Distance",
                               "Rarity Score", "Unit", "Start", "Leg 1 Distance", "Finish"])
    expect(one_rows[1][8]).to eq("'=Start, One")

    multi = build_route(legs: [leg1, leg2], rarity_score: 4.5)
    multi.save!
    multi_rows = CSV.parse(described_class.call([multi], distance_unit: plan.distance_unit))
    expect(multi_rows[0]).to include("Stop 1", "Leg 2 Distance", "Finish")
    expect(multi_rows[1][6]).to eq("4.5")
  end
end
