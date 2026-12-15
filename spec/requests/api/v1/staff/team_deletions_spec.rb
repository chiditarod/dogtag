# frozen_string_literal: true

require "spec_helper"

describe "API v1 staff team deletions", type: :request do
  let(:admin) { FactoryBot.create(:admin_user) }
  let(:race) { FactoryBot.create(:race, name: "Race Cleanup") }
  let(:path) { "/api/v1/staff/team_deletions" }
  let!(:first_team) { FactoryBot.create(:team, race: race, name: "First Cart") }
  let!(:second_team) { FactoryBot.create(:team, race: race, name: "Second Cart") }
  let(:ids) { [first_team.id, second_team.id] }

  def post_deletion(**overrides)
    team_ids = overrides.fetch(:team_ids, ids)
    count = team_ids.respond_to?(:size) ? team_ids.size : 1
    params = { race_id: race.id, team_ids: team_ids, reviewed: ids.to_h { |id| [id.to_s, 0] },
               confirmation: Teams::AdminDelete.confirmation_phrase(count) }
    post path, params: params.merge(overrides), as: :json
  end

  def paid(team, fee: "Race Registration", **attrs)
    requirement = FactoryBot.create(:payment_requirement_with_tier, race: race, name: fee)
    FactoryBot.create(:completed_requirement, requirement: requirement, team: team,
                                              charge_id: "ch_#{SecureRandom.hex(6)}", amount_cents: 7500, **attrs)
  end

  def expect_refusal(status, code, &)
    expect(&).not_to change(Team, :count)
    expect(response).to have_http_status(status)
    expect(json["code"]).to eq(code)
    expect(json["error"]).to be_present
    expect(json["errors"]).to be_a(Hash)
  end

  describe "authorization" do
    it "is 401 when logged out" do
      expect { post_deletion }.not_to change(Team, :count)
      expect(response).to have_http_status(:unauthorized)
    end

    it "is 403 for a racer, a refunder and an operator, leaving the teams alone" do
      [FactoryBot.create(:user), FactoryBot.create(:refunder_user), FactoryBot.create(:operator_user)].each do |user|
        api_login(user)
        expect { post_deletion }.not_to change(Team, :count)
        expect(response).to have_http_status(:forbidden)
      end
    end
  end

  describe "as an admin" do
    before { api_login(admin) }

    it "deletes the selected teams and names them" do
      untouched = FactoryBot.create(:team, race: race)

      expect { post_deletion }.to change(Team, :count).by(-2)

      expect(response).to have_http_status(:ok)
      expect(json["deleted"]).to match_array([{ "id" => first_team.id, "name" => "First Cart" },
                                              { "id" => second_team.id, "name" => "Second Cart" }])
      expect(Team.where(id: ids)).to be_empty
      expect(Team.exists?(untouched.id)).to be(true)
    end

    it "is a 404 for an unknown race" do
      expect_refusal(:not_found, nil) { post_deletion(race_id: Race.maximum(:id) + 1000) }
    end

    it "is a 400 when team_ids is not a list" do
      expect { post_deletion(team_ids: first_team.id.to_s) }.not_to change(Team, :count)
      expect(response).to have_http_status(:bad_request)
      expect(json["errors"]).to eq({})
    end

    it "is a 422 bad_request for duplicate or non-numeric ids" do
      expect_refusal(:unprocessable_entity, "bad_request") { post_deletion(team_ids: [first_team.id, first_team.id]) }
      expect_refusal(:unprocessable_entity, "bad_request") { post_deletion(team_ids: [first_team.id, "abc"]) }
    end

    it "is a 422 bad_request when reviewed is missing or not a map" do
      post path, params: { race_id: race.id, team_ids: ids, confirmation: "DELETE 2 TEAMS" }, as: :json
      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["code"]).to eq("bad_request")

      expect_refusal(:unprocessable_entity, "bad_request") { post_deletion(reviewed: "0") }
    end

    it "is a 422 empty_selection for an empty list" do
      expect_refusal(:unprocessable_entity, "empty_selection") { post_deletion(team_ids: [], reviewed: {}) }
    end

    it "is a 422 batch_too_large over 50 teams" do
      expect_refusal(:unprocessable_entity, "batch_too_large") { post_deletion(team_ids: (1..51).to_a, reviewed: {}) }
    end

    it "is a 422 unknown_teams naming each team not in the race" do
      elsewhere = FactoryBot.create(:team)

      expect_refusal(:unprocessable_entity, "unknown_teams") do
        post_deletion(team_ids: [first_team.id, elsewhere.id], reviewed: {}, confirmation: "DELETE 2 TEAMS")
      end
      expect(json["errors"]["team_ids"])
        .to eq(["Team #{elsewhere.id} isn't in Race Cleanup; it may already have been deleted."])
      expect(json).not_to have_key("blocked_teams")
    end

    it "is a 422 confirmation_mismatch, also for a blank confirmation" do
      expect_refusal(:unprocessable_entity, "confirmation_mismatch") { post_deletion(confirmation: "DELETE 1 TEAM") }
      expect(json["error"]).to include("Type DELETE 2 TEAMS to confirm.")
      expect_refusal(:unprocessable_entity, "confirmation_mismatch") { post_deletion(confirmation: "") }
    end

    it "is a 422 teams_have_unrefunded_payments with a Payments link per blocked team" do
      payment = paid(first_team)

      reviewed = { first_team.id.to_s => 1, second_team.id.to_s => 0 }

      expect_refusal(:unprocessable_entity, "teams_have_unrefunded_payments") { post_deletion(reviewed: reviewed) }

      expect(json["errors"]["team_ids"].size).to eq(1)
      expect(json["errors"]["team_ids"].first).to include("First Cart", "Refund it on the Payments page first.")
      expect(json["error"]).to eq(json["errors"]["team_ids"].join(" "))
      link = "/staff/payments?race_id=#{race.id}&team_id=#{first_team.id}&status=all"
      expect(json["blocked_teams"]).to eq([{ "id" => first_team.id, "payments_path" => link }])
      expect(CompletedRequirement.exists?(payment.id)).to be(true)
    end

    it "is a 409 selection_changed when a team's payment history is not what the admin reviewed" do
      payment = paid(first_team, refunded_at: Time.current)

      expect_refusal(:conflict, "selection_changed") { post_deletion }

      expect(json["errors"]["team_ids"].size).to eq(1)
      expect(json).not_to have_key("blocked_teams")
      expect(CompletedRequirement.exists?(payment.id)).to be(true)
    end

    it "is a 409 try_again when a lock conflict aborts the delete" do
      FactoryBot.create(:person, team: second_team)
      callback = lambda do |*, payload|
        raise ActiveRecord::Deadlocked, "deadlock detected" if payload[:sql].match?(/DELETE FROM "people"/)
      end

      ActiveSupport::Notifications.subscribed(callback, "sql.active_record") do
        expect_refusal(:conflict, "try_again") { post_deletion }
      end
      expect(json["error"]).to eq("Another change to these teams was being saved at the same moment. Try again.")
    end

    it "deletes a team whose payments were all refunded, with their history" do
      payment = paid(first_team, refunded_at: Time.current)

      expect do
        post_deletion(reviewed: { first_team.id.to_s => 1, second_team.id.to_s => 0 })
      end.to change(Team, :count).by(-2)

      expect(response).to have_http_status(:ok)
      expect(CompletedRequirement.exists?(payment.id)).to be(false)
    end
  end
end
