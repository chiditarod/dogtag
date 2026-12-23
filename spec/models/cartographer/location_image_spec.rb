# frozen_string_literal: true

require "spec_helper"

describe Cartographer::LocationImage, type: :model do
  after { Timecop.return }

  let(:location) { FactoryBot.create(:cartographer_location) }

  describe "validations" do
    it "rejects an unknown kind and status" do
      image = FactoryBot.build(:cartographer_location_image, location: location, kind: "satellite", status: "stale")

      expect(image).not_to be_valid
      expect(image.errors[:kind]).to be_present
      expect(image.errors[:status]).to be_present
    end

    it "rejects a second image of the same kind for a location" do
      FactoryBot.create(:cartographer_location_image, location: location, kind: "map")
      dup = FactoryBot.build(:cartographer_location_image, location: location, kind: "map")

      expect(dup).not_to be_valid
      expect(dup.errors[:kind]).to be_present
      expect(FactoryBot.build(:cartographer_location_image, :street_view, location: location)).to be_valid
    end

    it "requires data, a supported content type and a digest when available" do
      image = FactoryBot.build(:cartographer_location_image, location: location,
                                                             data: nil, content_type: "image/gif", digest: nil)

      expect(image).not_to be_valid
      expect(image.errors[:data]).to be_present
      expect(image.errors[:content_type]).to be_present
      expect(image.errors[:byte_size]).to be_present
      expect(image.errors[:digest]).to be_present
    end

    it "sets byte_size from the data when available" do
      image = FactoryBot.create(:cartographer_location_image, location: location, data: "12345".b)

      expect(image.byte_size).to eq(5)
    end

    it "rejects data or a non-zero byte_size when unavailable" do
      with_data = FactoryBot.build(:cartographer_location_image, :unavailable, location: location, data: "x".b)
      with_size = FactoryBot.build(:cartographer_location_image, :unavailable, location: location, byte_size: 12)

      expect(with_data).not_to be_valid
      expect(with_data.errors[:data]).to be_present
      expect(with_size).not_to be_valid
      expect(with_size.errors[:byte_size]).to be_present
    end

    it "accepts a zero-byte unavailable row" do
      image = FactoryBot.create(:cartographer_location_image, :unavailable, location: location)

      expect(image).to be_unavailable
      expect(image.byte_size).to eq(0)
    end
  end

  describe ".enforce_storage_cap!" do
    let(:now) { Time.zone.local(2026, 12, 23, 12, 0, 0) }

    def image_for(fetched_at:, data: "1234567890", kind: "map", **traits)
      FactoryBot.create(:cartographer_location_image, **traits, kind: kind, data: data.b, fetched_at: fetched_at)
    end

    it "evicts the least recently fetched rows, ordered by fetched_at then id, until the incoming bytes fit" do
      stub_const("#{described_class}::MAX_TOTAL_BYTES", 30)
      oldest = image_for(fetched_at: now - 3.hours)
      tie_first = image_for(fetched_at: now - 2.hours)
      tie_second = image_for(fetched_at: now - 2.hours)

      result = described_class.enforce_storage_cap!(incoming_bytes: 15)

      expect(result).to eq(deleted: 2, remaining_bytes: 10)
      expect(described_class.exists?(oldest.id)).to be(false)
      expect(described_class.exists?(tie_first.id)).to be(false)
      expect(described_class.exists?(tie_second.id)).to be(true)
    end

    it "deletes nothing when the incoming bytes already fit" do
      stub_const("#{described_class}::MAX_TOTAL_BYTES", 30)
      image_for(fetched_at: now - 1.hour)

      expect(described_class.enforce_storage_cap!(incoming_bytes: 10)).to eq(deleted: 0, remaining_bytes: 10)
      expect(described_class.count).to eq(1)
    end

    it "raises when the incoming bytes alone exceed the cap and deletes nothing" do
      stub_const("#{described_class}::MAX_TOTAL_BYTES", 30)
      kept = image_for(fetched_at: now)

      expect { described_class.enforce_storage_cap!(incoming_bytes: 31) }
        .to raise_error(described_class::StorageLimitExceeded)
      expect(described_class.exists?(kept.id)).to be(true)
    end

    it "keeps zero-byte unavailable rows and rows in other tables" do
      stub_const("#{described_class}::MAX_TOTAL_BYTES", 20)
      negative = FactoryBot.create(:cartographer_location_image, :unavailable, fetched_at: now - 5.hours)
      old = image_for(fetched_at: now - 4.hours)
      recent = image_for(fetched_at: now - 1.hour)
      export = FactoryBot.create(:cartographer_export)

      result = described_class.enforce_storage_cap!(incoming_bytes: 10)

      expect(result).to eq(deleted: 1, remaining_bytes: 10)
      expect(described_class.exists?(negative.id)).to be(true)
      expect(described_class.exists?(old.id)).to be(false)
      expect(described_class.exists?(recent.id)).to be(true)
      expect(Cartographer::Export.exists?(export.id)).to be(true)
    end
  end

  describe "exemption from Cartographer::Export storage management" do
    it "is never deleted by Export.prune! or Export.enforce_storage_cap! and is not counted by total_binary_bytes" do
      stub_const("Cartographer::Export::MAX_TOTAL_BINARY_BYTES", 5)
      now = Time.zone.local(2026, 12, 23, 12, 0, 0)
      image = FactoryBot.create(:cartographer_location_image, data: "1234567890".b, fetched_at: now - 48.hours,
                                                              created_at: now - 48.hours)
      negative = FactoryBot.create(:cartographer_location_image, :unavailable, fetched_at: now - 48.hours,
                                                                               created_at: now - 48.hours)

      expect(Cartographer::Export.total_binary_bytes).to eq(0)

      Cartographer::Export.prune!(now: now)
      Cartographer::Export.enforce_storage_cap!(incoming_bytes: 1, now: now)

      expect(described_class.exists?(image.id)).to be(true)
      expect(described_class.exists?(negative.id)).to be(true)
      expect(Cartographer::Export.total_binary_bytes).to eq(0)
    end
  end

  describe "location deletion" do
    it "cascades to cached images when an unreferenced location is destroyed" do
      image = FactoryBot.create(:cartographer_location_image, location: location)
      street = FactoryBot.create(:cartographer_location_image, :street_view, location: location)

      expect(location.destroy).to be_truthy
      expect(described_class.where(id: [image.id, street.id])).to be_empty
    end

    it "keeps cached images when an in-use location refuses destroy" do
      leg = FactoryBot.create(:cartographer_leg)
      image = FactoryBot.create(:cartographer_location_image, location: leg.start)

      expect(leg.start.destroy).to be(false)
      expect(described_class.exists?(image.id)).to be(true)
    end
  end
end
