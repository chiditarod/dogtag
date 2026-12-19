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
      "complete_routes" => 1
    )
  end
end
