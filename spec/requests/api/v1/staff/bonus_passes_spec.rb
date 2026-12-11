# frozen_string_literal: true

require "spec_helper"
require "stripe_mock"

describe "API v1 staff bonus passes", type: :request do
  let!(:holder) { FactoryBot.create(:user, first_name: "Ada", last_name: "Racer") }
  let!(:race) { FactoryBot.create(:race, name: "Pass Race") }
  let(:operator) { FactoryBot.create(:operator_user, first_name: "Olive", last_name: "Operator") }
  let(:path) { "/api/v1/staff/users/#{holder.id}/bonus_passes" }
  let(:grant) { { bonus_pass: { race_id: race.id, count: 2, note: "Late request" } } }

  def query_count(&)
    count = 0
    callback = lambda do |*, payload|
      count += 1 unless payload[:cached] || %w[SCHEMA TRANSACTION].include?(payload[:name])
    end
    ActiveSupport::Notifications.subscribed(callback, "sql.active_record", &)
    count
  end

  describe "authorization" do
    it "is 401 when logged out" do
      get path
      expect(response).to have_http_status(:unauthorized)
    end

    it "is 403 for a racer" do
      api_login(holder)
      get path
      expect(response).to have_http_status(:forbidden)
      post path, params: grant, as: :json
      expect(response).to have_http_status(:forbidden)
      expect(SuperBonusPass.count).to eq(0)
    end

    it "lets a refunder read but not grant or revoke" do
      pass = FactoryBot.create(:super_bonus_pass, user: holder, race: race)
      api_login(FactoryBot.create(:refunder_user))

      get path
      expect(response).to have_http_status(:ok)
      expect(json["can_edit"]).to be(false)
      expect(json["races"].first["passes"].first["id"]).to eq(pass.id)

      post path, params: grant, as: :json
      expect(response).to have_http_status(:forbidden)
      delete "/api/v1/staff/bonus_passes/#{pass.id}"
      expect(response).to have_http_status(:forbidden)
      expect(SuperBonusPass.count).to eq(1)
      expect(pass.reload.revoked_at).to be_nil
    end
  end

  describe "GET" do
    before { api_login(operator) }

    it "lists open races, races with passes, and each pass, ordered by race date" do
      old_race = FactoryBot.create(:race, name: "Old Race")
      unrelated = FactoryBot.create(:race, name: "Unrelated Old")
      [old_race, unrelated].each do |r|
        r.update_columns(registration_close: 3.days.ago, final_edits_close: 1.day.ago, # rubocop:disable Rails/SkipsModelValidations -- test setup writes past validations
                         race_datetime: race.race_datetime - 1.month)
      end
      later = FactoryBot.create(:race, name: "Later Race", race_datetime: race.race_datetime + 1.month)
      FactoryBot.create(:super_bonus_pass, :revoked, user: holder, race: old_race, note: "n", granted_by: operator)
      mine = FactoryBot.create(:super_bonus_pass, user: holder, race: race, granted_by: operator, note: "Hi")
      other = FactoryBot.create(:super_bonus_pass, :reserved, user: holder, race: later)
      other.granted_by.destroy

      get path

      expect(response).to have_http_status(:ok)
      expect(json["can_edit"]).to be(true)
      expect(json["races"].map { |r| r["race"]["name"] }).to eq(["Old Race", "Pass Race", "Later Race"])
      expect(json["races"][1]["race"].keys).to match_array(%w[id name final_edits_close time_zone])
      pass = json["races"][1]["passes"].first
      expect(pass).to include("id" => mine.id, "state" => "available", "note" => "Hi", "team" => nil,
                              "granted_by" => { "id" => operator.id, "name" => "Olive Operator" }, "revoked_by" => nil)
      reserved = json["races"][2]["passes"].first
      expect(reserved).to include("state" => "reserved", "granted_by" => nil)
      expect(reserved["team"]).to eq("id" => other.team_id, "name" => other.team.name)
      revoked = json["races"][0]["passes"].first
      expect(revoked["state"]).to eq("revoked")
      expect(revoked["revoked_by"]["id"]).to be_present
    end

    it "is 404 for an unknown user" do
      get "/api/v1/staff/users/0/bonus_passes"
      expect(response).to have_http_status(:not_found)
    end

    it "does not query per pass" do
      FactoryBot.create_list(:super_bonus_pass, 2, :reserved, user: holder, race: race)
      get path
      baseline = query_count { get path }
      FactoryBot.create_list(:super_bonus_pass, 3, :reserved, user: holder, race: FactoryBot.create(:race))
      expect(query_count { get path }).to be <= baseline
    end
  end

  describe "POST" do
    before { api_login(operator) }

    it "grants the count of passes and returns the list" do
      expect { post path, params: grant, as: :json }.to change(SuperBonusPass, :count).by(2)

      expect(response).to have_http_status(:created)
      passes = SuperBonusPass.where(user: holder, race: race)
      expect(passes.map(&:state).uniq).to eq(["available"])
      expect(passes.map(&:granted_by_id).uniq).to eq([operator.id])
      expect(passes.map(&:note).uniq).to eq(["Late request"])
      expect(json["races"].find { |r| r["race"]["id"] == race.id }["passes"].size).to eq(2)
      expect(json["can_edit"]).to be(true)
    end

    [0, 6, nil, "x"].each do |count|
      it "refuses count #{count.inspect}" do
        post path, params: { bonus_pass: { race_id: race.id, count: count } }, as: :json

        expect(response).to have_http_status(:unprocessable_entity)
        expect(json["errors"]["count"]).to be_present
        expect(json["can_edit"]).to be(true)
        expect(SuperBonusPass.count).to eq(0)
      end
    end

    it "refuses a race past final edits" do
      closed = FactoryBot.create(:race, :after_final_edits_window)
      post path, params: { bonus_pass: { race_id: closed.id, count: 1 } }, as: :json

      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["errors"]["race_id"]).to be_present
      expect(SuperBonusPass.count).to eq(0)
    end

    it "refuses a note over 500 characters" do
      post path, params: { bonus_pass: { race_id: race.id, count: 1, note: "x" * 501 } }, as: :json

      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["errors"]["note"]).to be_present
      expect(SuperBonusPass.count).to eq(0)
    end

    it "refuses an unknown race" do
      post path, params: { bonus_pass: { race_id: 0, count: 1 } }, as: :json

      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["errors"]["race_id"]).to be_present
    end

    it "is 404 for an unknown user" do
      post "/api/v1/staff/users/0/bonus_passes", params: grant, as: :json
      expect(response).to have_http_status(:not_found)
    end
  end

  describe "DELETE" do
    let(:stripe_helper) { StripeMock.create_test_helper }

    before { api_login(operator) }

    it "revokes an available pass" do
      pass = FactoryBot.create(:super_bonus_pass, user: holder, race: race)
      delete "/api/v1/staff/bonus_passes/#{pass.id}"

      expect(response).to have_http_status(:ok)
      expect(pass.reload).to have_attributes(state: "revoked", revoked_by_id: operator.id)
      expect(json["can_edit"]).to be(true)
      expect(json["races"].first["passes"].first).to include("id" => pass.id, "state" => "revoked")
    end

    it "refuses a pass that is already final" do
      pass = FactoryBot.create(:super_bonus_pass, :revoked, user: holder, race: race)
      delete "/api/v1/staff/bonus_passes/#{pass.id}"

      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["code"]).to eq("already_final")
      expect(json["error"]).to be_present
      expect(json["can_edit"]).to be(true)
    end

    it "refuses a reserved pass whose team has paid, leaving it unchanged" do
      requirement = FactoryBot.create(:payment_requirement_with_tier, race: race)
      # A short roster, so paying does not finalize the team (finalizing would settle the pass).
      team = FactoryBot.create(:team, user: holder, race: race)
      pass = FactoryBot.create(:super_bonus_pass, user: holder, race: race, team: team, reserved_at: Time.zone.now)
      expect(requirement.complete(team.id, holder, "amount" => 5000, "charge_id" => "ch_pass_test")).to be_truthy

      delete "/api/v1/staff/bonus_passes/#{pass.id}"

      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["code"]).to eq("pass_in_use_by_paid_team")
      expect(pass.reload.state).to eq("reserved")
      expect(pass.revoked_at).to be_nil
    end

    it "is 404 for an unknown pass" do
      delete "/api/v1/staff/bonus_passes/0"
      expect(response).to have_http_status(:not_found)
    end

    context "when the race has closed and the team is unpaid" do
      let!(:requirement) { FactoryBot.create(:payment_requirement_with_tier) }
      let!(:team) { FactoryBot.create(:team, :with_enough_people, user: holder, race: requirement.race) }

      before do
        requirement.race.update_columns(registration_close: 1.day.ago, final_edits_close: 1.week.from_now) # rubocop:disable Rails/SkipsModelValidations -- test setup writes past validations
        StripeMock.start
      end
      after { StripeMock.stop }

      it "revoking its reserved pass makes the racer's payment answer 403 registration_closed" do
        pass = FactoryBot.create(:super_bonus_pass, user: holder, race: requirement.race, team: team,
                                                    reserved_at: Time.zone.now)
        delete "/api/v1/staff/bonus_passes/#{pass.id}"
        expect(response).to have_http_status(:ok)

        api_login(holder)
        expect(Stripe::Charge).not_to receive(:create)
        post "/api/v1/teams/#{team.id}/payments",
             params: { requirement_id: requirement.id, stripe_token: stripe_helper.generate_card_token,
                       stripe_email: holder.email },
             as: :json

        expect(response).to have_http_status(:forbidden)
        expect(json["error"]).to eq(I18n.t("api.errors.registration_closed"))
        expect(team.reload).not_to be_finalized
        expect(CompletedRequirement.count).to eq(0)
      end
    end
  end
end
