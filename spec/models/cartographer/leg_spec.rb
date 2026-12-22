# frozen_string_literal: true

require "spec_helper"

describe Cartographer::Leg, type: :model do
  describe "validations and DB constraints" do
    it "rejects missing/negative distance, duplicate pair, and same start/finish" do
      start_loc = FactoryBot.create(:cartographer_location)
      finish_loc = FactoryBot.create(:cartographer_location)

      neg = FactoryBot.build(:cartographer_leg, start: start_loc, finish: finish_loc, distance: -1)
      expect(neg).not_to be_valid
      expect(neg.errors[:distance]).to be_present

      same = FactoryBot.build(:cartographer_leg, start: start_loc, finish: start_loc)
      expect(same).not_to be_valid
      expect(same.errors[:finish_id]).to be_present

      described_class.create!(start: start_loc, finish: finish_loc, distance: 1000)
      dup = FactoryBot.build(:cartographer_leg, start: start_loc, finish: finish_loc, distance: 2000)
      expect(dup).not_to be_valid
      expect(dup.errors[:finish_id]).to be_present

      expect do
        ActiveRecord::Base.connection.execute(
          "INSERT INTO cartographer_legs (distance, start_id, finish_id, created_at, updated_at) " \
          "VALUES (100, #{start_loc.id}, #{start_loc.id}, NOW(), NOW())"
        )
      end.to raise_error(ActiveRecord::StatementInvalid, /check_cartographer_legs_distinct_endpoints/)
    end

    it "does not call Google API on validation or create when distance is absent" do
      expect(Cartographer::GoogleApiClient).not_to receive(:client)

      leg = FactoryBot.build(:cartographer_leg, distance: nil)
      expect(leg).not_to be_valid
      expect(leg.errors[:distance]).to be_present
    end
  end

  describe "mirror leg creation" do
    it "creates a single reverse leg after create without aborting an enclosing transaction if it exists" do
      start_loc = FactoryBot.create(:cartographer_location)
      finish_loc = FactoryBot.create(:cartographer_location)

      expect { described_class.create!(start: start_loc, finish: finish_loc, distance: 1234.5) }
        .to change(described_class, :count).by(2)

      mirror = described_class.find_by!(start: finish_loc, finish: start_loc)
      expect(mirror.distance).to eq(1234.5)

      third = FactoryBot.create(:cartographer_location)
      ActiveRecord::Base.transaction(requires_new: true) do
        leg = described_class.create!(start: start_loc, finish: third, distance: 999)
        expect(leg.send(:create_mirror_leg)).to be_a(ActiveRecord::Result)
        expect(described_class.exists?(start: third, finish: start_loc)).to be(true)
      end
    end
  end

  describe ".valid_for_route_plan" do
    it "returns only legs whose both endpoints are in the route plan location pool" do
      a = FactoryBot.create(:cartographer_location)
      b = FactoryBot.create(:cartographer_location)
      c = FactoryBot.create(:cartographer_location)
      plan = FactoryBot.create(:cartographer_route_plan, start: a, finish: b)
      plan.locations << [a, b]

      in_plan = described_class.create!(start: a, finish: b, distance: 1000)
      outside = described_class.create!(start: a, finish: c, distance: 1000)

      results = described_class.valid_for_route_plan(plan)
      expect(results.map(&:id)).to include(in_plan.id)
      expect(results.map(&:id)).not_to include(outside.id)
    end
  end

  describe "ON DELETE RESTRICT protection for legs referenced by routes" do
    it "blocks deletion via both model destroy and raw SQL delete_all" do
      start_loc = FactoryBot.create(:cartographer_location)
      finish_loc = FactoryBot.create(:cartographer_location)
      plan = FactoryBot.create(:cartographer_route_plan, start: start_loc, finish: finish_loc)
      plan.locations << [start_loc, finish_loc]
      leg = described_class.create!(start: start_loc, finish: finish_loc, distance: 1609.34)
      route = FactoryBot.create(:cartographer_route, route_plan: plan, custom: true)
      Cartographer::LegsRoute.create!(route: route, leg: leg, position: 1)

      expect(leg.destroy).to be(false)
      expect(leg.errors[:base]).to be_present
      expect do
        ActiveRecord::Base.transaction(requires_new: true) do
          described_class.where(id: leg.id).delete_all
        end
      end.to raise_error(ActiveRecord::InvalidForeignKey)
      expect(route.reload.legs.map(&:id)).to eq([leg.id])
    end
  end
end
