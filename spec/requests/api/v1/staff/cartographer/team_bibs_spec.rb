# frozen_string_literal: true

require "spec_helper"

describe "API v1 staff cartographer team bibs", type: :request do
  let(:cartographer) { FactoryBot.create(:cartographer_user) }
  let(:admin) { FactoryBot.create(:admin_user) }
  let(:race) { FactoryBot.create(:race) }
  let(:other_race) { FactoryBot.create(:race) }
  let!(:team_a) { FactoryBot.create(:team, race: race, assigned_team_number: 10, bib_number: nil) }
  let!(:team_b) { FactoryBot.create(:team, race: race, assigned_team_number: 11, bib_number: 7) }
  let!(:other_race_team) { FactoryBot.create(:team, race: other_race, bib_number: 9) }

  describe "authorization" do
    it "returns 401 when logged out" do
      put "/api/v1/staff/cartographer/races/#{race.id}/teams/#{team_a.id}/bib", as: :json, params: { bib_number: 3 }
      expect(response).to have_http_status(:unauthorized)
    end

    %i[user operator_user refunder_user].each do |factory|
      it "returns 403 for #{factory}" do
        api_login(FactoryBot.create(factory))
        put "/api/v1/staff/cartographer/races/#{race.id}/teams/#{team_a.id}/bib", as: :json, params: { bib_number: 3 }
        expect(response).to have_http_status(:forbidden)
        delete "/api/v1/staff/cartographer/races/#{race.id}/bibs"
        expect(response).to have_http_status(:forbidden)
      end
    end

    it "allows admin" do
      api_login(admin)
      put "/api/v1/staff/cartographer/races/#{race.id}/teams/#{team_a.id}/bib", as: :json, params: { bib_number: 12 }
      expect(response).to have_http_status(:ok)
    end
  end

  describe "PUT bib" do
    before { api_login(cartographer) }

    it "assigns and clears a bib number" do
      put "/api/v1/staff/cartographer/races/#{race.id}/teams/#{team_a.id}/bib", as: :json, params: { bib_number: 42 }
      expect(response).to have_http_status(:ok)
      expect(json["team"]).to eq(
        "id" => team_a.id,
        "assigned_team_number" => 10,
        "bib_number" => 42,
        "display_number" => 42
      )

      put "/api/v1/staff/cartographer/races/#{race.id}/teams/#{team_a.id}/bib", as: :json, params: { bib_number: "" }
      expect(response).to have_http_status(:ok)
      expect(json["team"]["bib_number"]).to be_nil
      expect(json["team"]["display_number"]).to eq(10)
    end

    it "returns 422 on duplicate or invalid bibs and 404 on cross-race team" do
      put "/api/v1/staff/cartographer/races/#{race.id}/teams/#{team_a.id}/bib", as: :json, params: { bib_number: 7 }
      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["code"]).to eq("duplicate_bib_number")

      %w[0 -1 abc].each do |bad|
        put "/api/v1/staff/cartographer/races/#{race.id}/teams/#{team_a.id}/bib", as: :json, params: { bib_number: bad }
        expect(response).to have_http_status(:unprocessable_entity)
        expect(json["code"]).to eq("invalid_bib_number")
      end

      put "/api/v1/staff/cartographer/races/#{race.id}/teams/#{other_race_team.id}/bib",
          as: :json, params: { bib_number: 55 }
      expect(response).to have_http_status(:not_found)
      expect(json["code"]).to eq("not_found")
    end

    it "updates a legacy team with stale jsonform without failing validations" do
      jsonform_race = FactoryBot.create(:race_with_jsonform)
      legacy_team = FactoryBot.create(:team, race: jsonform_race)
      # rubocop:disable Rails/SkipsModelValidations
      legacy_team.update_column(:jsonform, '{"stale":"answer"}')
      # rubocop:enable Rails/SkipsModelValidations

      put "/api/v1/staff/cartographer/races/#{jsonform_race.id}/teams/#{legacy_team.id}/bib",
          as: :json, params: { bib_number: 88 }
      expect(response).to have_http_status(:ok)
      expect(legacy_team.reload.bib_number).to eq(88)
    end
  end

  describe "DELETE bibs" do
    before { api_login(cartographer) }

    it "clears bibs only for the target race" do
      delete "/api/v1/staff/cartographer/races/#{race.id}/bibs"
      expect(response).to have_http_status(:ok)
      expect(json["cleared_count"]).to eq(1)
      expect(team_b.reload.bib_number).to be_nil
      expect(other_race_team.reload.bib_number).to eq(9)
    end
  end

  describe "POST bibs/auto_fill" do
    before { api_login(cartographer) }

    it "sequentially assigns bibs and returns 422 on collision or invalid start_number" do
      post "/api/v1/staff/cartographer/races/#{race.id}/bibs/auto_fill",
           as: :json, params: { start_number: 101, team_ids: [team_a.id, team_b.id] }
      expect(response).to have_http_status(:ok)
      expect(json).to eq(
        "assigned_count" => 2,
        "assignments" => { team_a.id.to_s => 101, team_b.id.to_s => 102 }
      )
      expect(team_a.reload.bib_number).to eq(101)
      expect(team_b.reload.bib_number).to eq(102)

      post "/api/v1/staff/cartographer/races/#{race.id}/bibs/auto_fill",
           as: :json, params: { start_number: 0, team_ids: [team_a.id] }
      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["code"]).to eq("invalid_bib_number")
    end
  end
end
