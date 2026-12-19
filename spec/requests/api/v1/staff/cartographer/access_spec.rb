# frozen_string_literal: true

require "spec_helper"

describe "API v1 staff cartographer access", type: :request do
  describe "GET /api/v1/staff/cartographer/stats" do
    it "returns 401 when logged out" do
      get "/api/v1/staff/cartographer/stats"
      expect(response).to have_http_status(:unauthorized)
    end

    %i[user refunder_user operator_user].each do |factory|
      it "returns 403 for #{factory}" do
        api_login(FactoryBot.create(factory))
        get "/api/v1/staff/cartographer/stats"
        expect(response).to have_http_status(:forbidden)
        expect(json["locations"]).to be_nil
      end
    end

    %i[cartographer_user admin_user].each do |factory|
      it "returns 200 for #{factory}" do
        api_login(FactoryBot.create(factory))
        get "/api/v1/staff/cartographer/stats"
        expect(response).to have_http_status(:ok)
        expect(json).to include("locations")
      end
    end
  end

  describe "isolation of a :cartographer-only user from other staff surfaces" do
    let(:cartographer) { FactoryBot.create(:cartographer_user) }
    let!(:race) { FactoryBot.create(:race) }
    let!(:other_team) { FactoryBot.create(:team, race: race) }
    let!(:own_team) { FactoryBot.create(:team, race: race, user: cartographer, name: "Map Makers") }

    before { api_login(cartographer) }

    it "returns 403 on other staff endpoints and 404 on /sidekiq" do
      delete_params = {
        race_id: race.id,
        team_ids: [other_team.id],
        reviewed: {},
        confirmation: "DELETE 1 TEAM"
      }
      [
        [:get, "/api/v1/staff/races"],
        [:get, "/api/v1/staff/races/#{race.id}/export.csv"],
        [:get, "/api/v1/staff/users"],
        [:get, "/api/v1/staff/payments"],
        [:get, "/api/v1/staff/sent_emails"],
        [:get, "/api/v1/staff/teams/#{other_team.id}"],
        [:get, "/api/v1/staff/teams/#{own_team.id}"],
        [:post, "/api/v1/staff/team_deletions", delete_params]
      ].each do |method, path, params|
        public_send(method, path, params: params, as: :json)
        message = "expected 403 for #{method.upcase} #{path}, got #{response.status}"
        expect(response).to have_http_status(:forbidden), message
      end

      get "/sidekiq"
      expect(response).to have_http_status(:not_found)
    end

    it "returns nil staff fields and nil emails on GET /api/v1/races/:id/registrations" do
      get "/api/v1/races/#{race.id}/registrations"
      expect(response).to have_http_status(:ok)
      expect(json["emails"]).to be_nil
      expect(json.dig("viewer", "staff")).to be(false)
      all_rows = Array(json["finalized"]) + Array(json["registering"])
      expect(all_rows).to be_present
      expect(all_rows.pluck("staff")).to all(be_nil)
    end

    it "still lets a :cartographer-only user view and edit their own team via racer endpoints" do
      get "/api/v1/teams/#{own_team.id}"
      expect(response).to have_http_status(:ok)
      expect(json.dig("team", "name")).to eq("Map Makers")

      patch "/api/v1/teams/#{own_team.id}", params: { team: { name: "Route Makers" } }, as: :json
      expect(response).to have_http_status(:ok)
      expect(own_team.reload.name).to eq("Route Makers")
    end
  end

  describe "role management by admin" do
    it "lets an admin grant and revoke the cartographer role" do
      admin = FactoryBot.create(:admin_user)
      volunteer = FactoryBot.create(:user)
      api_login(admin)

      patch "/api/v1/staff/users/#{volunteer.id}", params: { user: { roles: ["cartographer"] } }, as: :json
      expect(response).to have_http_status(:ok)
      expect(json.dig("user", "roles")).to eq(["cartographer"])
      expect(volunteer.reload).to be_is(:cartographer)

      patch "/api/v1/staff/users/#{volunteer.id}", params: { user: { roles: [] } }, as: :json
      expect(response).to have_http_status(:ok)
      expect(json.dig("user", "roles")).to eq([])
      expect(volunteer.reload).not_to be_is(:cartographer)
    end
  end
end
