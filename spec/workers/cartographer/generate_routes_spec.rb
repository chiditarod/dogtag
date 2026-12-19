# frozen_string_literal: true

require "spec_helper"

describe Workers::Cartographer::GenerateRoutes do
  it "scopes lock args per route plan and records truncation metadata" do
    expect(described_class.lock_args([{ "route_plan_id" => 9 }])).to eq(["generate_routes", 9])

    plan = FactoryBot.create(:cartographer_route_plan)
    job = FactoryBot.create(:cartographer_job, route_plan: plan, job_type: "generate_routes")
    fake_result = Cartographer::RouteGenerator::Result.new(
      created_count: 5, skipped_duplicates: 1, visited_states: 120, truncated: true
    )
    allow(Cartographer::RouteGenerator).to receive(:call).with(plan).and_return(fake_result)

    described_class.new.perform("job_id" => job.id, "route_plan_id" => plan.id)

    expect(job.reload.status).to eq("completed")
    expect(job.message).to include("search limit reached")
    expect(job.metadata).to include("created_count" => 5, "skipped_duplicates" => 1, "truncated" => true)
  end
end
