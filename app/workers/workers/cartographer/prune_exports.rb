# frozen_string_literal: true

module Workers
  module Cartographer
    class PruneExports
      include Sidekiq::Worker
      include Workers::Common

      sidekiq_options queue: :cartographer, retry: false

      def run(_job, _log = {})
        stats = ::Cartographer::Export.prune!
        stalled_jobs_failed = 0
        ::Cartographer::Job.where(status: ::Cartographer::Job::ACTIVE_STATUSES).find_each do |job|
          stalled_jobs_failed += 1 if job.mark_stalled!
        end
        log("complete", stats.merge(stalled_jobs_failed: stalled_jobs_failed))
      end
    end
  end
end
