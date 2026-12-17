require "spec_helper"

describe Ability do
  describe "refunding charges" do
    %i[refunder_user operator_user admin_user].each do |factory|
      it "lets a #{factory.to_s.delete_suffix("_user")} refund" do
        expect(Ability.new(FactoryBot.create(factory)).can?(:refund, :charges)).to be(true)
      end
    end

    it "does not let a racer refund" do
      expect(Ability.new(FactoryBot.create(:user)).can?(:refund, :charges)).to be(false)
    end
  end

  describe "an operator" do
    let(:race) { FactoryBot.create :race }
    let(:ability) { Ability.new(FactoryBot.create(:operator_user)) }

    it "can open the new-requirement form but only create payment requirements" do
      expect(ability.can?(:new, Requirement.new(race: race))).to be(true)
      expect(ability.can?(:create, PaymentRequirement.new(race: race))).to be(true)
      expect(ability.can?(:create, Requirement.new(race: race))).to be(false)
      expect(ability.can?(:destroy, PaymentRequirement)).to be(false)
    end
  end

  describe "reopening a refunded payment" do
    it "is allowed for operators and admins, not for refunders or racers" do
      expect(Ability.new(FactoryBot.create(:operator_user)).can?(:reopen, :charges)).to be(true)
      expect(Ability.new(FactoryBot.create(:admin_user)).can?(:reopen, :charges)).to be(true)
      expect(Ability.new(FactoryBot.create(:refunder_user)).can?(:reopen, :charges)).to be(false)
      expect(Ability.new(FactoryBot.create(:user)).can?(:reopen, :charges)).to be(false)
    end
  end

  describe "force-deleting teams" do
    it "is allowed for admins only" do
      expect(Ability.new(FactoryBot.create(:admin_user)).can?(:force_destroy, Team)).to be(true)
      expect(Ability.new(FactoryBot.create(:operator_user)).can?(:force_destroy, Team)).to be(false)
      expect(Ability.new(FactoryBot.create(:refunder_user)).can?(:force_destroy, Team)).to be(false)
      expect(Ability.new(FactoryBot.create(:cartographer_user)).can?(:force_destroy, Team)).to be(false)
      expect(Ability.new(FactoryBot.create(:user)).can?(:force_destroy, Team)).to be(false)
    end
  end

  describe "cartographer access" do
    let(:cartographer) { FactoryBot.create(:cartographer_user) }
    let(:ability) { Ability.new(cartographer) }
    let(:own_team) { FactoryBot.create(:team, user: cartographer) }
    let(:other_team) { FactoryBot.create(:team) }

    it "is granted explicitly to :cartographer and inherited by :admin, not :operator or :refunder" do
      expect(ability.can?(:manage, :cartographer)).to be(true)
      expect(Ability.new(FactoryBot.create(:admin_user)).can?(:manage, :cartographer)).to be(true)
      expect(Ability.new(FactoryBot.create(:operator_user)).can?(:manage, :cartographer)).to be(false)
      expect(Ability.new(FactoryBot.create(:refunder_user)).can?(:manage, :cartographer)).to be(false)
      expect(Ability.new(FactoryBot.create(:user)).can?(:manage, :cartographer)).to be(false)
    end

    it "does not grant :cartographer access to staff PII, payments, emails, races or other teams" do
      expect(ability.can?(:refund, :charges)).to be(false)
      expect(ability.can?(:reopen, :charges)).to be(false)
      expect(ability.can?(:export, Race)).to be(false)
      expect(ability.can?(:index, User)).to be(false)
      expect(ability.can?(:index, SentEmail)).to be(false)
      expect(ability.can?(:show, other_team)).to be(false)
      expect(ability.can?(:manage, SuperBonusPass)).to be(false)
      expect(ability.can?(:force_destroy, Team)).to be(false)
    end

    it "still lets a :cartographer user manage their own team like any racer" do
      expect(ability.can?(:show, own_team)).to be(true)
      expect(ability.can?(:update, own_team)).to be(true)
      expect(ability.can?(:destroy, own_team)).to be(true)
    end
  end
end
