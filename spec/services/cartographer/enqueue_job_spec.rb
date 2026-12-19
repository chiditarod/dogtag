# frozen_string_literal: true

require "spec_helper"

describe Cartographer::EnqueueJob do
  after { Timecop.return }

  let(:user) { FactoryBot.create(:cartographer_user) }
  let(:worker_class) { Workers::Cartographer::GeocodeLocations }

  it "creates a pending job and enqueues the worker with job_id" do
    allow(worker_class).to receive(:perform_async).and_return("jid-123")

    result = described_class.call(
      worker_class: worker_class,
      job_type: "geocode_locations",
      user: user,
      payload: { "location_ids" => [1, 2] },
      metadata: { "location_count" => 2 }
    )

    expect(result.ok).to be(true)
    expect(result.job).to have_attributes(status: "pending", jid: "jid-123", metadata: { "location_count" => 2 })
    expect(worker_class).to have_received(:perform_async).with("location_ids" => [1, 2], "job_id" => result.job.id)
  end

  it "refuses duplicate active jobs and returns the active job id" do
    active = FactoryBot.create(:cartographer_job, job_type: "geocode_locations", status: "running",
                                                  started_at: Time.current)

    result = described_class.call(worker_class: worker_class, job_type: "geocode_locations", user: user)

    expect(result.ok).to be(false)
    expect(result.active_job_id).to eq(active.id)
  end

  it "marks stalled active jobs as failed before enqueuing a new job" do
    now = Time.zone.local(2026, 12, 19, 12, 0, 0)
    Timecop.freeze(now) do
      stalled = FactoryBot.create(:cartographer_job, job_type: "geocode_locations", status: "running",
                                                     started_at: now - Cartographer::Job::STALL_AFTER,
                                                     updated_at: now - Cartographer::Job::STALL_AFTER)
      allow(worker_class).to receive(:perform_async).and_return("jid-new")

      result = described_class.call(worker_class: worker_class, job_type: "geocode_locations", user: user)

      expect(result.ok).to be(true)
      expect(stalled.reload.status).to eq("failed")
    end
  end

  it "cleans up the created job when sidekiq-unique-jobs rejects perform_async with nil" do
    allow(worker_class).to receive(:perform_async).and_return(nil)

    result = nil
    expect do
      result = described_class.call(worker_class: worker_class, job_type: "geocode_locations", user: user)
    end.not_to change(Cartographer::Job, :count)

    expect(result.ok).to be(false)
  end

  it "returns active_job_id from another active job of the same type when perform_async returns nil" do
    plan = FactoryBot.create(:cartographer_route_plan)
    other_active = FactoryBot.create(:cartographer_job, route_plan: nil, job_type: "generate_legs",
                                                        status: "running", started_at: Time.current)
    allow(Workers::Cartographer::GenerateLegs).to receive(:perform_async).and_return(nil)

    result = described_class.call(
      worker_class: Workers::Cartographer::GenerateLegs,
      job_type: "generate_legs",
      user: user,
      route_plan: plan
    )

    expect(result.ok).to be(false)
    expect(result.active_job_id).to eq(other_active.id)
  end
end
