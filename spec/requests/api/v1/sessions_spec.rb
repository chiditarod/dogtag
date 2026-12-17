require "spec_helper"

describe "API v1 sessions", type: :request do
  let!(:user) { FactoryBot.create(:user) }

  describe "GET /api/v1/me bonus_passes" do
    it "lists only the caller's available and reserved passes for races still taking edits" do
      race = FactoryBot.create(:race)
      other_race = FactoryBot.create(:race)
      ended = FactoryBot.create(:race)
      ended.update_columns(final_edits_close: 1.day.ago) # rubocop:disable Rails/SkipsModelValidations -- test setup writes past validations
      FactoryBot.create_list(:super_bonus_pass, 2, user:, race:)
      reserved = FactoryBot.create(:super_bonus_pass, :reserved, user:, race:)
      FactoryBot.create(:super_bonus_pass, :used, user:, race: other_race)
      FactoryBot.create(:super_bonus_pass, user:, race: other_race, revoked_at: Time.zone.now)
      FactoryBot.create(:super_bonus_pass, user:, race: ended)
      FactoryBot.create(:super_bonus_pass, race:)

      api_login(user)
      get "/api/v1/me"

      expect(json["user"]["bonus_passes"]).to eq([
        { "race_id" => race.id, "available" => 2,
          "reserved" => [{ "team_id" => reserved.team_id, "team_name" => reserved.team.name }] }
      ])
    end

    it "is empty for a user with no passes" do
      api_login(user)
      get "/api/v1/me"
      expect(json["user"]["bonus_passes"]).to eq([])
    end
  end

  describe "POST /api/v1/session" do
    it "logs in with valid credentials" do
      post "/api/v1/session", params: { email: user.email, password: "12345678", remember_me: true }, as: :json
      expect(response).to have_http_status(:ok)
      expect(json["user"]).to include("id" => user.id, "email" => user.email, "first_name" => user.first_name)
      expect(session_user_id).to eq(user.id)
    end

    it "keeps the email and password out of the log" do
      log = capture_log do
        post "/api/v1/session", params: { email: user.email, password: "12345678" }, as: :json
      end

      expect(log).to include("Parameters:")
      expect(log).not_to include(user.email)
      expect(log).not_to include("12345678")
    end

    it "rejects bad credentials" do
      post "/api/v1/session", params: { email: user.email, password: "nope" }, as: :json
      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["error"]).to eq("login_failed")
      expect(json["errors"]).to eq({})
      expect(session_user_id).to be_nil
    end

    it "keeps the existing session when the new login fails" do
      api_login(user)
      post "/api/v1/session", params: { email: user.email, password: "wrong" }, as: :json
      expect(response).to have_http_status(:unprocessable_entity)
      expect(session_user_id).to eq(user.id)
    end

    it "returns 422 login_failed when fields are missing" do
      post "/api/v1/session", params: {}, as: :json
      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["error"]).to eq("login_failed")
    end

    it "switches to the new credentials when already logged in" do
      other = FactoryBot.create(:user)
      api_login(user)
      post "/api/v1/session", params: { email: other.email, password: "12345678" }, as: :json
      expect(response).to have_http_status(:ok)
      expect(json["user"]["id"]).to eq(other.id)
      expect(session_user_id).to eq(other.id)
    end
  end

  describe "DELETE /api/v1/session" do
    it "logs out" do
      api_login(user)
      delete "/api/v1/session"
      expect(response).to have_http_status(:no_content)
      expect(session_user_id).to be_nil
    end

    it "invalidates a replayed copy of the old cookie" do
      api_login(user)
      saved = cookies.to_hash
      delete "/api/v1/session"
      expect(session_user_id).to be_nil
      saved.each { |name, value| cookies[name] = value }
      get "/api/v1/me"
      expect(response).to have_http_status(:unauthorized)
    end

    it "returns 204 when not logged in" do
      delete "/api/v1/session"
      expect(response).to have_http_status(:no_content)
    end
  end

  describe "GET /api/v1/me" do
    it "returns the current user" do
      api_login(user)
      get "/api/v1/me"
      expect(response).to have_http_status(:ok)
      expect(json["user"].keys).to match_array(%w[id first_name last_name email phone roles bonus_passes])
      expect(json["user"]["roles"]).to eq([])
      expect(json["user"]["id"]).to eq(user.id)
    end

    it "includes roles" do
      refunder = FactoryBot.create(:refunder_user)
      api_login(refunder)
      get "/api/v1/me"
      expect(json["user"]["roles"]).to eq(["refunder"])
    end

    it "returns 401 when not logged in" do
      get "/api/v1/me"
      expect(response).to have_http_status(:unauthorized)
      expect(json).to eq("error" => "not_authenticated", "errors" => {})
    end
  end
end
