# frozen_string_literal: true

require "spec_helper"

describe "/api/v1/staff/cartographer/operations", type: :request do
  before { api_login(FactoryBot.create(:cartographer_user)) }

  describe "POST /geocode" do
    it "returns 422 when nothing needs geocoding, 202 when enqueued, and 409 on conflict" do
      post "/api/v1/staff/cartographer/operations/geocode"
      expect(response).to have_http_status(:unprocessable_entity)
      expect(response.parsed_body["code"]).to eq("no_locations")

      FactoryBot.create(:cartographer_location, lat: nil, lng: nil)
      allow(Workers::Cartographer::GeocodeLocations).to receive(:perform_async).and_return("jid-1")

      post "/api/v1/staff/cartographer/operations/geocode"
      expect(response).to have_http_status(:accepted)
      job_id = response.parsed_body["id"]

      post "/api/v1/staff/cartographer/operations/geocode"
      expect(response).to have_http_status(:conflict)
      expect(response.parsed_body).to include("code" => "job_already_running", "active_job_id" => job_id)
    end
  end

  describe "POST /generate_legs" do
    it "returns 422 with fewer than 2 locations and 202 when enqueued" do
      FactoryBot.create(:cartographer_location)
      post "/api/v1/staff/cartographer/operations/generate_legs"
      expect(response).to have_http_status(:unprocessable_entity)
      expect(response.parsed_body["code"]).to eq("insufficient_locations")

      FactoryBot.create(:cartographer_location)
      allow(Workers::Cartographer::GenerateLegs).to receive(:perform_async).and_return("jid-2")

      post "/api/v1/staff/cartographer/operations/generate_legs", params: { mock: true }
      expect(response).to have_http_status(:accepted)
      expect(response.parsed_body["job_type"]).to eq("generate_legs")
    end
  end
end
