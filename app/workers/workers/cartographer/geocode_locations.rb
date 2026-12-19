# frozen_string_literal: true

module Workers
  module Cartographer
    class GeocodeLocations
      include Sidekiq::Worker
      include Workers::Common

      sidekiq_options queue: :cartographer,
                      retry: 0,
                      lock: :until_executed,
                      lock_ttl: 2.hours.to_i,
                      lock_args_method: :lock_args,
                      on_conflict: :log

      def self.lock_args(_args)
        ["geocode_locations"]
      end

      def run(payload, _log = {})
        job = ::Cartographer::Job.find_by(id: payload["job_id"])
        return unless job

        ids = Array(payload["location_ids"]).map(&:to_i).uniq
        job.start!(total: ids.size, message: "Geocoding #{ids.size} locations...")

        geocoded, skipped = process_locations(job, ids)
        job.complete!(
          message: "Geocoded #{geocoded} location#{"s" unless geocoded == 1} (#{skipped} skipped)",
          metadata_updates: { "geocoded" => geocoded, "skipped" => skipped }
        )
        log("complete", { job_id: job.id, geocoded: geocoded, skipped: skipped })
      rescue StandardError => e
        scrubbed = ::Cartographer::GoogleApiClient.scrub_secrets(e.message)
        Rollbar.error(scrubbed, exception_class: e.class.name, job_id: job&.id)
        job&.fail!(message: scrubbed)
        log("error", { job_id: job&.id, error: scrubbed }, :error)
      end

      private

      def process_locations(job, ids)
        locations_by_id = ::Cartographer::Location.where(id: ids).index_by(&:id)
        geocoded = 0
        skipped = 0
        mock = ::Cartographer::GoogleApiClient.mock_map_enabled?

        ids.each_with_index do |loc_id, index|
          loc = locations_by_id[loc_id]
          if loc.nil?
            skipped += 1
            job.tick!(message: "Skipped missing location #{loc_id}")
          elsif loc.geocoded?
            skipped += 1
            job.tick!(message: "Skipped #{loc.name} (already geocoded)")
          elsif geocode_location(loc, mock: mock)
            geocoded += 1
            job.tick!(message: "Geocoded #{loc.name} (#{index + 1}/#{ids.size})")
          else
            skipped += 1
            job.tick!(message: "No coordinates found for #{loc.name}")
          end
        end

        [geocoded, skipped]
      end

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
    end
  end
end
