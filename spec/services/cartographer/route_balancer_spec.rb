# frozen_string_literal: true

require "spec_helper"

describe Cartographer::RouteBalancer do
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

  it "picks balanced non-custom routes covering distinct stops with deterministic tie-breaking" do
    r_ab = make_route(a, b)
    make_route(a, c)
    r_de = make_route(d, e)
    custom = FactoryBot.create(:cartographer_route, route_plan: plan, complete: true, custom: true)

    selected = described_class.call(plan, 2)
    expect(selected).to contain_exactly(r_ab.id, r_de.id)
    expect(selected).not_to include(custom.id)
    expect(described_class.call(plan, 0)).to eq([])
  end

  it "handles num_stops: 0 cleanly" do
    direct_plan = FactoryBot.create(:cartographer_route_plan, start: start_loc, finish: finish_loc, num_stops: 0)
    direct_plan.locations << [start_loc, finish_loc]
    leg = Cartographer::Leg.create!(start: start_loc, finish: finish_loc, distance: 1609.34)
    route = direct_plan.routes.build(complete: true, leg_threshold_crossed: true)
    route.legs_routes.build(leg: leg, position: 1)
    route.save!

    expect(described_class.call(direct_plan, 1)).to eq([route.id])
  end
end
