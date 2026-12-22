# frozen_string_literal: true

module Workers
  module Cartographer
    class RankRoutes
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
        ["rank_routes", first.is_a?(Hash) ? first["route_plan_id"] : nil]
      end

      def run(payload, _log = {})
        job = ::Cartographer::Job.find_by(id: payload["job_id"])
        return unless job

        route_plan = ::Cartographer::RoutePlan.find(payload["route_plan_id"])
        rankable_count = route_plan.routes.complete.where(custom: false).count
        job.start!(total: rankable_count, message: "Ranking #{rankable_count} routes...")

        ranked = ::Cartographer::RouteRanker.call(route_plan) do |current, total|
          job.update!(progress: current, message: "Ranked #{current}/#{total} routes")
        end

        job.complete!(
          message: "Ranked #{ranked} route#{"s" unless ranked == 1}",
          metadata_updates: { "ranked_count" => ranked }
        )
        log("complete", { job_id: job.id, route_plan_id: route_plan.id, ranked_count: ranked })
      rescue StandardError => e
        scrubbed = ::Cartographer::GoogleApiClient.scrub_secrets(e.message)
        Rollbar.error(scrubbed, exception_class: e.class.name, job_id: job&.id)
        job&.fail!(message: scrubbed)
        log("error", { job_id: job&.id, error: scrubbed }, :error)
      end
    end
  end
end
