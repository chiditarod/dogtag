# frozen_string_literal: true

require "spec_helper"

describe Workers::Cartographer::PruneExports do
  it "prunes expired exports on the cartographer queue without retries" do
    expect(described_class.sidekiq_options["queue"]).to eq(:cartographer)
    expect(described_class.sidekiq_options["retry"]).to be(false)

    plan = FactoryBot.create(:cartographer_route_plan)
    old = FactoryBot.create(:cartographer_export, route_plan: plan, created_at: 26.hours.ago, expires_at: 22.hours.ago)
    fresh = FactoryBot.create(:cartographer_export, route_plan: plan)

    described_class.new.perform

    expect(Cartographer::Export.exists?(old.id)).to be(false)
    expect(Cartographer::Export.exists?(fresh.id)).to be(true)
  end
end
