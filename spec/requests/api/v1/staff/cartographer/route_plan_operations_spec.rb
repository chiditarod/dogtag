# frozen_string_literal: true

require "spec_helper"

describe "/api/v1/staff/cartographer/route_plans/:route_plan_id/operations", type: :request do
  let(:plan) { FactoryBot.create(:cartographer_route_plan, :with_endpoints_in_pool, num_stops: 0) }

  it "forbids operators without :cartographer" do
    api_login(FactoryBot.create(:operator_user))
    post "/api/v1/staff/cartographer/route_plans/#{plan.id}/operations/generate_routes"
    expect(response).to have_http_status(:forbidden)
  end

  it "enqueues generate_routes and rank_routes with 409 conflict protection, and runs auto_select" do
    api_login(FactoryBot.create(:cartographer_user))
    allow(Workers::Cartographer::GenerateRoutes).to receive(:perform_async).and_return("jid-gen")
    allow(Workers::Cartographer::RankRoutes).to receive(:perform_async).and_return("jid-rank")

    post "/api/v1/staff/cartographer/route_plans/#{plan.id}/operations/generate_routes"
    expect(response).to have_http_status(:accepted)
    job_id = response.parsed_body["id"]

    post "/api/v1/staff/cartographer/route_plans/#{plan.id}/operations/generate_routes"
    expect(response).to have_http_status(:conflict)
    expect(response.parsed_body).to include("code" => "job_already_running", "active_job_id" => job_id)

    post "/api/v1/staff/cartographer/route_plans/#{plan.id}/operations/rank_routes"
    expect(response).to have_http_status(:accepted)

    leg = Cartographer::Leg.create!(start: plan.start, finish: plan.finish, distance: 1609.34)
    route = plan.routes.build(complete: true, leg_threshold_crossed: true)
    route.legs_routes.build(leg: leg, position: 1)
    route.save!

    custom_route = FactoryBot.create(:cartographer_route, route_plan: plan, name: "Route ART",
                                                          custom: true, complete: true, selected: true)

    post "/api/v1/staff/cartographer/route_plans/#{plan.id}/operations/auto_select", params: { count: 0 }
    expect(response).to have_http_status(:unprocessable_entity)

    post "/api/v1/staff/cartographer/route_plans/#{plan.id}/operations/auto_select", params: { count: 1 }
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body["route_ids"]).to eq([route.id])
    expect(route.reload.selected).to be(true)
    expect(custom_route.reload.selected).to be(true)
  end
end
