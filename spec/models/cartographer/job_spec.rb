# frozen_string_literal: true

require "spec_helper"

describe Cartographer::Job, type: :model do
  after { Timecop.return }

  it "validates status and non-negative counts" do
    job = FactoryBot.build(:cartographer_job, job_type: "", status: "bogus", progress: -1, total: -2)
    expect(job).not_to be_valid
    expect(job.errors[:job_type]).to be_present
    expect(job.errors[:status]).to be_present
    expect(job.errors[:progress]).to be_present
    expect(job.errors[:total]).to be_present
  end

  it "tracks lifecycle transitions and percent_complete" do
    job = FactoryBot.create(:cartographer_job, total: 4)
    expect(job.percent_complete).to eq(0)
    expect(job).to be_active

    job.start!(message: "Starting")
    expect(job.status).to eq("running")
    expect(job.started_at).to be_present

    job.tick!(message: "Halfway")
    job.tick!
    expect(job.progress).to eq(2)
    expect(job.percent_complete).to eq(50.0)

    job.complete!(message: "Done", metadata_updates: { "created" => 2 })
    expect(job.status).to eq("completed")
    expect(job.progress).to eq(4)
    expect(job.finished_at).to be_present
    expect(job.metadata).to eq({ "created" => 2 })
    expect(job).not_to be_active
  end

  it "uses updated_at as a heartbeat before marking stalled active jobs failed" do
    base = Time.zone.local(2026, 12, 19, 12, 0, 0)
    Timecop.freeze(base) do
      job = FactoryBot.create(:cartographer_job, status: "pending", total: 2)
      job.start!

      Timecop.freeze(base + 10.minutes) { job.tick!(message: "Halfway") }
      expect(job.reload.stalled?(now: base + 20.minutes)).to be(false)
      expect(job.mark_stalled!(now: base + 20.minutes)).to be(false)

      expect(job.stalled?(now: base + 10.minutes + described_class::STALL_AFTER)).to be(true)
      expect(job.mark_stalled!(now: base + 10.minutes + described_class::STALL_AFTER)).to be(true)
      expect(job.reload.status).to eq("failed")
      expect(job.finished_at).to eq(base + 10.minutes + described_class::STALL_AFTER)
    end
  end
end
