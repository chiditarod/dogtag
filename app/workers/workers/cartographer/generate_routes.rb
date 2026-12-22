# frozen_string_literal: true

module Workers
  module Cartographer
    class GenerateRoutes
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
        ["generate_routes", first.is_a?(Hash) ? first["route_plan_id"] : nil]
      end

      def run(payload, _log = {})
        job = ::Cartographer::Job.find_by(id: payload["job_id"])
        return unless job

        route_plan = ::Cartographer::RoutePlan.find(payload["route_plan_id"])
        job.start!(total: 1, message: "Generating routes for #{route_plan.name}...")

        result = ::Cartographer::RouteGenerator.call(route_plan)
        total_complete = route_plan.routes.where(complete: true).count
        message = "Generated #{result.created_count} new route#{"s" unless result.created_count == 1} " \
                  "(#{total_complete} complete total)"
        message += " — search limit reached; narrow distance bounds or reduce stops" if result.truncated

        job.complete!(
          message: message,
          metadata_updates: {
            "created_count" => result.created_count,
            "skipped_duplicates" => result.skipped_duplicates,
            "visited_states" => result.visited_states,
            "truncated" => result.truncated
          }
        )
        log("complete", { job_id: job.id, route_plan_id: route_plan.id, created_count: result.created_count,
                          truncated: result.truncated })
      rescue StandardError => e
        scrubbed = ::Cartographer::GoogleApiClient.scrub_secrets(e.message)
        Rollbar.error(scrubbed, exception_class: e.class.name, job_id: job&.id)
        job&.fail!(message: scrubbed)
        log("error", { job_id: job&.id, error: scrubbed }, :error)
      end
    end
  end
end
