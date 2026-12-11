# frozen_string_literal: true

require "spec_helper"
require "stripe_mock"

# Each racer endpoint that a Super Bonus Pass opens: it is allowed, and the pass is reserved for the
# team before the write or the charge.
describe "API v1 with a Super Bonus Pass", type: :request do
  let(:holder) { FactoryBot.create(:user) }
  let(:operator) { FactoryBot.create(:operator_user) }
  let(:team_params) { { name: "Pass Wheelers", description: "Let in", experience: 1 } }

  def grant(race, user: holder) = FactoryBot.create(:super_bonus_pass, user: user, race: race)

  before { api_login(holder) }

  describe "creating a team" do
    it "creates a team in a full race and reserves the pass for it" do
      race = FactoryBot.create(:full_race)
      pass = grant(race)

      expect do
        post "/api/v1/teams", params: { race_id: race.id, team: team_params }, as: :json
      end.to change(Team, :count).by(1)

      expect(response).to have_http_status(:created)
      expect(pass.reload).to have_attributes(state: "reserved", team_id: json["team"]["id"])
      expect(json["team"]["access"]).to include("pay" => true, "edit_team" => true)
    end

    it "creates a team after registration closes, even when the holder already has one" do
      race = FactoryBot.create(:race, :registration_closed)
      FactoryBot.create(:finalized_team, user: holder, race: race)
      pass = grant(race)

      post "/api/v1/teams", params: { race_id: race.id, team: team_params }, as: :json

      expect(response).to have_http_status(:created)
      expect(pass.reload.team_id).to eq(json["team"]["id"])
    end

    it "does not reserve a pass while the race is open with places free" do
      race = FactoryBot.create(:race)
      pass = grant(race)

      post "/api/v1/teams", params: { race_id: race.id, team: team_params }, as: :json

      expect(response).to have_http_status(:created)
      expect(pass.reload.state).to eq("available")
    end

    it "refuses once the only pass is held by another team" do
      race = FactoryBot.create(:full_race)
      FactoryBot.create(:super_bonus_pass, :reserved, user: holder, race: race)

      expect do
        post "/api/v1/teams", params: { race_id: race.id, team: team_params }, as: :json
      end.not_to change(Team, :count)
      expect(response).to have_http_status(:forbidden)
    end
  end

  describe "editing after registration closes" do
    let(:race) { FactoryBot.create(:race_with_jsonform, :registration_closed) }
    let!(:team) { FactoryBot.create(:team, user: holder, race: race) }
    let!(:pass) { grant(race) }

    it "renames the team and reserves the pass" do
      put "/api/v1/teams/#{team.id}", params: { team: { name: "Renamed" } }, as: :json

      expect(response).to have_http_status(:ok)
      expect(team.reload.name).to eq("Renamed")
      expect(pass.reload.team_id).to eq(team.id)
    end

    it "adds a racer and reserves the pass" do
      person = { first_name: "Ada", last_name: "Pass", email: "ada-pass@example.com", phone: "312-555-0100",
                 experience: 1 }
      post "/api/v1/teams/#{team.id}/people", params: { person: person }, as: :json

      expect(response).to have_http_status(:created)
      expect(team.people.count).to eq(1)
      expect(pass.reload.team_id).to eq(team.id)
    end

    it "chooses a captain and reserves the pass" do
      racer = FactoryBot.create(:person, team: team)
      put "/api/v1/teams/#{team.id}/captain", params: { person_id: racer.id }, as: :json

      expect(response).to have_http_status(:ok)
      expect(team.reload.captain_id).to eq(racer.id)
      expect(pass.reload.team_id).to eq(team.id)
    end

    it "saves answers and reserves the pass" do
      answers = JSON.parse(Rails.root.join("spec/fixtures/files/valid_team_jsonform.json").read)
      put "/api/v1/teams/#{team.id}/questions", params: { answers: answers }, as: :json

      expect(response).to have_http_status(:ok)
      expect(team.reload.jsonform).to be_present
      expect(pass.reload.team_id).to eq(team.id)
    end

    it "refuses a second team once the pass is held by the first" do
      second = FactoryBot.create(:team, user: holder, race: race)
      put "/api/v1/teams/#{team.id}", params: { team: { name: "First" } }, as: :json
      expect(response).to have_http_status(:ok)

      put "/api/v1/teams/#{second.id}", params: { team: { name: "Second" } }, as: :json

      expect(response).to have_http_status(:forbidden)
      expect(json["error"]).to eq(I18n.t("api.errors.registration_closed"))
      expect(second.reload.name).not_to eq("Second")
    end

    it "never deletes a team through the pass" do
      delete "/api/v1/teams/#{team.id}"

      expect(response).to have_http_status(:forbidden)
      expect(Team.exists?(team.id)).to be(true)
      expect(pass.reload.state).to eq("available")
    end

    it "shows the holder the team's access, without reserving on a read" do
      get "/api/v1/teams/#{team.id}"

      expect(json["team"]["access"]).to include("edit_team" => true, "add_racers" => true, "pay" => true)
      expect(pass.reload.state).to eq("available")
    end
  end

  describe "paying" do
    let(:stripe_helper) { StripeMock.create_test_helper }
    let(:race) { FactoryBot.create(:full_race) }
    let!(:requirement) { FactoryBot.create(:payment_requirement_with_tier, race: race) }
    let!(:team) { FactoryBot.create(:team, :with_enough_people, user: holder, race: race) }
    let(:params) do
      { requirement_id: requirement.id, stripe_token: stripe_helper.generate_card_token, stripe_email: holder.email }
    end

    before do
      StripeMock.start
      allow(Rollbar).to receive(:warning)
    end
    after { StripeMock.stop }

    def pay(for_team = team) = post("/api/v1/teams/#{for_team.id}/payments", params: params, as: :json)

    it "charges a full race's team, then uses the pass when it finalizes, with no over-limit alert" do
      pass = grant(race)

      pay

      expect(response).to have_http_status(:created)
      expect(CompletedRequirement.where(team: team).count).to eq(1)
      expect(team.reload.finalized).to be(true)
      expect(pass.reload).to have_attributes(state: "used", team_id: team.id)
      expect(Rollbar).not_to have_received(:warning)
    end

    it "pays after registration closes" do
      race.update_columns(registration_close: 1.day.ago, max_teams: 10) # rubocop:disable Rails/SkipsModelValidations -- test setup writes past validations
      pass = grant(race)

      pay

      expect(response).to have_http_status(:created)
      expect(pass.reload.state).to eq("used")
    end

    it "refuses without charging when the pass is revoked while the payment starts" do
      pass = grant(race)
      allow_any_instance_of(RegistrationAccess).to receive(:reserve_pass!).and_wrap_original do |original, *args|
        pass.revoke!(by: operator)
        original.call(*args)
      end
      expect(Stripe::Charge).not_to receive(:create)

      pay

      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["code"]).to eq("race_full")
      expect(CompletedRequirement.count).to eq(0)
      expect(pass.reload.state).to eq("revoked")
    end

    it "lets one pass pay for one team only" do
      grant(race)
      second = FactoryBot.create(:team, :with_enough_people, user: holder, race: race)
      pay
      expect(response).to have_http_status(:created)

      expect(Stripe::Charge).not_to receive(:create)
      pay(second)

      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["code"]).to eq("race_full")
    end

    it "lets two passes pay for two teams" do
      2.times { grant(race) }
      second = FactoryBot.create(:team, :with_enough_people, user: holder, race: race)

      pay
      expect(response).to have_http_status(:created)
      pay(second)
      expect(response).to have_http_status(:created)
      expect(SuperBonusPass.used.where(team_id: [team.id, second.id]).count).to eq(2)
    end

    it "uses no pass while the race is open with places free" do
      race.update_column(:max_teams, 10) # rubocop:disable Rails/SkipsModelValidations -- test setup writes past validations
      pass = grant(race)

      pay

      expect(response).to have_http_status(:created)
      expect(team.reload.finalized).to be(true)
      expect(pass.reload.state).to eq("available")
    end

    it "never consumes a pass when staff take the payment" do
      pass = grant(race)
      api_login(operator)

      post "/api/v1/teams/#{team.id}/payments", params: params.merge(stripe_email: operator.email), as: :json

      expect(response).to have_http_status(:created)
      expect(pass.reload.state).to eq("available")
    end
  end
end
