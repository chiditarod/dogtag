# frozen_string_literal: true

require "spec_helper"

describe "/api/v1/staff/cartographer/legs", type: :request do
  before { api_login(FactoryBot.create(:cartographer_user)) }

  it "returns all legs for route_plan_id without truncating at limit" do
    a = FactoryBot.create(:cartographer_location)
    b = FactoryBot.create(:cartographer_location)
    c = FactoryBot.create(:cartographer_location)
    plan = FactoryBot.create(:cartographer_route_plan, start: a, finish: b)
    plan.locations << [a, b]
    in_plan = Cartographer::Leg.create!(start: a, finish: b, distance: 1200)
    mirror = Cartographer::Leg.find_by!(start: b, finish: a)
    Cartographer::Leg.create!(start: a, finish: c, distance: 1200)

    get "/api/v1/staff/cartographer/legs", params: { route_plan_id: plan.id, limit: 1 }

    expect(response).to have_http_status(:ok)
    expect(response.parsed_body["count"]).to eq(2)
    expect(response.parsed_body["legs"].pluck("id")).to contain_exactly(in_plan.id, mirror.id)

    get "/api/v1/staff/cartographer/legs", params: { limit: 1 }
    expect(response.parsed_body["legs"].size).to eq(1)
  end

  it "refuses deleting a leg referenced by a route and deletes an unused leg" do
    a = FactoryBot.create(:cartographer_location)
    b = FactoryBot.create(:cartographer_location)
    plan = FactoryBot.create(:cartographer_route_plan, start: a, finish: b)
    plan.locations << [a, b]
    used_leg = Cartographer::Leg.create!(start: a, finish: b, distance: 1200)
    mirror_unused = Cartographer::Leg.find_by!(start: b, finish: a)
    route = FactoryBot.create(:cartographer_route, route_plan: plan, custom: true)
    Cartographer::LegsRoute.create!(route: route, leg: used_leg, position: 1)

    delete "/api/v1/staff/cartographer/legs/#{used_leg.id}"
    expect(response).to have_http_status(:unprocessable_entity)
    expect(response.parsed_body["code"]).to eq("in_use")
    expect(Cartographer::Leg.exists?(used_leg.id)).to be(true)

    delete "/api/v1/staff/cartographer/legs/#{mirror_unused.id}"
    expect(response).to have_http_status(:no_content)
    expect(Cartographer::Leg.exists?(used_leg.id)).to be(true)
    expect(Cartographer::Leg.exists?(mirror_unused.id)).to be(false)
  end
end
