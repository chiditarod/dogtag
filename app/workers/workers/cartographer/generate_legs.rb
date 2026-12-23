# frozen_string_literal: true

module Workers
  module Cartographer
    class GenerateLegs
      include Sidekiq::Worker
      include Workers::Common

      sidekiq_options queue: :cartographer,
                      retry: 0,
                      lock: :until_executed,
                      lock_ttl: 2.hours.to_i,
                      lock_args_method: :lock_args,
                      on_conflict: :log

      def self.lock_args(args)
        first = args.first
        scope = first.is_a?(Hash) ? (first["route_plan_id"] || "global") : "global"
        ["generate_legs", scope]
      end

      def run(payload, _log = {})
        job = ::Cartographer::Job.find_by(id: payload["job_id"])
        return unless job

        location_ids = Array(payload["location_ids"]).map(&:to_i).uniq
        job.start!(total: location_ids.size, message: "Generating legs...")

        result = ::Cartographer::LegGenerator.call(location_ids: location_ids, mock: payload["mock"]) do |done, total|
          job.tick!(message: "Processed origin #{done}/#{total}")
        end

        created_count = result.created_count
        job.complete!(
          message: "Created #{created_count} leg#{"s" unless created_count == 1} (#{result.total_legs} total)",
          metadata_updates: { "created" => created_count, "skipped" => result.skipped,
                              "total_legs" => result.total_legs }
        )
        log("complete", { job_id: job.id, created: created_count, skipped: result.skipped,
                          total_legs: result.total_legs })
      rescue StandardError => e
        scrubbed = ::Cartographer::GoogleApiClient.scrub_secrets(e.message)
        Rollbar.error(scrubbed, exception_class: e.class.name, job_id: job&.id)
        job&.fail!(message: scrubbed)
        log("error", { job_id: job&.id, error: scrubbed }, :error)
      end
    end
  end
end
