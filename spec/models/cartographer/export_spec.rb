# frozen_string_literal: true

require "spec_helper"

describe Cartographer::Export, type: :model do
  after { Timecop.return }

  let(:plan) { FactoryBot.create(:cartographer_route_plan) }

  it "validates export_type and binary payload" do
    export = FactoryBot.build(:cartographer_export, route_plan: plan, export_type: "unknown", data: nil)
    expect(export).not_to be_valid
    expect(export.errors[:export_type]).to be_present
    expect(export.errors[:data]).to be_present
  end

  it "prunes all expired exports and rows past HARD_EXPIRY" do
    now = Time.zone.local(2026, 12, 19, 12, 0, 0)
    Timecop.freeze(now) do
      older_expired = FactoryBot.create(:cartographer_export, route_plan: plan, export_type: "route_pdf",
                                                              created_at: now - 6.hours, expires_at: now - 2.hours)
      latest_expired = FactoryBot.create(:cartographer_export, route_plan: plan, export_type: "route_pdf",
                                                               created_at: now - 5.hours, expires_at: now - 1.hour)
      hard_expired = FactoryBot.create(:cartographer_export, route_plan: plan, export_type: "timecard_pdf",
                                                             created_at: now - 25.hours, expires_at: now - 21.hours)
      fresh = FactoryBot.create(:cartographer_export, route_plan: plan, export_type: "checkin_card_pdf",
                                                      created_at: now - 1.hour, expires_at: now + 3.hours)

      stats = described_class.prune!(now: now)

      expect(stats[:exports_deleted]).to eq(3)
      expect(described_class.exists?(older_expired.id)).to be(false)
      expect(described_class.exists?(hard_expired.id)).to be(false)
      expect(described_class.exists?(latest_expired.id)).to be(false)
      expect(described_class.exists?(fresh.id)).to be(true)
    end
  end

  it "evicts oldest exports first, then oldest route maps, when enforcing the storage cap" do
    stub_const("#{described_class}::MAX_TOTAL_BINARY_BYTES", 30)
    now = Time.zone.local(2026, 12, 19, 12, 0, 0)
    Timecop.freeze(now) do
      route1 = FactoryBot.create(:cartographer_route, route_plan: plan)
      route2 = FactoryBot.create(:cartographer_route, route_plan: plan)

      old_map = FactoryBot.create(:cartographer_route_map, route: route1, data: "1234567890".b,
                                                           fetched_at: now - 2.hours)
      new_map = FactoryBot.create(:cartographer_route_map, route: route2, data: "1234567890".b,
                                                           fetched_at: now - 1.hour)
      old_export = FactoryBot.create(:cartographer_export, route_plan: plan, data: "1234567890".b,
                                                           created_at: now - 10.minutes, expires_at: now + 3.hours)

      described_class.enforce_storage_cap!(incoming_bytes: 15, now: now)

      expect(described_class.exists?(old_export.id)).to be(false)
      expect(Cartographer::RouteMap.exists?(old_map.id)).to be(false)
      expect(Cartographer::RouteMap.exists?(new_map.id)).to be(true)
      expect(described_class.total_binary_bytes).to eq(10)
    end
  end

  it "raises StorageLimitExceeded when a single export exceeds the single-export or total ceiling" do
    stub_const("#{described_class}::MAX_TOTAL_BINARY_BYTES", 10)
    expect { described_class.enforce_storage_cap!(incoming_bytes: 11) }
      .to raise_error(Cartographer::Export::StorageLimitExceeded)

    stub_const("#{described_class}::MAX_TOTAL_BINARY_BYTES", 100)
    stub_const("#{described_class}::MAX_SINGLE_EXPORT_BYTES", 20)
    expect { described_class.enforce_storage_cap!(incoming_bytes: 21) }
      .to raise_error(Cartographer::Export::StorageLimitExceeded, /single-export/)
  end
end
