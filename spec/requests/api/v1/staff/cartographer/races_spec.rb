# frozen_string_literal: true

require "spec_helper"

describe "GET /api/v1/staff/cartographer/races", type: :request do
  let(:cartographer) { FactoryBot.create(:cartographer_user) }

  it "returns non-PII race summaries including archival races with nil limits" do
    api_login(cartographer)
    race = FactoryBot.create(:race, name: "Race Current", max_teams: 100, people_per_team: 5)
    FactoryBot.create(:finalized_team, race: race)
    plan = FactoryBot.create(:cartographer_route_plan, :active, race: race)

    archival = FactoryBot.create(:race, name: "Race Archival")
    archival.update_columns(max_teams: nil, people_per_team: nil, race_datetime: nil) # rubocop:disable Rails/SkipsModelValidations

    get "/api/v1/staff/cartographer/races"

    expect(response).to have_http_status(:ok)
    races = response.parsed_body.fetch("races")
    current_row = races.find { |r| r["id"] == race.id }
    archival_row = races.find { |r| r["id"] == archival.id }

    expect(current_row).to include(
      "name" => "Race Current",
      "max_teams" => 100,
      "people_per_team" => 5,
      "team_count" => 1,
      "finalized_team_count" => 1,
      "route_plan_count" => 1,
      "active_route_plan_id" => plan.id
    )
    expect(current_row.keys).not_to include("email", "racer_emails", "money_totals", "jsonform")
    expect(archival_row).to include("max_teams" => nil, "people_per_team" => nil, "race_datetime" => nil)
  end

  describe "active plan readiness" do
    def query_count(&)
      count = 0
      callback = lambda do |*, payload|
        count += 1 unless payload[:cached] || %w[SCHEMA TRANSACTION].include?(payload[:name])
      end
      ActiveSupport::Notifications.subscribed(callback, "sql.active_record", &)
      count
    end

    def race_with_active_plan(name)
      race = FactoryBot.create(:race, name: name)
      plan = FactoryBot.create(:cartographer_route_plan, :active, race: race, name: "#{name} Plan")
      picked = FactoryBot.create(:cartographer_route, route_plan: plan, complete: true, selected: true)
      FactoryBot.create(:cartographer_route, route_plan: plan, complete: true)
      FactoryBot.create(:cartographer_route, route_plan: plan, complete: false, selected: false)
      finalized = FactoryBot.create(:team, race: race)
      finalized.update_column(:finalized, true) # rubocop:disable Rails/SkipsModelValidations
      FactoryBot.create(:cartographer_team_assignment, route_plan: plan, route: picked, team: finalized)
      # An unfinalized team's assignment is not counted against the finalized team count.
      FactoryBot.create(:cartographer_team_assignment, route_plan: plan, route: picked,
                                                       team: FactoryBot.create(:team, race: race))
      FactoryBot.create(:cartographer_export, route_plan: plan)
      [race, plan]
    end

    it "summarizes each race's active plan in a constant number of queries" do
      api_login(cartographer)
      race, plan = race_with_active_plan("Race Ready")
      bare = FactoryBot.create(:race, name: "Race Bare")
      FactoryBot.create(:cartographer_route_plan, race: bare)

      one = query_count { get "/api/v1/staff/cartographer/races" }
      rows = response.parsed_body.fetch("races").index_by { |r| r["id"] }
      expect(rows[race.id]).to include(
        "active_route_plan_id" => plan.id,
        "active_plan_name" => "Race Ready Plan",
        "active_plan_complete_routes" => 2,
        "active_plan_selected_routes" => 1,
        "active_plan_assigned_teams" => 1,
        "has_exports" => true
      )
      expect(rows[bare.id]).to include(
        "active_route_plan_id" => nil,
        "active_plan_name" => nil,
        "active_plan_complete_routes" => 0,
        "active_plan_selected_routes" => 0,
        "active_plan_assigned_teams" => 0,
        "has_exports" => false
      )

      race_with_active_plan("Race Two")
      race_with_active_plan("Race Three")

      expect(query_count { get "/api/v1/staff/cartographer/races" }).to eq(one)
      expect(response.parsed_body.fetch("races").size).to eq(4)
    end
  end

  it "forbids operators without the cartographer role" do
    api_login(FactoryBot.create(:operator_user))

    get "/api/v1/staff/cartographer/races"

    expect(response).to have_http_status(:forbidden)
  end
end
