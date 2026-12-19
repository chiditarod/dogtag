# frozen_string_literal: true

module Workers
  module Cartographer
    class GenerateLegs
      include Sidekiq::Worker
      include Workers::Common

      DISTANCE_MATRIX_BATCH_SIZE = 25
      DEFAULT_MOCK_MIN_METERS = 800
      DEFAULT_MOCK_MAX_METERS = 3500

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
        use_mock = !Rails.env.production? && (payload["mock"].present? || ::Cartographer::GoogleApiClient.mock_map_enabled?)
        mock_bounds = mock_range(payload["mock"])
        initial_count = ::Cartographer::Leg.count

        job.start!(total: location_ids.size, message: "Generating legs...")
        locations_by_id = ::Cartographer::Location.where(id: location_ids).index_by(&:id)

        skipped = 0
        location_ids.each_with_index do |origin_id, index|
          origin = locations_by_id[origin_id]
          if origin
            dest_ids = location_ids.reject { |id| id == origin_id }
            skipped += create_legs_for_origin(
              origin, dest_ids, locations_by_id,
              use_mock: use_mock, mock_bounds: mock_bounds, explicit_bounds: payload["mock"].is_a?(Hash)
            )
          end
          job.tick!(message: "Processed origin #{index + 1}/#{location_ids.size}")
        end

        total_legs = ::Cartographer::Leg.count
        created_count = [total_legs - initial_count, 0].max
        job.complete!(
          message: "Created #{created_count} leg#{"s" unless created_count == 1} (#{total_legs} total)",
          metadata_updates: { "created" => created_count, "skipped" => skipped, "total_legs" => total_legs }
        )
        log("complete", { job_id: job.id, created: created_count, skipped: skipped, total_legs: total_legs })
      rescue StandardError => e
        scrubbed = ::Cartographer::GoogleApiClient.scrub_secrets(e.message)
        Rollbar.error(scrubbed, exception_class: e.class.name, job_id: job&.id)
        job&.fail!(message: scrubbed)
        log("error", { job_id: job&.id, error: scrubbed }, :error)
      end

      private

      def create_legs_for_origin(origin, destination_ids, locations_by_id, use_mock:, mock_bounds:,
                                 explicit_bounds: false)
        existing = ::Cartographer::Leg.where(start_id: origin.id).pluck(:finish_id).to_set
        destinations = destination_ids.filter_map do |id|
          next if existing.include?(id)

          locations_by_id[id]
        end
        return 0 if destinations.empty?

        if use_mock
          destinations.each do |dest|
            distance = mock_distance(origin, dest, mock_bounds, explicit_bounds: explicit_bounds)
            create_leg(origin, dest, distance)
          end
          return 0
        end

        skipped = 0
        client = ::Cartographer::GoogleApiClient.client
        destinations.each_slice(DISTANCE_MATRIX_BATCH_SIZE) do |batch|
          response = client.distance_matrix(
            [origin.lat_lng || origin.full_address],
            batch.map { |loc| loc.lat_lng || loc.full_address },
            mode: "walking",
            language: "en-US",
            avoid: "tolls",
            units: "imperial"
          )
          elements = response.dig(:rows, 0, :elements) || []
          batch.each_with_index do |dest, idx|
            elem = elements[idx]
            distance = elem&.dig(:distance, :value)
            if elem && elem[:status] == "OK" && distance.is_a?(Numeric)
              create_leg(origin, dest, distance)
            else
              skipped += 1
            end
          end
        end
        skipped
      end

      def create_leg(origin, destination, distance)
        ::Cartographer::Leg.create!(start: origin, finish: destination, distance: distance)
      rescue ActiveRecord::RecordNotUnique
        nil
      rescue ActiveRecord::RecordInvalid
        raise unless ::Cartographer::Leg.exists?(start_id: origin.id, finish_id: destination.id)

        nil
      end

      def mock_range(mock_param)
        if mock_param.is_a?(Hash)
          min = (mock_param["min"] || mock_param[:min] || DEFAULT_MOCK_MIN_METERS).to_i
          max = (mock_param["max"] || mock_param[:max] || DEFAULT_MOCK_MAX_METERS).to_i
          min = DEFAULT_MOCK_MIN_METERS if min.negative?
          max = min if max < min
          [min, max]
        else
          [DEFAULT_MOCK_MIN_METERS, DEFAULT_MOCK_MAX_METERS]
        end
      end

      def mock_distance(origin, dest, bounds, explicit_bounds: false)
        if !explicit_bounds && origin.geocoded? && dest.geocoded?
          dlat = (origin.lat - dest.lat).abs
          dlng = (origin.lng - dest.lng).abs
          if dlat > 1e-6 || dlng > 1e-6
            cos_lat = Math.cos(((origin.lat + dest.lat) / 2.0) * Math::PI / 180.0)
            return ((dlat * 111_320.0) + (dlng * 111_320.0 * cos_lat)).round(1)
          end
        end

        min, max = bounds
        span = (max - min) + 1
        a, b = [origin.id, dest.id].minmax
        min + (((a * 31) + (b * 17)) % span)
      end
    end
  end
end
