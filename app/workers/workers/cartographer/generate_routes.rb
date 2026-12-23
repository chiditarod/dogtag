# frozen_string_literal: true

module Workers
  module Cartographer
    # One job runs the whole route pipeline for a plan's location pool: geocode what is missing,
    # create only the missing walking legs (no Google calls once cached), generate routes, rank them.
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
        pool_ids = route_plan.location_ids
        ungeocoded = ::Cartographer::Location.where(id: pool_ids).where("lat IS NULL OR lng IS NULL").order(:id).to_a
        needs_legs = pool_ids.size >= 2 &&
                     ::Cartographer::Leg.where(start_id: pool_ids, finish_id: pool_ids).count <
                     (pool_ids.size * (pool_ids.size - 1))

        job.start!(total: ungeocoded.size + (needs_legs ? pool_ids.size : 0) + 2,
                   message: "Preparing routes for #{route_plan.name}...")

        geocoded_count = geocode_pool(job, ungeocoded)
        legs_created = needs_legs ? generate_pool_legs(job, pool_ids) : 0

        job.update!(message: "Generating routes for #{route_plan.name}...")
        result = ::Cartographer::RouteGenerator.call(route_plan)
        job.tick!(message: "Ranking routes by rarity...")
        ranked_count = ::Cartographer::RouteRanker.call(route_plan)

        job.complete!(
          message: completion_message(route_plan, result, ranked_count),
          metadata_updates: {
            "created_count" => result.created_count,
            "skipped_duplicates" => result.skipped_duplicates,
            "visited_states" => result.visited_states,
            "truncated" => result.truncated,
            "geocoded_count" => geocoded_count,
            "legs_created" => legs_created,
            "ranked_count" => ranked_count
          }
        )
        log("complete", { job_id: job.id, route_plan_id: route_plan.id, created_count: result.created_count,
                          truncated: result.truncated, geocoded_count: geocoded_count,
                          legs_created: legs_created, ranked_count: ranked_count })
      rescue StandardError => e
        scrubbed = ::Cartographer::GoogleApiClient.scrub_secrets(e.message)
        Rollbar.error(scrubbed, exception_class: e.class.name, job_id: job&.id)
        job&.fail!(message: scrubbed)
        log("error", { job_id: job&.id, error: scrubbed }, :error)
      end

      private

      # Best effort: geocoding is optional here (LegGenerator falls back to the address, and a pool with
      # cached legs needs no Google call), so a failure ticks the job on and never fails it.
      def geocode_pool(job, locations)
        return 0 if locations.empty?

        mock = ::Cartographer::GoogleApiClient.mock_map_enabled?
        can_geocode = mock || ENV["GOOGLE_API_KEY"].present?
        geocoded = 0
        locations.each_with_index do |loc, index|
          if can_geocode && try_geocode(loc, mock: mock)
            geocoded += 1
            job.tick!(message: "Geocoded #{loc.name} (#{index + 1}/#{locations.size})")
          else
            job.tick!(message: "No coordinates found for #{loc.name}")
          end
        end
        geocoded
      end

      def try_geocode(location, mock:)
        geocode_location(location, mock: mock)
      rescue StandardError => e
        scrubbed = ::Cartographer::GoogleApiClient.scrub_secrets(e.message)
        log("geocode_skipped", { location_id: location.id, error: scrubbed }, :warn)
        false
      end

      # Same lookup as Workers::Cartographer::GeocodeLocations.
      def geocode_location(location, mock:) # rubocop:disable Naming/PredicateMethod
        if mock
          lat, lng = ::Cartographer::GeocodeSearch.mock_coordinates("#{location.id}:#{location.name.to_s.downcase}")
          location.update!(lat: lat, lng: lng)
          return true
        end

        response = ::Cartographer::GoogleApiClient.client.geocode(location.full_address)
        coords = Array(response).first&.dig(:geometry, :location)
        return false if coords.nil? || coords[:lat].nil? || coords[:lng].nil?

        location.update!(lat: coords[:lat], lng: coords[:lng])
        true
      end

      def generate_pool_legs(job, pool_ids)
        result = ::Cartographer::LegGenerator.call(location_ids: pool_ids) do |done, total|
          job.tick!(message: "Measuring walking distances (#{done}/#{total} stops)")
        end
        result.created_count
      end

      def completion_message(route_plan, result, ranked_count)
        total_complete = route_plan.routes.where(complete: true).count
        message = "Generated #{result.created_count} new route#{"s" unless result.created_count == 1} " \
                  "(#{total_complete} complete total), ranked #{ranked_count}"
        message += " — search limit reached; narrow distance bounds or reduce stops" if result.truncated
        message
      end
    end
  end
end
