# frozen_string_literal: true

require "spec_helper"

describe "API v1 staff cartographer exports", type: :request do
  let(:cartographer) { FactoryBot.create(:cartographer_user) }
  let(:race) { FactoryBot.create(:race) }
  let(:plan) { FactoryBot.create(:cartographer_route_plan, race: race) }
  let(:base_path) { "/api/v1/staff/cartographer/route_plans/#{plan.id}/exports" }

  describe "authorization" do
    it "returns 401 when logged out and 403 for non-cartographer roles" do
      get base_path
      expect(response).to have_http_status(:unauthorized)

      api_login(FactoryBot.create(:operator_user))
      get base_path
      expect(response).to have_http_status(:forbidden)
    end
  end

  describe "POST create, GET index, and GET download" do
    before { api_login(cartographer) }

    it "validates export_type, name_mode, and route_ids" do
      post base_path, as: :json, params: { export_type: "bogus" }
      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["code"]).to eq("invalid_export_type")

      post base_path, as: :json, params: { export_type: "timecard_pdf", name_mode: "bogus" }
      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["code"]).to eq("invalid_name_mode")

      post base_path, as: :json, params: { export_type: "route_pdf", route_ids: ["abc"] }
      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["code"]).to eq("invalid_route_ids")
    end

    it "enqueues export generation (202) and returns 409 when an export of that type is running" do
      allow(Workers::Cartographer::GeneratePdf).to receive(:perform_async).and_return("jid-1", nil)

      post base_path, as: :json, params: { export_type: "route_pdf" }
      expect(response).to have_http_status(:accepted)
      expect(json["job_type"]).to eq("export_route_pdf")

      post base_path, as: :json, params: { export_type: "route_pdf" }
      expect(response).to have_http_status(:conflict)
      expect(json["code"]).to eq("job_already_running")
    end

    it "lists non-expired exports without bytea data and streams PDFs with nosniff" do
      live = FactoryBot.create(:cartographer_export, route_plan: plan, filename: "live.pdf",
                                                     expires_at: 2.hours.from_now)
      expired = FactoryBot.create(:cartographer_export, route_plan: plan, filename: "old.pdf",
                                                        expires_at: 1.hour.ago)

      get base_path
      expect(response).to have_http_status(:ok)
      expect(json["exports"].pluck("id")).to eq([live.id])
      expect(json["exports"].first).not_to have_key("data")

      get "/api/v1/staff/cartographer/exports/#{live.id}/download"
      expect(response).to have_http_status(:ok)
      expect(response.headers["X-Content-Type-Options"]).to eq("nosniff")
      expect(response.body).to start_with("%PDF")

      get "/api/v1/staff/cartographer/exports/#{expired.id}/download"
      expect(response).to have_http_status(:gone)
      expect(json["code"]).to eq("export_expired")
    end
  end
end
