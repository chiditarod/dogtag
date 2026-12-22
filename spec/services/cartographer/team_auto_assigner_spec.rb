# frozen_string_literal: true

require "spec_helper"

describe Cartographer::TeamAutoAssigner do
  let(:race) { FactoryBot.create(:race) }
  let(:plan) { FactoryBot.create(:cartographer_route_plan, race: race) }

  it "returns no_selected_routes when the plan has no selected complete routes" do
    FactoryBot.create(:cartographer_route, route_plan: plan, complete: true, selected: false)
    result = described_class.call(route_plan: plan)

    expect(result.ok).to be(false)
    expect(result.code).to eq(:no_selected_routes)
  end

  it "keeps buddy clusters together, anchors to existing assignments, balances rookies, and is deterministic" do
    route_a = FactoryBot.create(:cartographer_route, route_plan: plan, name: "A", complete: true, selected: true)
    route_b = FactoryBot.create(:cartographer_route, route_plan: plan, name: "B", complete: true, selected: true)
    unselected = FactoryBot.create(:cartographer_route, route_plan: plan, name: "Off", complete: true, selected: false)

    anchor = FactoryBot.create(:team, race: race, finalized: true, assigned_team_number: 1, new_team: false)
    anchor_buddy = FactoryBot.create(:team, race: race, finalized: true, assigned_team_number: 2, new_team: false)
    FactoryBot.create(:team_buddy, team: anchor, buddy_team: anchor_buddy)
    FactoryBot.create(:cartographer_team_assignment, route_plan: plan, team: anchor, route: route_b)

    rookie_one = FactoryBot.create(:team, race: race, finalized: true, assigned_team_number: 3, new_team: true)
    rookie_two = FactoryBot.create(:team, race: race, finalized: true, assigned_team_number: 4, new_team: true)
    pair_a = FactoryBot.create(:team, race: race, finalized: true, assigned_team_number: 5, new_team: false)
    pair_b = FactoryBot.create(:team, race: race, finalized: true, assigned_team_number: 6, new_team: false)
    FactoryBot.create(:team_buddy, team: pair_a, buddy_team: pair_b)

    reassigned = FactoryBot.create(:team, race: race, finalized: true, assigned_team_number: 7, new_team: false)
    FactoryBot.create(:cartographer_team_assignment, route_plan: plan, team: reassigned, route: unselected)

    draft = FactoryBot.create(:team, race: race, finalized: nil, new_team: false)

    result = described_class.call(route_plan: plan)
    expect(result.ok).to be(true)
    expect(result.assigned_count).to eq(6)

    assigned = plan.team_assignments.pluck(:team_id, :route_id).to_h
    expect(assigned[anchor.id]).to eq(route_b.id)
    expect(assigned[anchor_buddy.id]).to eq(route_b.id)
    expect(assigned[pair_a.id]).to eq(assigned[pair_b.id])
    expect(assigned[rookie_one.id]).not_to eq(assigned[rookie_two.id])
    expect(assigned.key?(draft.id)).to be(false)
    expect([route_a.id, route_b.id]).to include(assigned[reassigned.id])

    # Running again preserves all existing assignments (idempotent).
    second = described_class.call(route_plan: plan)
    expect(second.assigned_count).to eq(0)
    expect(plan.team_assignments.pluck(:team_id, :route_id).to_h).to eq(assigned)
  end

  it "includes unfinalized teams when include_unfinalized is true" do
    route_a = FactoryBot.create(:cartographer_route, route_plan: plan, complete: true, selected: true)
    draft = FactoryBot.create(:team, race: race, finalized: nil)

    result = described_class.call(route_plan: plan, include_unfinalized: true)
    expect(result.ok).to be(true)
    expect(result.assigned_count).to eq(1)
    expect(plan.team_assignments.find_by!(team_id: draft.id).route_id).to eq(route_a.id)
  end

  it "protects pre-assigned teams on selected custom routes and excludes custom routes from generated balancing" do
    gen_a = FactoryBot.create(:cartographer_route, route_plan: plan, name: "Route A", complete: true, selected: true)
    gen_b = FactoryBot.create(:cartographer_route, route_plan: plan, name: "Route B", complete: true, selected: true)
    art = FactoryBot.create(:cartographer_route, route_plan: plan, name: "Route ART",
                                                 custom: true, complete: true, selected: true)

    art_team = FactoryBot.create(:team, race: race, finalized: true, assigned_team_number: 1)
    racer_a = FactoryBot.create(:team, race: race, finalized: true, assigned_team_number: 2)
    racer_b = FactoryBot.create(:team, race: race, finalized: true, assigned_team_number: 3)
    racer_c = FactoryBot.create(:team, race: race, finalized: true, assigned_team_number: 4)
    FactoryBot.create(:cartographer_team_assignment, route_plan: plan, team: art_team, route: art)

    result = described_class.call(route_plan: plan)
    expect(result.ok).to be(true)
    expect(result.assigned_count).to eq(3)

    assigned = plan.team_assignments.pluck(:team_id, :route_id).to_h
    expect(assigned[art_team.id]).to eq(art.id)
    expect([gen_a.id, gen_b.id]).to include(assigned[racer_a.id], assigned[racer_b.id], assigned[racer_c.id])
    expect(plan.team_assignments.where(route: art).count).to eq(1)
  end

  it "refuses auto-assign when generated routes exist but only a custom route is selected" do
    FactoryBot.create(:cartographer_route, route_plan: plan, custom: false, complete: true, selected: false)
    FactoryBot.create(:cartographer_route, route_plan: plan, custom: true, complete: true, selected: true)

    result = described_class.call(route_plan: plan)
    expect(result.ok).to be(false)
    expect(result.code).to eq(:no_selected_routes)
    expect(result.error).to include("generated route")
  end

  it "balances across selected custom routes when the plan has no generated complete routes" do
    custom_a = FactoryBot.create(:cartographer_route, route_plan: plan, custom: true, complete: true, selected: true)
    custom_b = FactoryBot.create(:cartographer_route, route_plan: plan, custom: true, complete: true, selected: true)
    t1 = FactoryBot.create(:team, race: race, finalized: true, assigned_team_number: 1)
    t2 = FactoryBot.create(:team, race: race, finalized: true, assigned_team_number: 2)

    result = described_class.call(route_plan: plan)
    expect(result.ok).to be(true)
    expect(result.assigned_count).to eq(2)
    expect(plan.team_assignments.pluck(:route_id)).to contain_exactly(custom_a.id, custom_b.id)
    expect(plan.team_assignments.pluck(:team_id)).to contain_exactly(t1.id, t2.id)
  end

  it "computes route capacities in teams (not people) including custom routes" do
    start_loc = FactoryBot.create(:cartographer_location, max_capacity: 400)
    stop_loc = FactoryBot.create(:cartographer_location, max_capacity: 200)
    custom_race = FactoryBot.create(:race, people_per_team: 5)
    cap_plan = FactoryBot.create(:cartographer_route_plan, race: custom_race, start: start_loc, finish: start_loc)
    cap_plan.locations << [start_loc, stop_loc]
    leg_out = Cartographer::Leg.create!(start: start_loc, finish: stop_loc, distance: 1000)
    leg_back = Cartographer::Leg.find_by!(start: stop_loc, finish: start_loc)

    art = cap_plan.routes.build(custom: true, name: "Route ART", selected: true)
    art.legs_routes.build(leg: leg_out, position: 1)
    art.legs_routes.build(leg: leg_back, position: 2)
    art.save!

    caps = described_class.compute_route_capacities(cap_plan, [art.id])
    expect(caps[art.id]).to eq(40)
  end

  it "returns empty warnings when balanced and emits over-capacity and imbalance warnings" do
    start_loc = FactoryBot.create(:cartographer_location, max_capacity: 5)
    stop_loc = FactoryBot.create(:cartographer_location, max_capacity: 5)
    cap_race = FactoryBot.create(:race, people_per_team: 5)
    warn_plan = FactoryBot.create(:cartographer_route_plan, race: cap_race, start: start_loc, finish: start_loc)
    warn_plan.locations << [start_loc, stop_loc]
    leg_out = Cartographer::Leg.create!(start: start_loc, finish: stop_loc, distance: 1000)
    leg_back = Cartographer::Leg.find_by!(start: stop_loc, finish: start_loc)

    route_a = warn_plan.routes.build(name: "Cap Route", complete: true, selected: true)
    route_a.legs_routes.build(leg: leg_out, position: 1)
    route_a.legs_routes.build(leg: leg_back, position: 2)
    route_a.save!

    t1 = FactoryBot.create(:team, race: cap_race, finalized: true, assigned_team_number: 1)
    balanced = described_class.call(route_plan: warn_plan)
    expect(balanced.ok).to be(true)
    expect(balanced.warnings).to eq([])

    t2 = FactoryBot.create(:team, race: cap_race, finalized: true, assigned_team_number: 2)
    over_cap = described_class.call(route_plan: warn_plan)
    expect(over_cap.ok).to be(true)
    expect(over_cap.warnings).to contain_exactly("Cap Route has 2 teams (estimated capacity: 1)")

    # Large buddy cluster forces imbalance across two routes.
    other_plan = FactoryBot.create(:cartographer_route_plan, race: race)
    FactoryBot.create(:cartographer_route, route_plan: other_plan, name: "A", complete: true, selected: true)
    FactoryBot.create(:cartographer_route, route_plan: other_plan, name: "B", complete: true, selected: true)
    c1 = FactoryBot.create(:team, race: race, finalized: true, assigned_team_number: 1)
    c2 = FactoryBot.create(:team, race: race, finalized: true, assigned_team_number: 2)
    c3 = FactoryBot.create(:team, race: race, finalized: true, assigned_team_number: 3)
    FactoryBot.create(:team_buddy, team: c1, buddy_team: c2)
    FactoryBot.create(:team_buddy, team: c2, buddy_team: c3)

    uneven = described_class.call(route_plan: other_plan)
    expect(uneven.ok).to be(true)
    expect(uneven.warnings.first).to include("Route counts are uneven (0 to 3 teams across 2 routes)")
    expect([t1.id, t2.id]).to all(be_positive)
  end
end
