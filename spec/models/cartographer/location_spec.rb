# frozen_string_literal: true

require "spec_helper"

describe Cartographer::Location, type: :model do
  describe "validations" do
    it "rejects missing name, duplicate name, negative capacities, and out-of-range coordinates" do
      existing = FactoryBot.create(:cartographer_location, name: "Cobra Lounge")

      blank_name = FactoryBot.build(:cartographer_location, name: "")
      expect(blank_name).not_to be_valid
      expect(blank_name.errors[:name]).to be_present

      dup = FactoryBot.build(:cartographer_location, name: existing.name)
      expect(dup).not_to be_valid
      expect(dup.errors[:name]).to be_present

      neg_cap = FactoryBot.build(:cartographer_location, max_capacity: -1, ideal_capacity: -2)
      expect(neg_cap).not_to be_valid
      expect(neg_cap.errors[:max_capacity]).to be_present
      expect(neg_cap.errors[:ideal_capacity]).to be_present

      bad_coords = FactoryBot.build(:cartographer_location, lat: 95, lng: -181)
      expect(bad_coords).not_to be_valid
      expect(bad_coords.errors[:lat]).to be_present
      expect(bad_coords.errors[:lng]).to be_present
    end

    it "requires either a full street address or both lat and lng" do
      missing_both = FactoryBot.build(:cartographer_location,
                                      street_address: nil, city: nil, state: nil, zip: nil,
                                      lat: nil, lng: nil)
      expect(missing_both).not_to be_valid
      expect(missing_both.errors[:base]).to be_present

      coords_only = FactoryBot.build(:cartographer_location,
                                     street_address: nil, city: nil, state: nil, zip: nil,
                                     lat: 41.88, lng: -87.63)
      expect(coords_only).to be_valid

      address_only = FactoryBot.build(:cartographer_location, lat: nil, lng: nil)
      expect(address_only).to be_valid
    end

    it "allows two locations to share the same lat and lng" do
      FactoryBot.create(:cartographer_location, name: "Main Hall", lat: 41.885, lng: -87.665)
      neighbor = FactoryBot.build(:cartographer_location, name: "Patio Annex", lat: 41.885, lng: -87.665)

      expect(neighbor).to be_valid
      expect { neighbor.save! }.not_to raise_error
    end
  end

  describe "deletion restrictions" do
    it "refuses deleting a location referenced by a leg" do
      leg = FactoryBot.create(:cartographer_leg)
      start_loc = leg.start

      expect(start_loc.destroy).to be(false)
      expect(start_loc.errors[:base]).to be_present
      expect do
        ActiveRecord::Base.transaction(requires_new: true) do
          described_class.where(id: start_loc.id).delete_all
        end
      end.to raise_error(ActiveRecord::InvalidForeignKey)
    end

    it "refuses deleting a location used as a route plan start/finish or pool member" do
      plan = FactoryBot.create(:cartographer_route_plan, :with_endpoints_in_pool)
      pool_only = FactoryBot.create(:cartographer_location)
      plan.locations << pool_only

      expect(plan.start.destroy).to be(false)
      expect(pool_only.destroy).to be(false)
      expect do
        ActiveRecord::Base.transaction(requires_new: true) do
          described_class.where(id: plan.start_id).delete_all
        end
      end.to raise_error(ActiveRecord::InvalidForeignKey)
      expect do
        ActiveRecord::Base.transaction(requires_new: true) do
          described_class.where(id: pool_only.id).delete_all
        end
      end.to raise_error(ActiveRecord::InvalidForeignKey)
    end
  end

  describe "helpers" do
    it "formats full_address, to_s, geocoded?, and lat_lng" do
      loc = FactoryBot.build(:cartographer_location, name: "Roots", street_address: "1924 W Chicago Ave",
                                                     city: "Chicago", state: "IL", zip: "60622",
                                                     lat: 41.896, lng: -87.6775)
      expect(loc.full_address).to eq("1924 W Chicago Ave Chicago IL 60622")
      expect(loc.to_s).to eq("Roots")
      expect(loc).to be_geocoded
      expect(loc.lat_lng).to eq("41.896,-87.6775")

      loc.lng = nil
      expect(loc).not_to be_geocoded
      expect(loc.lat_lng).to be_nil
    end
  end

  describe "#compute_image_digest" do
    it "is nil when the location is not geocoded" do
      loc = FactoryBot.build(:cartographer_location, lat: nil, lng: nil)

      expect(loc.compute_image_digest(kind: "map")).to be_nil
    end

    it "is a deterministic SHA-256 of the kind and coordinates at six decimals, distinct per kind" do
      loc = FactoryBot.build(:cartographer_location, lat: 41.896, lng: -87.6775)
      same_rounded = FactoryBot.build(:cartographer_location, lat: 41.8960000001, lng: -87.6775)

      expect(loc.compute_image_digest(kind: "map"))
        .to eq(Digest::SHA256.hexdigest("map:v1:41.896000:-87.677500"))
      expect(loc.compute_image_digest(kind: "street_view"))
        .to eq(Digest::SHA256.hexdigest("street_view:v1:41.896000:-87.677500"))
      expect(loc.compute_image_digest(kind: "map")).not_to eq(loc.compute_image_digest(kind: "street_view"))
      expect(same_rounded.compute_image_digest(kind: "map")).to eq(loc.compute_image_digest(kind: "map"))
    end

    it "changes when the coordinates change" do
      loc = FactoryBot.build(:cartographer_location, lat: 41.896, lng: -87.6775)
      before = loc.compute_image_digest(kind: "map")

      loc.lat = 41.897

      expect(loc.compute_image_digest(kind: "map")).not_to eq(before)
    end
  end
end
