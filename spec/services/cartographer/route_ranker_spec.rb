# frozen_string_literal: true

require "spec_helper"

describe Cartographer::RouteRanker do
  let(:start_loc) { FactoryBot.create(:cartographer_location) }
  let(:a) { FactoryBot.create(:cartographer_location) }
  let(:b) { FactoryBot.create(:cartographer_location) }
  let(:c) { FactoryBot.create(:cartographer_location) }
  let(:d) { FactoryBot.create(:cartographer_location) }
  let(:e) { FactoryBot.create(:cartographer_location) }
  let(:finish_loc) { FactoryBot.create(:cartographer_location) }
  let(:plan) do
    p = FactoryBot.create(:cartographer_route_plan, start: start_loc, finish: finish_loc, num_stops: 2)
    p.locations << [start_loc, a, b, c, d, e, finish_loc]
    p
  end

  def make_route(stop1, stop2, custom: false)
    leg1 = Cartographer::Leg.find_or_create_by!(start: start_loc, finish: stop1) { |l| l.distance = 1609.34 }
    leg2 = Cartographer::Leg.find_or_create_by!(start: stop1, finish: stop2) { |l| l.distance = 1609.34 }
    leg3 = Cartographer::Leg.find_or_create_by!(start: stop2, finish: finish_loc) { |l| l.distance = 1609.34 }
    route = plan.routes.build(custom: custom, complete: true, leg_threshold_crossed: true)
    route.legs_routes.build(leg: leg1, position: 1)
    route.legs_routes.build(leg: leg2, position: 2)
    route.legs_routes.build(leg: leg3, position: 3)
    route.save!
    route
  end

  it "scores rarer stop positions higher and skips custom routes" do
    r1 = make_route(a, b)
    r2 = make_route(a, c)
    r3 = make_route(d, e)
    custom = make_route(b, c, custom: true)

    ticks = []
    count = described_class.call(plan) { |cur, tot| ticks << [cur, tot] }

    expect(count).to eq(3)
    expect(ticks).to eq([[3, 3]])
    expect(r1.reload.rarity_score.to_f).to eq(50.0)
    expect(r2.reload.rarity_score.to_f).to eq(50.0)
    expect(r3.reload.rarity_score.to_f).to eq(66.7)
    expect(custom.reload.rarity_score).to be_nil
  end

  it "handles 0 routes and num_stops: 0 without dividing by zero" do
    expect(described_class.call(plan)).to eq(0)

    direct_plan = FactoryBot.create(:cartographer_route_plan, start: start_loc, finish: finish_loc, num_stops: 0)
    direct_plan.locations << [start_loc, finish_loc]
    leg = Cartographer::Leg.create!(start: start_loc, finish: finish_loc, distance: 1609.34)
    route = direct_plan.routes.build(complete: true, leg_threshold_crossed: true)
    route.legs_routes.build(leg: leg, position: 1)
    route.save!

    expect(described_class.call(direct_plan)).to eq(1)
    expect(route.reload.rarity_score.to_f).to eq(0.0)
  end
end
