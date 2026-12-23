# frozen_string_literal: true

require "spec_helper"

describe "GET /api/v1/staff/cartographer/stats", type: :request do
  it "returns live Cartographer counts" do
    api_login(FactoryBot.create(:cartographer_user))
    loc1 = FactoryBot.create(:cartographer_location)
    loc2 = FactoryBot.create(:cartographer_location, lat: nil, lng: nil)
    Cartographer::Leg.create!(start: loc1, finish: loc2, distance: 1200)
    plan = FactoryBot.create(:cartographer_route_plan, start: loc1, finish: loc2)
    FactoryBot.create(:cartographer_route, route_plan: plan, complete: true)
    FactoryBot.create(:cartographer_route, route_plan: plan, complete: false)

    get "/api/v1/staff/cartographer/stats"

    expect(response).to have_http_status(:ok)
    expect(response.parsed_body).to eq(
      "locations" => 2,
      "ungeocoded_locations" => 1,
      "legs" => 2,
      "route_plans" => 1,
      "routes" => 2,
      "complete_routes" => 1,
      "active_plan_selected_routes" => 0,
      "active_plan_assigned_teams" => 0,
      "has_exports" => false
    )
  end

  it "reports selected routes, assigned teams and live exports of active plans only" do
    api_login(FactoryBot.create(:cartographer_user))
    active = FactoryBot.create(:cartographer_route_plan, :active)
    inactive = FactoryBot.create(:cartographer_route_plan, race: active.race)
    picked = FactoryBot.create(:cartographer_route, route_plan: active, complete: true, selected: true)
    FactoryBot.create(:cartographer_route, route_plan: active, complete: true, selected: false)
    FactoryBot.create(:cartographer_route, route_plan: inactive, complete: true, selected: true)
    2.times do
      team = FactoryBot.create(:team, race: active.race)
      team.update_column(:finalized, true) # rubocop:disable Rails/SkipsModelValidations
      FactoryBot.create(:cartographer_team_assignment, route_plan: active, route: picked, team: team)
    end
    # Unfinalized teams are not counted.
    FactoryBot.create(:cartographer_team_assignment, route_plan: active, route: picked,
                                                     team: FactoryBot.create(:team, race: active.race))
    FactoryBot.create(:cartographer_team_assignment, route_plan: inactive,
                                                     route: inactive.routes.first)
    FactoryBot.create(:cartographer_export, route_plan: inactive)
    expired = FactoryBot.create(:cartographer_export, route_plan: active)
    expired.update_columns(expires_at: 1.minute.ago) # rubocop:disable Rails/SkipsModelValidations

    get "/api/v1/staff/cartographer/stats"

    expect(response.parsed_body).to include(
      "active_plan_selected_routes" => 1, "active_plan_assigned_teams" => 2, "has_exports" => false
    )

    FactoryBot.create(:cartographer_export, route_plan: active)
    get "/api/v1/staff/cartographer/stats"
    expect(response.parsed_body["has_exports"]).to be(true)
  end
end
