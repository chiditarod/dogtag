# frozen_string_literal: true

require "spec_helper"

describe Cartographer::Route, type: :model do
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
    route = described_class.new(route_plan: plan, **attrs)
    legs.each_with_index { |leg, idx| route.legs_routes.build(leg: leg, position: idx + 1) }
    route
  end

  it "keeps route map binary data in a separate cartographer_route_maps table" do
    expect(described_class.column_names).not_to include("data", "map_image", "map_data")
    route = build_route(legs: [leg1, leg2], name: "Alpha")
    route.save!
    map = FactoryBot.create(:cartographer_route_map, route: route)

    expect(route.reload.route_map).to eq(map)
    expect(map.byte_size).to eq(map.data.bytesize)
  end

  it "auto-assigns sequential positions on LegsRoute and orders legs by position" do
    route = FactoryBot.create(:cartographer_route, route_plan: plan)
    lr1 = Cartographer::LegsRoute.create!(route: route, leg: leg1)
    lr2 = Cartographer::LegsRoute.create!(route: route, leg: leg2)

    expect([lr1.position, lr2.position]).to eq([1, 2])
    expect(route.reload.ordered_legs.map(&:id)).to eq([leg1.id, leg2.id])
    expect(route.ordered_stops.map(&:id)).to eq([start_loc.id, stop_loc.id, finish_loc.id])
  end

  it "validates leg distances, pool membership, finish placement, and total length" do
    outside = FactoryBot.create(:cartographer_location)
    outside_leg = Cartographer::Leg.create!(start: start_loc, finish: outside, distance: 1609.34)
    short_leg = Cartographer::Leg.create!(start: start_loc, finish: finish_loc, distance: 100)

    bad_pool = build_route(legs: [outside_leg])
    expect(bad_pool).not_to be_valid
    expect(bad_pool.errors[:legs].join).to include("not allowed in this route plan")

    early_finish = build_route(legs: [Cartographer::Leg.find_by!(start: start_loc, finish: finish_loc)])
    expect(early_finish).not_to be_valid
    expect(early_finish.errors[:legs].join).to include("cannot be used until the end")

    too_short = build_route(legs: [short_leg, leg2])
    expect(too_short).not_to be_valid
    expect(too_short.errors[:legs].join).to include("< #{plan.min_leg_distance}")
  end

  it "skips structural validations on update so renaming works after plan changes" do
    route = build_route(legs: [leg1, leg2], name: "Before")
    route.save!
    plan.update!(min_leg_distance: 2.5, max_leg_distance: 3.0)

    expect { route.update!(name: "After", selected: true) }.not_to raise_error
    expect(route.reload.name).to eq("After")
  end

  it "keeps route_plan race_id readonly after creation" do
    other_race = FactoryBot.create(:race)
    original_race_id = plan.race_id
    expect { plan.update!(race_id: other_race.id) }.to raise_error(ActiveRecord::ReadonlyAttributeError)
    expect(plan.reload.race_id).to eq(original_race_id)
  end

  it "supports custom 1-leg routes ending at finish and marks them complete" do
    direct = Cartographer::Leg.create!(start: start_loc, finish: finish_loc, distance: 100)
    route = build_route(legs: [direct], custom: true, name: "Shortcut")

    expect(route).to be_valid
    route.save!
    expect(route.complete).to be(true)
    expect(route.ordered_stops.map(&:id)).to eq([start_loc.id, finish_loc.id])
  end

  it "enforces leg_sequence_fingerprint uniqueness per route plan" do
    route1 = build_route(legs: [leg1, leg2], name: "One")
    route1.save!

    route2 = build_route(legs: [leg1, leg2], name: "Two")
    expect(route2).not_to be_valid
    expect(route2.errors[:leg_sequence_fingerprint]).to be_present
  end

  it "computes a deterministic map digest independent of floating-point noise beyond 6 decimals" do
    route = build_route(legs: [leg1, leg2])
    route.save!
    digest1 = route.compute_map_digest

    expect(described_class::MAP_STYLE_VERSION).to eq("bw-hc-v2")
    stop_loc.update!(lat: 41.8900001)
    expect(route.reload.compute_map_digest).to eq(digest1)
    expect(route.compute_map_digest(zoom: 12)).not_to eq(digest1)

    unversioned_payload = {
      zoom: nil,
      points: route.ordered_stops.map { |loc| [loc.lat.round(6), loc.lng.round(6)] }
    }
    expect(digest1).not_to eq(Digest::SHA256.hexdigest(JSON.generate(unversioned_payload)))
  end
end
