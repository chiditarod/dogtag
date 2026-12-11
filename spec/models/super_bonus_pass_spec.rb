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

  describe "scopes and available_count" do
    it "separates the states and counts one user's available passes for one race" do
      pass = FactoryBot.create(:super_bonus_pass)
      reserved = FactoryBot.create(:super_bonus_pass, :reserved, user: pass.user, race: pass.race)
      used = FactoryBot.create(:super_bonus_pass, :used, user: pass.user, race: pass.race)
      revoked = FactoryBot.create(:super_bonus_pass, :revoked, user: pass.user, race: pass.race)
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
      pass.update_columns(used_at: Time.zone.now)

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
end
