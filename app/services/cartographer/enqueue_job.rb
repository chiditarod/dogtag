# frozen_string_literal: true

module Cartographer
  module EnqueueJob
    Result = Data.define(:ok, :job, :active_job_id, :error)

    module_function

    def call(worker_class:, job_type:, user:, route_plan: nil, payload: {}, metadata: {})
      active_scope = Cartographer::Job.where(
        route_plan: route_plan,
        job_type: job_type,
        status: Cartographer::Job::ACTIVE_STATUSES
      )
      active_scope.find_each(&:mark_stalled!)

      if (existing = active_scope.order(created_at: :desc, id: :desc).first)
        return Result.new(
          ok: false,
          job: nil,
          active_job_id: existing.id,
          error: "A #{job_type.tr("_", " ")} job is already running"
        )
      end

      job = Cartographer::Job.create!(
        route_plan: route_plan,
        user: user,
        job_type: job_type,
        status: "pending",
        metadata: metadata
      )

      begin
        jid = worker_class.perform_async(payload.merge("job_id" => job.id))
      rescue StandardError
        job.destroy
        raise
      end
      if jid.nil?
        job.destroy
        conflict = active_scope.order(created_at: :desc, id: :desc).first ||
                   Cartographer::Job.where(job_type: job_type, status: Cartographer::Job::ACTIVE_STATUSES)
                                    .order(created_at: :desc, id: :desc).first
        return Result.new(
          ok: false,
          job: nil,
          active_job_id: conflict&.id,
          error: "A #{job_type.tr("_", " ")} job is already running"
        )
      end

      job.reload
      job.update!(jid: jid) if job.jid.blank?
      Result.new(ok: true, job: job, active_job_id: nil, error: nil)
    end
  end
end
