# frozen_string_literal: true

require "spec_helper"

describe Workers::Cartographer::RankRoutes do
  it "ranks non-custom routes and records ranked_count" do
    expect(described_class.lock_args([{ "route_plan_id" => 9 }])).to eq(["rank_routes", 9])

    plan = FactoryBot.create(:cartographer_route_plan, :with_endpoints_in_pool, num_stops: 0)
    leg = Cartographer::Leg.create!(start: plan.start, finish: plan.finish, distance: 1609.34)
    route = plan.routes.build(complete: true, leg_threshold_crossed: true)
    route.legs_routes.build(leg: leg, position: 1)
    route.save!
    job = FactoryBot.create(:cartographer_job, route_plan: plan, job_type: "rank_routes")

    described_class.new.perform("job_id" => job.id, "route_plan_id" => plan.id)

    expect(job.reload.status).to eq("completed")
    expect(job.metadata["ranked_count"]).to eq(1)
  end
end
