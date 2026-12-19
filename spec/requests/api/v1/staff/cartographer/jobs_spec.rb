# frozen_string_literal: true

require "spec_helper"

describe "/api/v1/staff/cartographer/jobs", type: :request do
  after { Timecop.return }

  before { api_login(FactoryBot.create(:cartographer_user)) }

  it "lists recent jobs without mutating stalled jobs on GET" do
    now = Time.zone.local(2026, 12, 19, 12, 0, 0)
    Timecop.freeze(now) do
      stalled = FactoryBot.create(:cartographer_job, status: "running",
                                                     started_at: now - 20.minutes, updated_at: now - 20.minutes)

      get "/api/v1/staff/cartographer/jobs/#{stalled.id}"
      expect(response).to have_http_status(:ok)
      expect(response.parsed_body["status"]).to eq("running")
      expect(stalled.reload.status).to eq("running")

      get "/api/v1/staff/cartographer/jobs"
      expect(response).to have_http_status(:ok)
      expect(response.parsed_body["jobs"].map { |j| j["id"] }).to include(stalled.id)
      expect(stalled.reload.status).to eq("running")

      Workers::Cartographer::PruneExports.new.run(nil)
      expect(stalled.reload.status).to eq("failed")
    end
  end

  it "filters jobs by active status and route_plan_id" do
    plan = FactoryBot.create(:cartographer_route_plan)
    global_active = FactoryBot.create(:cartographer_job, route_plan: nil, status: "running",
                                                         job_type: "geocode_locations")
    plan_active = FactoryBot.create(:cartographer_job, route_plan: plan, status: "pending",
                                                       job_type: "generate_routes")
    FactoryBot.create(:cartographer_job, route_plan: plan, status: "completed",
                                         job_type: "rank_routes")

    get "/api/v1/staff/cartographer/jobs", params: { active: "true" }
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body["jobs"].pluck("id")).to contain_exactly(global_active.id, plan_active.id)

    get "/api/v1/staff/cartographer/jobs", params: { active: "true", route_plan_id: "none" }
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body["jobs"].pluck("id")).to eq([global_active.id])

    get "/api/v1/staff/cartographer/jobs", params: { active: "true", route_plan_id: plan.id }
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body["jobs"].pluck("id")).to eq([plan_active.id])
  end
end
