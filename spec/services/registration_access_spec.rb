# frozen_string_literal: true

require "spec_helper"

RSpec.describe RegistrationAccess do
  let(:zone) { ActiveSupport::TimeZone["America/Chicago"] }
  let(:opens) { zone.local(2027, 1, 1, 9) }
  let(:closes) { zone.local(2027, 2, 1, 23, 59) }
  let(:final_edits) { zone.local(2027, 2, 15, 23, 59) }
  let(:race) do
    FactoryBot.build(:race, registration_open: opens, registration_close: closes, final_edits_close: final_edits,
                            max_teams: 2)
  end
  let(:racer) { FactoryBot.build(:user) }
  let(:operator) { FactoryBot.build(:operator_user) }
  let(:admin) { FactoryBot.build(:admin_user) }
  let(:refunder) { FactoryBot.build(:refunder_user) }

  def access(user = racer) = described_class.new(user: user, race: race)
  def fill_race = race.finalized_teams_count = race.max_teams
  def at(time, &) = Timecop.freeze(time, &)

  describe "a racer without a pass" do
    it "may create a team while open and not full, including at the exact close" do
      at(zone.local(2027, 1, 15)) { expect(access.allowed?(:create_team)).to be(true) }
      at(closes) { expect(access.allowed?(:create_team)).to be(true) }
    end

    it "may not create a team when full or after registration closes" do
      at(zone.local(2027, 1, 15)) do
        fill_race
        expect(access.allowed?(:create_team)).to be(false)
      end
      at(closes + 1.second) { expect(access.allowed?(:create_team)).to be(false) }
    end

    it "may not create a team before registration opens" do
      at(opens - 1.second) { expect(access.allowed?(:create_team)).to be(false) }
    end

    it "may still edit a team and delete one when the race is full, but not after close" do
      at(zone.local(2027, 1, 15)) do
        fill_race
        expect(access.allowed?(:edit_team)).to be(true)
        expect(access.allowed?(:delete_team)).to be(true)
      end
      at(closes + 1.second) do
        expect(access.allowed?(:edit_team)).to be(false)
        expect(access.allowed?(:delete_team)).to be(false)
      end
    end

    it "may edit people while open and in the final-edits window, not after" do
      at(zone.local(2027, 1, 15)) { expect(access.allowed?(:edit_people)).to be(true) }
      at(closes + 1.day) { expect(access.allowed?(:edit_people)).to be(true) }
      at(final_edits) { expect(access.allowed?(:edit_people)).to be(true) }
      at(final_edits + 1.second) { expect(access.allowed?(:edit_people)).to be(false) }
    end

    it "may pay while open and not full" do
      at(zone.local(2027, 1, 15)) { expect(access.allowed?(:pay)).to be(true) }
    end

    it "may not pay when the race is full, even if the team already paid a fee" do
      team = FactoryBot.build(:team, race: race)
      at(zone.local(2027, 1, 15)) do
        fill_race
        expect(described_class.new(user: racer, race: race, team: team).allowed?(:pay)).to be(false)
      end
    end

    it "may not pay after registration closes" do
      at(closes + 1.second) { expect(access.allowed?(:pay)).to be(false) }
    end

    it "is not staff and is never allowed via a pass" do
      expect(access.staff?).to be(false)
      expect(access.via_pass?(:create_team)).to be(false)
    end
  end

  describe "a pass holder" do
    let(:race) do
      FactoryBot.create(:race, registration_open: opens, registration_close: closes, final_edits_close: final_edits,
                               race_datetime: final_edits + 1.week, max_teams: 2)
    end
    let(:holder) { FactoryBot.create(:user) }
    let!(:pass) { FactoryBot.create(:super_bonus_pass, user: holder, race: race, created_at: opens - 1.day) }
    let(:team) { FactoryBot.create(:team, user: holder, race: race) }

    def holder_access(on_team = team) = described_class.new(user: holder, race: race, team: on_team)
    def create_access = described_class.new(user: holder, race: race)
    def pass_actions(subject_access) = %i[edit_team edit_people pay].index_with { |a| subject_access.allowed?(a) }

    it "may create a team and pay through the pass when the race is full" do
      at(zone.local(2027, 1, 15)) do
        fill_race
        expect(create_access.allowed?(:create_team)).to be(true)
        expect(create_access.via_pass?(:create_team)).to be(true)
        expect(holder_access.allowed?(:pay)).to be(true)
        expect(holder_access.via_pass?(:pay)).to be(true)
        # A full race that is still open is editable without a pass.
        expect(pass_actions(holder_access)).to eq(edit_team: true, edit_people: true, pay: true)
        expect(holder_access.via_pass?(:edit_team)).to be(false)
        expect(holder_access.via_pass?(:edit_people)).to be(false)
      end
    end

    it "may create a team, edit it and pay through the pass after registration closes" do
      at(closes + 1.day) do
        expect(create_access.allowed?(:create_team)).to be(true)
        expect(create_access.via_pass?(:create_team)).to be(true)
        expect(pass_actions(holder_access)).to eq(edit_team: true, edit_people: true, pay: true)
        expect(holder_access.via_pass?(:edit_team)).to be(true)
        expect(holder_access.via_pass?(:pay)).to be(true)
        # The final-edits window already lets racers edit people, so the pass is not what opens it.
        expect(holder_access.via_pass?(:edit_people)).to be(false)
        expect(holder_access.to_h).to include(edit_team: true, add_racers: true, set_captain: true, pay: true)
      end
    end

    it "never deletes a team through the pass" do
      at(closes + 1.day) do
        expect(holder_access.allowed?(:delete_team)).to be(false)
        expect(holder_access.via_pass?(:delete_team)).to be(false)
        expect(holder_access.to_h).to include(edit_team: true, delete_team: false)
      end
    end

    it "opens a team only to its owner, never to another viewer" do
      refunder_viewer = FactoryBot.create(:refunder_user)
      other_holder = FactoryBot.create(:user)
      FactoryBot.create(:super_bonus_pass, user: other_holder, race: race)
      at(closes + 1.day) do
        holder_access.reserve_pass!(team)
        [refunder_viewer, other_holder].each do |viewer|
          viewer_access = described_class.new(user: viewer, race: race, team: team)
          expect(viewer_access.via_pass?(:edit_team)).to be(false)
          expect(viewer_access.allowed?(:pay)).to be(false)
        end
      end
    end

    it "does not open another user's unreserved team with the viewer's own pass" do
      other_holder = FactoryBot.create(:user)
      FactoryBot.create(:super_bonus_pass, user: other_holder, race: race)
      at(closes + 1.day) do
        expect(described_class.new(user: other_holder, race: race, team: team).allowed?(:edit_team)).to be(false)
      end
    end

    it "works at exactly final_edits_close and not a second later" do
      team
      at(final_edits) do
        expect(create_access.allowed?(:create_team)).to be(true)
        expect(holder_access.allowed?(:pay)).to be(true)
        expect(holder_access.allowed?(:edit_team)).to be(true)
      end
      at(final_edits + 1.second) do
        expect(create_access.allowed?(:create_team)).to be(false)
        expect(holder_access.allowed?(:pay)).to be(false)
        expect(holder_access.allowed?(:edit_team)).to be(false)
        expect(holder_access.via_pass?(:pay)).to be(false)
      end
    end

    it "does nothing before registration opens, even for a full race" do
      team
      at(opens - 1.second) do
        fill_race
        expect(create_access.allowed?(:create_team)).to be(false)
        expect(holder_access.allowed?(:pay)).to be(false)
        expect(create_access.via_pass?(:create_team)).to be(false)
      end
    end

    it "is not needed while the race is open with places free" do
      at(zone.local(2027, 1, 15)) do
        expect(create_access.allowed?(:create_team)).to be(true)
        expect(holder_access.allowed?(:pay)).to be(true)
        %i[create_team edit_team edit_people pay].each { |a| expect(holder_access.via_pass?(a)).to be(false) }
      end
    end

    it "gives a finalized team nothing more" do
      team.update_column(:finalized, true) # rubocop:disable Rails/SkipsModelValidations -- test setup writes past validations
      at(closes + 1.day) do
        expect(holder_access.allowed?(:edit_team)).to be(false)
        expect(holder_access.allowed?(:pay)).to be(false)
        expect(holder_access.via_pass?(:pay)).to be(false)
        # It can still start another team with the available pass.
        expect(create_access.allowed?(:create_team)).to be(true)
      end
    end

    it "does not work for a revoked or used pass" do
      pass.update_columns(revoked_at: Time.zone.now) # rubocop:disable Rails/SkipsModelValidations -- test setup writes past validations
      at(closes + 1.day) do
        expect(create_access.allowed?(:create_team)).to be(false)
        expect(holder_access.allowed?(:pay)).to be(false)
      end
    end

    it "does not give a racer without a pass anything" do
      at(closes + 1.day) do
        other = FactoryBot.create(:user)
        expect(described_class.new(user: other, race: race).allowed?(:create_team)).to be(false)
      end
    end

    describe "#reserve_pass!" do
      it "reserves the oldest available pass for the team" do
        newer = FactoryBot.create(:super_bonus_pass, user: holder, race: race, created_at: opens)
        at(closes + 1.day) do
          expect(holder_access.reserve_pass!(team)).to eq(pass)
          expect(pass.reload.team).to eq(team)
          expect(pass.reserved_at).to eq(Time.zone.now)
          expect(newer.reload.state).to eq("available")
        end
      end

      it "is a no-op when the team already holds a pass" do
        at(closes + 1.day) do
          first = holder_access.reserve_pass!(team)
          FactoryBot.create(:super_bonus_pass, user: holder, race: race)
          expect(holder_access.reserve_pass!(team)).to eq(first)
          expect(SuperBonusPass.reserved.where(user: holder).count).to eq(1)
        end
      end

      it "returns nil when no pass is available any more" do
        pass.update_columns(revoked_at: Time.zone.now) # rubocop:disable Rails/SkipsModelValidations -- test setup writes past validations
        at(closes + 1.day) { expect(holder_access.reserve_pass!(team)).to be_nil }
      end
    end

    it "lets one pass take one team: the second team's payment is refused" do
      second = FactoryBot.create(:team, user: holder, race: race)
      at(zone.local(2027, 1, 15)) do
        fill_race
        expect(holder_access(team).via_pass?(:pay)).to be(true)
        expect(holder_access(team).reserve_pass!(team)).to eq(pass)
        expect(holder_access(team).allowed?(:pay)).to be(true)
        expect(holder_access(second).allowed?(:pay)).to be(false)
      end
    end

    it "lets two passes take two teams" do
      FactoryBot.create(:super_bonus_pass, user: holder, race: race)
      second = FactoryBot.create(:team, user: holder, race: race)
      at(zone.local(2027, 1, 15)) do
        fill_race
        expect(holder_access(team).reserve_pass!(team)).to be_present
        expect(holder_access(second).allowed?(:pay)).to be(true)
        expect(holder_access(second).reserve_pass!(second)).to be_present
        expect(holder_access(team).allowed?(:pay)).to be(true)
        expect(holder_access(second).allowed?(:pay)).to be(true)
      end
    end
  end

  describe "an admin or operator" do
    it "may create a team and pay when the race is full and closed" do
      at(closes + 1.day) do
        fill_race
        [operator, admin].each do |user|
          expect(access(user).staff?).to be(true)
          expect(access(user).allowed?(:create_team)).to be(true)
          expect(access(user).allowed?(:pay)).to be(true)
          expect(access(user).allowed?(:edit_team)).to be(true)
          expect(access(user).allowed?(:delete_team)).to be(true)
        end
      end
    end

    it "may edit people only until final edits close, like everyone else" do
      at(final_edits + 1.second) { expect(access(operator).allowed?(:edit_people)).to be(false) }
    end
  end

  describe "#to_h in the final-edits window" do
    it "lets a racer edit racers but not add them, and staff add them" do
      at(closes + 1.day) do
        expect(access.to_h).to include(add_racers: false, edit_racers: true, edit_team: false, delete_team: false)
        expect(access(operator).to_h).to include(add_racers: true, edit_racers: true, delete_team: true)
      end
    end
  end

  it "does not treat a refunder as staff" do
    at(closes + 1.day) do
      expect(access(refunder).staff?).to be(false)
      expect(access(refunder).allowed?(:create_team)).to be(false)
    end
  end

  it "raises ArgumentError for an unknown action" do
    expect { access.allowed?(:fly) }.to raise_error(ArgumentError)
  end

  describe "#to_h" do
    it "reports each page permission, and edit_questions also needs a JSONForm" do
      at(zone.local(2027, 1, 15)) do
        expect(access.to_h).to eq(edit_team: true, add_racers: true, edit_racers: true, set_captain: true,
                                  edit_questions: false, pay: true, delete_team: true)
        race.jsonform = "{}"
        expect(access.to_h[:edit_questions]).to be(true)
        fill_race
        expect(access.to_h).to include(edit_team: true, pay: false)
      end
    end
  end
end
