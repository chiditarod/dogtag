# frozen_string_literal: true

require "spec_helper"

describe Cartographer::TeamAssignment, type: :model do
  let(:plan) { FactoryBot.create(:cartographer_route_plan) }
  let(:route) { FactoryBot.create(:cartographer_route, route_plan: plan) }
  let(:team) { FactoryBot.create(:team, race: plan.race) }

  it "enforces one assignment per team per route plan and rejects cross-race or cross-plan rows" do
    described_class.create!(route_plan: plan, team: team, route: route)

    dup = described_class.new(route_plan: plan, team: team, route: route)
    expect(dup).not_to be_valid
    expect(dup.errors[:team_id]).to be_present

    other_plan = FactoryBot.create(:cartographer_route_plan, race: plan.race)
    other_route = FactoryBot.create(:cartographer_route, route_plan: other_plan)
    cross_plan = described_class.new(route_plan: plan, team: FactoryBot.create(:team, race: plan.race),
                                     route: other_route)
    expect(cross_plan).not_to be_valid
    expect(cross_plan.errors[:route]).to be_present

    other_race_team = FactoryBot.create(:team)
    cross_race = described_class.new(route_plan: plan, team: other_race_team, route: route)
    expect(cross_race).not_to be_valid
    expect(cross_race.errors[:team]).to be_present
  end

  it "cascades away on team.destroy!, Team.delete_all, Teams::AdminDelete, and route.destroy!" do
    admin = FactoryBot.create(:admin_user)
    t1 = FactoryBot.create(:team, race: plan.race)
    t2 = FactoryBot.create(:team, race: plan.race)
    t3 = FactoryBot.create(:team, race: plan.race)
    a1 = described_class.create!(route_plan: plan, team: t1, route: route)
    a2 = described_class.create!(route_plan: plan, team: t2, route: route)
    a3 = described_class.create!(route_plan: plan, team: t3, route: route)
    a4 = described_class.create!(route_plan: plan, team: team, route: route)

    t1.destroy!
    expect(described_class.exists?(a1.id)).to be(false)

    Team.where(id: t2.id).delete_all
    expect(described_class.exists?(a2.id)).to be(false)

    result = Teams::AdminDelete.call(
      user: admin,
      race: plan.race,
      team_ids: [t3.id],
      reviewed: { t3.id.to_s => 0 },
      confirmation: "DELETE 1 TEAM"
    )
    expect(result.ok).to be(true)
    expect(described_class.exists?(a3.id)).to be(false)

    route.destroy!
    expect(described_class.exists?(a4.id)).to be(false)
  end
end
