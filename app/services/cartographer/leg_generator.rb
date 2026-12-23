# frozen_string_literal: true

module Cartographer
  # Creates walking legs between every ordered pair of the given locations, skipping pairs that
  # already have a leg (so a fully cached pool makes no Google calls). Mirror legs come from
  # Leg#create_mirror_leg. Shared by Workers::Cartographer::GenerateLegs and GenerateRoutes.
  module LegGenerator
    DISTANCE_MATRIX_BATCH_SIZE = 25
    DEFAULT_MOCK_MIN_METERS = 800
    DEFAULT_MOCK_MAX_METERS = 3500

    Result = Data.define(:created_count, :skipped, :total_legs)

    module_function

    # Yields (origins processed, origin count) after each origin.
    def call(location_ids:, mock: nil, &on_progress)
      ids = Array(location_ids).map(&:to_i).uniq
      use_mock = !Rails.env.production? && (mock.present? || GoogleApiClient.mock_map_enabled?)
      options = { use_mock: use_mock, mock_bounds: mock_range(mock), explicit_bounds: mock.is_a?(Hash) }
      initial_count = Leg.count
      locations_by_id = Location.where(id: ids).index_by(&:id)

      skipped = 0
      ids.each_with_index do |origin_id, index|
        origin = locations_by_id[origin_id]
        if origin
          dest_ids = ids.reject { |id| id == origin_id }
          skipped += create_legs_for_origin(origin, dest_ids, locations_by_id, **options)
        end
        on_progress&.call(index + 1, ids.size)
      end

      total_legs = Leg.count
      Result.new(created_count: [total_legs - initial_count, 0].max, skipped: skipped, total_legs: total_legs)
    end

    def create_legs_for_origin(origin, destination_ids, locations_by_id, use_mock:, mock_bounds:,
                               explicit_bounds: false)
      existing = Leg.where(start_id: origin.id).pluck(:finish_id).to_set
      destinations = destination_ids.filter_map do |id|
        next if existing.include?(id)

        locations_by_id[id]
      end
      return 0 if destinations.empty?

      if use_mock
        destinations.each do |dest|
          create_leg(origin, dest, mock_distance(origin, dest, mock_bounds, explicit_bounds: explicit_bounds))
        end
        return 0
      end

      create_google_legs(origin, destinations)
    end

    def create_google_legs(origin, destinations)
      skipped = 0
      client = GoogleApiClient.client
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
      Leg.create!(start: origin, finish: destination, distance: distance)
    rescue ActiveRecord::RecordNotUnique
      nil
    rescue ActiveRecord::RecordInvalid
      raise unless Leg.exists?(start_id: origin.id, finish_id: destination.id)

      nil
    end

    def mock_range(mock_param)
      return [DEFAULT_MOCK_MIN_METERS, DEFAULT_MOCK_MAX_METERS] unless mock_param.is_a?(Hash)

      min = (mock_param["min"] || mock_param[:min] || DEFAULT_MOCK_MIN_METERS).to_i
      max = (mock_param["max"] || mock_param[:max] || DEFAULT_MOCK_MAX_METERS).to_i
      min = DEFAULT_MOCK_MIN_METERS if min.negative?
      max = min if max < min
      [min, max]
    end

    # Geocoded pairs get a symmetric Manhattan walking distance unless explicit bounds were given.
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
