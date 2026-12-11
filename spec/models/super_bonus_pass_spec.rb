# frozen_string_literal: true

require "spec_helper"

describe SuperBonusPass do
  describe "#state" do
    it "names each of the four states" do
      expect(FactoryBot.create(:super_bonus_pass).state).to eq("available")
      expect(FactoryBot.create(:super_bonus_pass, :reserved).state).to eq("reserved")
      expect(FactoryBot.create(:super_bonus_pass, :used).state).to eq("used")
      expect(FactoryBot.create(:super_bonus_pass, :revoked).state).to eq("revoked")
    end
  end

  it "is invalid with a note over 500 characters" do
    pass = FactoryBot.build(:super_bonus_pass, note: "x" * 501)
    expect(pass).not_to be_valid
    expect(pass.errors[:note]).to be_present
  end

  describe "scopes and available_count" do
    it "separates the states and counts one user's available passes for one race" do
      pass = FactoryBot.create(:super_bonus_pass)
      reserved = FactoryBot.create(:super_bonus_pass, :reserved, user: pass.user, race: pass.race)
      used = FactoryBot.create(:super_bonus_pass, :used, user: pass.user, race: pass.race)
      FactoryBot.create(:super_bonus_pass, :revoked, user: pass.user, race: pass.race)
      FactoryBot.create(:super_bonus_pass, race: pass.race)

      expect(described_class.available).to contain_exactly(pass, described_class.last)
      expect(described_class.reserved).to contain_exactly(reserved)
      expect(described_class.used).to contain_exactly(used)
      expect(described_class.live).to contain_exactly(pass, reserved, described_class.last)
      expect(described_class.available_count(user: pass.user, race: pass.race)).to eq(1)
    end
  end

  describe "#revoke!" do
    let(:staff) { FactoryBot.create(:operator_user) }

    it "revokes an available pass and records who" do
      pass = FactoryBot.create(:super_bonus_pass)
      expect(pass.revoke!(by: staff)).to eq(:ok)
      expect(pass.reload.state).to eq("revoked")
      expect(pass.revoked_by).to eq(staff)
      expect(pass.revoked_at).to be_present
    end

    it "revokes a reserved pass whose team has not paid" do
      pass = FactoryBot.create(:super_bonus_pass, :reserved)
      expect(pass.revoke!(by: staff)).to eq(:ok)
    end

    it "refuses a used or revoked pass" do
      expect(FactoryBot.create(:super_bonus_pass, :used).revoke!(by: staff)).to eq(:already_final)
      expect(FactoryBot.create(:super_bonus_pass, :revoked).revoke!(by: staff)).to eq(:already_final)
    end

    it "refuses a stale copy of a pass that was used meanwhile" do
      pass = FactoryBot.create(:super_bonus_pass, :reserved)
      stale = described_class.find(pass.id)
      pass.update_columns(used_at: Time.zone.now) # rubocop:disable Rails/SkipsModelValidations -- test setup writes past validations

      expect(stale.revoke!(by: staff)).to eq(:already_final)
      expect(pass.reload).to have_attributes(revoked_at: nil, revoked_by_id: nil, state: "used")
    end

    it "refuses a reserved pass whose team has an active payment" do
      pass = FactoryBot.create(:super_bonus_pass, :reserved)
      FactoryBot.create(:completed_requirement, team: pass.team, user: pass.user)

      expect(pass.revoke!(by: staff)).to eq(:pass_in_use_by_paid_team)
      expect(pass.reload.state).to eq("reserved")
    end
  end

  it "makes a pass available again when its reserved team is destroyed, leaving other passes alone" do
    pass = FactoryBot.create(:super_bonus_pass, :reserved)
    other = FactoryBot.create(:super_bonus_pass, :reserved)
    used = FactoryBot.create(:super_bonus_pass, :used)

    pass.team.destroy!

    expect(pass.reload).to have_attributes(team_id: nil, reserved_at: nil, state: "available")
    expect(other.reload.state).to eq("reserved")
    expect(other.reserved_at).to be_present
    expect(used.reload.state).to eq("used")
    expect(used.reserved_at).to be_present
  end

  it "is deleted with the holder's account, which it does not block" do
    pass = FactoryBot.create(:super_bonus_pass)
    holder = pass.user

    expect(holder.deletion_blocker(by: FactoryBot.create(:admin_user))).to be_nil
    expect { holder.destroy! }.not_to raise_error
    expect(described_class.exists?(pass.id)).to be(false)
  end

  it "keeps the pass when the staff member who granted or revoked it is deleted" do
    pass = FactoryBot.create(:super_bonus_pass, :revoked)
    pass.granted_by.destroy!
    pass.revoked_by.destroy!

    expect(pass.reload).to have_attributes(granted_by_id: nil, revoked_by_id: nil)
  end

  it "holds at most one live pass per team" do
    pass = FactoryBot.create(:super_bonus_pass, :reserved)
    dup = FactoryBot.build(:super_bonus_pass, user: pass.user, race: pass.race, team: pass.team)

    expect { dup.save!(validate: false) }.to raise_error(ActiveRecord::RecordNotUnique)
  end
  describe "in Team#finalize" do
    let(:zone) { ActiveSupport::TimeZone["America/Chicago"] }
    let(:opens) { zone.local(2027, 1, 1, 9) }
    let(:closes) { zone.local(2027, 2, 1, 23, 59) }
    let(:race) do
      FactoryBot.create(:race, registration_open: opens, registration_close: closes,
                               final_edits_close: closes + 2.weeks, race_datetime: closes + 3.weeks, max_teams: 1)
    end
    let(:holder) { FactoryBot.create(:user) }

    before { allow(Rollbar).to receive(:warning) }

    # A complete team (full roster and captain) holding a reserved pass, built while registration is open.
    def reserved_team
      Timecop.freeze(zone.local(2027, 1, 10)) do
        team = FactoryBot.create(:team, :with_enough_people, user: holder, race: race)
        pass = FactoryBot.create(:super_bonus_pass, user: holder, race: race, team: team, reserved_at: Time.zone.now)
        [team, pass]
      end
    end

    it "uses the pass when the race is full without this team, and sends no over-limit alert" do
      team, pass = reserved_team
      Timecop.freeze(zone.local(2027, 1, 15)) do
        FactoryBot.create(:finalized_team, race: race)
        expect(team.finalize).to be(true)
      end

      expect(pass.reload.state).to eq("used")
      expect(pass.used_at).to be_present
      expect(team.let_in_by_pass?).to be(true)
      expect(race.over_limit_by).to eq(1)
      expect(Rollbar).not_to have_received(:warning)
    end

    it "uses the pass after registration closes" do
      team, pass = reserved_team
      Timecop.freeze(closes + 1.day) { expect(team.finalize).to be(true) }

      expect(pass.reload.state).to eq("used")
    end

    it "gives the pass back when staff opened a place first and registration is still open" do
      team, pass = reserved_team
      Timecop.freeze(zone.local(2027, 1, 15)) do
        FactoryBot.create(:finalized_team, race: race)
        race.update_column(:max_teams, 2) # rubocop:disable Rails/SkipsModelValidations -- test setup writes past validations
        expect(team.finalize).to be(true)
      end

      expect(pass.reload).to have_attributes(state: "available", team_id: nil, reserved_at: nil, used_at: nil)
      expect(team.let_in_by_pass?).to be(false)
    end

    describe "when staff paid for the team" do
      let(:operator) { FactoryBot.create(:operator_user) }

      def paid_fee(team, payer)
        requirement = FactoryBot.create(:payment_requirement_with_tier, race: race)
        FactoryBot.create(:completed_requirement, team: team, requirement: requirement, user: payer)
      end

      it "gives the pass back after close when staff took the fee" do
        team, pass = reserved_team
        Timecop.freeze(closes + 1.day) do
          paid_fee(team, operator)
          team.finalize
        end

        expect(team.reload.finalized).to be(true)
        expect(pass.reload).to have_attributes(state: "available", team_id: nil, reserved_at: nil)
        expect(team.let_in_by_pass?).to be(false)
        expect(Rollbar).not_to have_received(:warning)
      end

      it "gives the pass back in a full race even when the holder paid another fee through it" do
        team, pass = reserved_team
        Timecop.freeze(zone.local(2027, 1, 15)) do
          FactoryBot.create(:finalized_team, race: race)
          paid_fee(team, holder)
          paid_fee(team, operator)
          team.finalize
        end

        expect(team.reload.finalized).to be(true)
        expect(pass.reload.state).to eq("available")
        expect(Rollbar).not_to have_received(:warning)
      end
    end

    it "leaves another team's pass alone" do
      team, = reserved_team
      other = FactoryBot.create(:super_bonus_pass, :reserved, race: race)
      Timecop.freeze(closes + 1.day) { team.finalize }

      expect(other.reload.state).to eq("reserved")
    end
  end
end
