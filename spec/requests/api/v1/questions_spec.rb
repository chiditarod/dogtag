require "spec_helper"

describe "API v1 questions", type: :request do
  let!(:user) { FactoryBot.create(:user) }
  let!(:race) { FactoryBot.create(:race_with_jsonform) }
  let!(:team) { FactoryBot.create(:team, user: user, race: race) }
  let(:valid_answers) { JSON.parse(File.read(Rails.root.join("spec/fixtures/files/valid_team_jsonform.json"))) }
  let(:path) { "/api/v1/teams/#{team.id}/questions" }

  let(:login_user) { user }

  before { api_login(login_user) if login_user }

  describe "GET /api/v1/teams/:team_id/questions" do
    it "returns the parsed race jsonform and the saved answers" do
      team.update_column(:jsonform, valid_answers.to_json)
      get path
      expect(response).to have_http_status(:ok)
      expect(json["jsonform"].keys).to match_array(%w[schema form])
      expect(json["answers"]).to eq(valid_answers)
    end

    it "returns empty answers when none are saved" do
      get path
      expect(json["answers"]).to eq({})
    end

    it "returns a null jsonform for a race without questions" do
      plain = FactoryBot.create(:team, user: user, race: FactoryBot.create(:race))
      get "/api/v1/teams/#{plain.id}/questions"
      expect(response).to have_http_status(:ok)
      expect(json).to eq("jsonform" => nil, "answers" => {}, "collaborating" => nil, "buddy_team_ids" => [], "other_buddies" => nil)
    end

    it "returns picked team ids and other_buddies" do
      b = FactoryBot.create(:team, race: race)
      a = FactoryBot.create(:team, race: race)
      FactoryBot.create(:team_buddy, team: team, buddy_team: b)
      FactoryBot.create(:team_buddy, team: team, buddy_team: a)
      team.update_column(:other_buddies, "The Rolling Pins")
      get path
      expect(response).to have_http_status(:ok)
      expect(json["buddy_team_ids"]).to eq([a.id, b.id].sort)
      expect(json["other_buddies"]).to eq("The Rolling Pins")
    end

    it "returns no picks, a null other_buddies and an unanswered collaborating by default" do
      get path
      expect(json["buddy_team_ids"]).to eq([])
      expect(json["other_buddies"]).to be_nil
      expect(json).to include("collaborating" => nil)
    end

    it "returns the saved collaborating answer" do
      team.update_column(:collaborating, false)
      get path
      expect(json["collaborating"]).to be(false)
    end

    it "omits a picked team after it is deleted and still returns 200" do
      gone = FactoryBot.create(:team, race: race)
      kept = FactoryBot.create(:team, race: race)
      FactoryBot.create(:team_buddy, team: team, buddy_team: gone)
      FactoryBot.create(:team_buddy, team: team, buddy_team: kept)
      gone.destroy
      get path
      expect(response).to have_http_status(:ok)
      expect(json["buddy_team_ids"]).to eq([kept.id])
    end

    it "returns 403 on another user's team" do
      other = FactoryBot.create(:team, race: race)
      get "/api/v1/teams/#{other.id}/questions"
      expect(response).to have_http_status(:forbidden)
    end

    context "when logged out" do
      let(:login_user) { nil }

      it "returns 401" do
        get path
        expect(response).to have_http_status(:unauthorized)
      end
    end
  end

  describe "PUT /api/v1/teams/:team_id/questions" do
    it "saves valid answers and returns the checklist" do
      put path, params: { answers: valid_answers }, as: :json
      expect(response).to have_http_status(:ok)
      expect(JSON.parse(team.reload.jsonform)).to eq(valid_answers)
      expect(json["answers"]).to eq(valid_answers)
      expect(json["checklist"]).to be_a(Hash)
    end

    it "keeps the answers and buddy text out of the log" do
      log = capture_log do
        put path, params: { answers: valid_answers, collaborating: true, other_buddies: "Zed and the Zebras" }, as: :json
      end

      expect(response).to have_http_status(:ok)

      expect(log).to include("Parameters:")
      expect(log).not_to include("Zed and the Zebras")
      valid_answers.values.grep(String).reject { |v| v.length < 6 }.each do |answer|
        expect(log).not_to include(answer)
      end
    end

    describe "without an answers key" do
      it "leaves saved answers unchanged" do
        team.update_column(:jsonform, valid_answers.to_json)
        put path, params: { collaborating: false }, as: :json
        expect(response).to have_http_status(:ok)
        expect(JSON.parse(team.reload.jsonform)).to eq(valid_answers)
        expect(team.collaborating).to be(false)
        expect(json["answers"]).to eq(valid_answers)
      end

      it "leaves a team with no answers unanswered, so the questions are not done" do
        put path, params: { collaborating: true, buddy_team_ids: [], other_buddies: "" }, as: :json
        expect(response).to have_http_status(:ok)
        expect(team.reload.jsonform).to be_nil
        expect(team.collaborating).to be(true)
        expect(json["answers"]).to eq({})
        expect(json["checklist"]["questions"]).to include("done" => false)
      end

      it "does not finalize a team that is complete apart from its answers" do
        captain = FactoryBot.create(:person, team: team)
        FactoryBot.create(:person, team: team)
        team.update_column(:captain_id, captain.id)
        expect(team.reload.meets_finalization_requirements?).to be(false)

        put path, params: { collaborating: false }, as: :json
        expect(response).to have_http_status(:ok)
        expect(team.reload.finalized).to be_nil
        expect(team.jsonform).to be_nil
      end

      it "finalizes once the answers are saved" do
        captain = FactoryBot.create(:person, team: team)
        FactoryBot.create(:person, team: team)
        team.update_column(:captain_id, captain.id)

        put path, params: { answers: valid_answers, collaborating: false }, as: :json
        expect(response).to have_http_status(:ok)
        expect(team.reload.finalized).to be(true)
      end
    end

    it "returns 400 for a null answers key without saving" do
      team.update_column(:jsonform, valid_answers.to_json)
      put path, params: { answers: nil, collaborating: false }, as: :json
      expect(response).to have_http_status(:bad_request)
      expect(JSON.parse(team.reload.jsonform)).to eq(valid_answers)
      expect(team.collaborating).to be_nil
    end

    it "drops unknown keys" do
      put path, params: { answers: valid_answers.merge("hacker" => "yes") }, as: :json
      expect(response).to have_http_status(:ok)
      expect(json["answers"]).not_to have_key("hacker")
      expect(JSON.parse(team.reload.jsonform)).not_to have_key("hacker")
    end

    it "returns 422 for an invalid enum value without saving" do
      put path, params: { answers: valid_answers.merge("racer-type" => "Spaceship") }, as: :json
      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["error"]).to eq("invalid_answers")
      expect(json["errors"]["questions"]).to be_present
      expect(team.reload.jsonform).to be_nil
    end

    it "returns 403 on another user's team" do
      other = FactoryBot.create(:team, race: race)
      put "/api/v1/teams/#{other.id}/questions", params: { answers: valid_answers }, as: :json
      expect(response).to have_http_status(:forbidden)
      expect(other.reload.jsonform).to be_nil
    end

    it "saves answers on an unfinished team in a full race that is still open" do
      race.update_column(:max_teams, 0)
      expect(race.reload).to be_full

      put path, params: { answers: valid_answers }, as: :json

      expect(response).to have_http_status(:ok)
      expect(JSON.parse(team.reload.jsonform)).to eq(valid_answers)
    end

    it "returns 403 with a readable error once registration has closed" do
      closed_race = FactoryBot.create(:race_with_jsonform, :registration_closed)
      closed_team = FactoryBot.create(:team, user: user, race: closed_race)
      put "/api/v1/teams/#{closed_team.id}/questions", params: { answers: valid_answers }, as: :json
      expect(response).to have_http_status(:forbidden)
      expect(json["error"]).to eq(I18n.t("api.errors.registration_closed"))
      expect(closed_team.reload.jsonform).to be_nil
    end

    context "after registration has closed" do
      let!(:closed_race) { FactoryBot.create(:race_with_jsonform, :registration_closed) }
      let!(:closed_team) { FactoryBot.create(:team, user: user, race: closed_race) }
      let(:closed_path) { "/api/v1/teams/#{closed_team.id}/questions" }

      %i[operator_user admin_user].each do |factory|
        context "as an #{factory.to_s.delete_suffix('_user')}" do
          let(:login_user) { FactoryBot.create(factory) }

          it "saves the answers" do
            put closed_path, params: { answers: valid_answers }, as: :json

            expect(response).to have_http_status(:ok)
            expect(JSON.parse(closed_team.reload.jsonform)).to eq(valid_answers)
            expect(json["checklist"]["questions"]["done"]).to be(true)
          end
        end
      end

      context "as a refunder" do
        let(:login_user) { FactoryBot.create(:refunder_user) }

        it "returns 403 and saves nothing" do
          put closed_path, params: { answers: valid_answers }, as: :json

          expect(response).to have_http_status(:forbidden)
          expect(closed_team.reload.jsonform).to be_nil
        end
      end
    end

    context "as a refunder" do
      let(:login_user) { FactoryBot.create(:refunder_user) }

      it "returns 403" do
        put path, params: { answers: valid_answers }, as: :json
        expect(response).to have_http_status(:forbidden)
      end
    end

    context "when logged out" do
      let(:login_user) { nil }

      it "returns 401" do
        put path, params: { answers: valid_answers }, as: :json
        expect(response).to have_http_status(:unauthorized)
      end
    end

    describe "team picks" do
      let!(:friend) { FactoryBot.create(:team, race: race) }
      let!(:rival) { FactoryBot.create(:team, race: race) }

      before { team.update_column(:collaborating, true) }

      def put_picks(body)
        put path, params: body, as: :json
      end

      it "saves picks and other_buddies with the answers" do
        put_picks(answers: valid_answers, buddy_team_ids: [friend.id, rival.id], other_buddies: "  The Rolling Pins ")
        expect(response).to have_http_status(:ok)
        expect(team.team_buddies.pluck(:buddy_team_id)).to match_array([friend.id, rival.id])
        expect(team.reload.other_buddies).to eq("The Rolling Pins")
        expect(JSON.parse(team.jsonform)).to eq(valid_answers)
        expect(json["buddy_team_ids"]).to eq([friend.id, rival.id].sort)
        expect(json["other_buddies"]).to eq("The Rolling Pins")
        expect(json["answers"]).to eq(valid_answers)
        expect(json["checklist"]).to be_a(Hash)
      end

      it "replaces the previous picks" do
        FactoryBot.create(:team_buddy, team: team, buddy_team: friend)
        put_picks(buddy_team_ids: [rival.id])
        expect(response).to have_http_status(:ok)
        expect(team.team_buddies.pluck(:buddy_team_id)).to eq([rival.id])
        expect(json["buddy_team_ids"]).to eq([rival.id])
      end

      it "clears the picks with an empty buddy_team_ids" do
        FactoryBot.create(:team_buddy, team: team, buddy_team: friend)
        put_picks(buddy_team_ids: [])
        expect(response).to have_http_status(:ok)
        expect(team.team_buddies.count).to eq(0)
        expect(json["buddy_team_ids"]).to eq([])
      end

      it "leaves picks and other_buddies unchanged without buddy keys" do
        FactoryBot.create(:team_buddy, team: team, buddy_team: friend)
        team.update_column(:other_buddies, "Kept")
        put_picks(answers: valid_answers)
        expect(response).to have_http_status(:ok)
        expect(team.team_buddies.pluck(:buddy_team_id)).to eq([friend.id])
        expect(team.reload.other_buddies).to eq("Kept")
        expect(json["buddy_team_ids"]).to eq([friend.id])
        expect(json["other_buddies"]).to eq("Kept")
      end

      it "dedupes repeated ids" do
        put_picks(buddy_team_ids: [friend.id, friend.id])
        expect(response).to have_http_status(:ok)
        expect(team.team_buddies.count).to eq(1)
        expect(json["buddy_team_ids"]).to eq([friend.id])
      end

      it "stores blank other_buddies as nil" do
        team.update_column(:other_buddies, "Old")
        put_picks(other_buddies: "   ")
        expect(response).to have_http_status(:ok)
        expect(team.reload.other_buddies).to be_nil
        expect(json["other_buddies"]).to be_nil
      end

      shared_examples "an invalid pick" do
        it "returns 422 invalid_buddies and saves nothing" do
          FactoryBot.create(:team_buddy, team: team, buddy_team: friend)
          expect {
            put_picks(answers: valid_answers, buddy_team_ids: [bad_id.call, rival.id], other_buddies: "New")
          }.not_to change(TeamBuddy, :count)
          expect(response).to have_http_status(:unprocessable_entity)
          expect(json["error"]).to eq("invalid_buddies")
          expect(json["errors"]["buddy_team_ids"]).to be_present
          expect(team.reload.jsonform).to be_nil
          expect(team.other_buddies).to be_nil
          expect(team.team_buddies.pluck(:buddy_team_id)).to eq([friend.id])
        end
      end

      context "with a team from another race" do
        let(:bad_id) { -> { FactoryBot.create(:team, race: FactoryBot.create(:race)).id } }
        it_behaves_like "an invalid pick"
      end

      context "with the team's own id" do
        let(:bad_id) { -> { team.id } }
        it_behaves_like "an invalid pick"
      end

      context "with an unknown id" do
        let(:bad_id) { -> { Team.maximum(:id) + 1000 } }
        it_behaves_like "an invalid pick"
      end

      %w[0x1A 1_0 0b1 1.5].each do |malformed|
        it "returns 422 invalid_buddies for the non-decimal id #{malformed.inspect} and saves nothing" do
          FactoryBot.create(:team_buddy, team: team, buddy_team: friend)
          expect {
            put_picks(answers: valid_answers, buddy_team_ids: [malformed])
          }.not_to change(TeamBuddy, :count)
          expect(response).to have_http_status(:unprocessable_entity)
          expect(json["error"]).to eq("invalid_buddies")
          expect(team.reload.jsonform).to be_nil
          expect(team.team_buddies.pluck(:buddy_team_id)).to eq([friend.id])
        end
      end

      it "returns 400 when buddy_team_ids is not an array" do
        expect { put_picks(buddy_team_ids: friend.id.to_s) }.not_to change(TeamBuddy, :count)
        expect(response).to have_http_status(:bad_request)
      end

      it "rejects other_buddies over 1000 characters without saving anything" do
        FactoryBot.create(:team_buddy, team: team, buddy_team: friend)
        put_picks(answers: valid_answers, buddy_team_ids: [rival.id], other_buddies: "a" * 1001)
        expect(response).to have_http_status(:unprocessable_entity)
        expect(json["error"]).to eq("invalid_buddies")
        expect(json["errors"]["other_buddies"]).to be_present
        expect(team.reload.jsonform).to be_nil
        expect(team.other_buddies).to be_nil
        expect(team.team_buddies.pluck(:buddy_team_id)).to eq([friend.id])
      end
    end

    describe "collaborating" do
      let!(:friend) { FactoryBot.create(:team, race: race) }

      def put_body(body)
        put path, params: { answers: valid_answers }.merge(body), as: :json
      end

      def with_picks
        team.update_columns(collaborating: true, other_buddies: "Outsiders")
        FactoryBot.create(:team_buddy, team: team, buddy_team: friend)
      end

      it "leaves the answer and the picks unchanged when the key is absent" do
        with_picks
        put_body({})
        expect(response).to have_http_status(:ok)
        expect(team.reload.collaborating).to be(true)
        expect(team.other_buddies).to eq("Outsiders")
        expect(team.team_buddies.pluck(:buddy_team_id)).to eq([friend.id])
        expect(json["collaborating"]).to be(true)
      end

      it "saves true together with picks" do
        put_body(collaborating: true, buddy_team_ids: [friend.id], other_buddies: "Outsiders")
        expect(response).to have_http_status(:ok)
        expect(team.reload.collaborating).to be(true)
        expect(team.team_buddies.pluck(:buddy_team_id)).to eq([friend.id])
        expect(json).to include("collaborating" => true, "buddy_team_ids" => [friend.id], "other_buddies" => "Outsiders")
      end

      it "saves false and clears the picks and other_buddies" do
        with_picks
        put_body(collaborating: false)
        expect(response).to have_http_status(:ok)
        expect(team.reload.collaborating).to be(false)
        expect(team.other_buddies).to be_nil
        expect(team.team_buddies.count).to eq(0)
        expect(json).to include("collaborating" => false, "buddy_team_ids" => [], "other_buddies" => nil)
        racing_with = Team.export(race.id).then { |header, *rows| rows.map { |r| r[header.index("racing_with")] } }
        expect(racing_with).to all(eq(""))
      end

      it "saves false with empty picks" do
        with_picks
        put_body(collaborating: false, buddy_team_ids: [], other_buddies: " ")
        expect(response).to have_http_status(:ok)
        expect(team.reload.collaborating).to be(false)
        expect(team.team_buddies.count).to eq(0)
      end

      it "keeps the picks when a failed save rolls back a No" do
        with_picks
        put_body(collaborating: false, answers: valid_answers.merge("racer-type" => "Spaceship"))
        expect(response).to have_http_status(:unprocessable_entity)
        expect(team.reload.collaborating).to be(true)
        expect(team.other_buddies).to eq("Outsiders")
        expect(team.team_buddies.pluck(:buddy_team_id)).to eq([friend.id])
      end

      it "saves null back to unanswered" do
        team.update_column(:collaborating, false)
        put_body(collaborating: nil)
        expect(response).to have_http_status(:ok)
        expect(team.reload.collaborating).to be_nil
        expect(json).to include("collaborating" => nil)
      end

      [
        [{ collaborating: false, buddy_team_ids: [:friend] }, "false with picked teams"],
        [{ collaborating: false, other_buddies: "Outsiders" }, "false with other_buddies"],
        [{ collaborating: nil, buddy_team_ids: [:friend] }, "null with picked teams"],
        [{ buddy_team_ids: [:friend] }, "picked teams while still unanswered"],
        [{ other_buddies: "Outsiders" }, "other_buddies while still unanswered"]
      ].each do |body, label|
        it "returns 422 invalid_buddies for #{label} and saves nothing" do
          ids = body[:buddy_team_ids]&.map { friend.id }
          expect { put_body(body.merge(ids ? { buddy_team_ids: ids } : {})) }.not_to change(TeamBuddy, :count)
          expect(response).to have_http_status(:unprocessable_entity)
          expect(json["error"]).to eq("invalid_buddies")
          expect(json["errors"]["collaborating"]).to be_present
          expect(team.reload.jsonform).to be_nil
          expect(team.collaborating).to be_nil
          expect(team.other_buddies).to be_nil
        end
      end

      it "returns 422 invalid_buddies for picks sent while the saved answer is No" do
        team.update_column(:collaborating, false)
        put_body(buddy_team_ids: [friend.id])
        expect(response).to have_http_status(:unprocessable_entity)
        expect(json["error"]).to eq("invalid_buddies")
        expect(team.reload.team_buddies.count).to eq(0)
      end

      ["yes", "true", 1, 0, [], {}].each do |bad|
        it "returns 400 bad_request for collaborating #{bad.inspect} and saves nothing" do
          put_body(collaborating: bad)
          expect(response).to have_http_status(:bad_request)
          expect(json["error"]).to eq("bad_request")
          expect(team.reload.jsonform).to be_nil
          expect(team.collaborating).to be_nil
        end
      end

      it "still answers no_questions first for a race without a jsonform" do
        plain = FactoryBot.create(:team, user: user, race: FactoryBot.create(:race))
        put "/api/v1/teams/#{plain.id}/questions", params: { collaborating: "maybe" }, as: :json
        expect(response).to have_http_status(:unprocessable_entity)
        expect(json["error"]).to eq("no_questions")
        expect(plain.reload.collaborating).to be_nil
      end
    end

    it "returns 422 no_questions for a race without a jsonform" do
      plain = FactoryBot.create(:team, user: user, race: FactoryBot.create(:race))
      put "/api/v1/teams/#{plain.id}/questions", params: { answers: { "a" => "b" } }, as: :json
      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["error"]).to eq("no_questions")
    end
  end
end
