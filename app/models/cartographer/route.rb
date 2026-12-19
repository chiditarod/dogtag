# frozen_string_literal: true

require "digest"

module Cartographer
  class Route < ApplicationRecord
    MAP_DEFAULT_ZOOM = 14
    MAP_STYLE_VERSION = "bw-hc-v2"

    belongs_to :route_plan, class_name: "Cartographer::RoutePlan", inverse_of: :routes

    has_many :legs_routes, -> { order(position: :asc) },
             class_name: "Cartographer::LegsRoute",
             inverse_of: :route,
             dependent: :delete_all
    has_many :legs, through: :legs_routes
    # DB FK ON DELETE CASCADE avoids loading bytea before deletion.
    has_one :route_map, class_name: "Cartographer::RouteMap",
                        inverse_of: :route,
                        dependent: nil
    has_many :team_assignments, class_name: "Cartographer::TeamAssignment",
                                inverse_of: :route,
                                dependent: :delete_all
    has_many :assigned_teams, through: :team_assignments, source: :team

    scope :complete, -> { where(complete: true).order(:name, :id) }
    scope :selected, -> { where(selected: true) }

    before_validation :check_leg_threshold
    before_validation :sync_leg_sequence_fingerprint

    validates :leg_sequence_fingerprint, uniqueness: { scope: :route_plan_id }, allow_nil: true

    with_options on: :create do
      validate :validate_leg_distances
      validate :validate_leg_locations_allowed_in_route_plan
      with_options if: :leg_threshold_crossed do
        validate :validate_leg_count
        validate :validate_route_length
      end
      validate :validate_finish_is_at_end, if: :has_all_legs?
      validate :validate_finish_not_used_until_end, unless: :has_all_legs?
    end

    after_validation :set_complete_bool

    def self.fingerprint_for_leg_ids(leg_ids)
      Digest::SHA256.hexdigest(leg_ids.map(&:to_i).join(","))
    end

    def ordered_legs
      if legs_routes.loaded? || legs_routes.target.any?
        legs_routes.target.sort_by { |lr| lr.position || Float::INFINITY }.filter_map(&:leg)
      else
        legs.to_a
      end
    end

    def ordered_stops
      ordered = ordered_legs
      return [] if ordered.empty?

      [ordered.first.start, *ordered.map(&:finish)]
    end

    def compute_leg_sequence_fingerprint
      ordered = ordered_legs
      return nil if ordered.empty?

      ids = ordered.filter_map(&:id)
      return nil unless ids.size == ordered.size

      self.class.fingerprint_for_leg_ids(ids)
    end

    def compute_map_digest(zoom: nil)
      stops = ordered_stops
      return nil if stops.empty? || stops.any? { |loc| loc.nil? || loc.lat.nil? || loc.lng.nil? }

      payload = {
        zoom: zoom,
        style: MAP_STYLE_VERSION,
        points: stops.map { |loc| [loc.lat.round(6), loc.lng.round(6)] }
      }
      Digest::SHA256.hexdigest(JSON.generate(payload))
    end

    def complete?
      valid? && has_all_legs?
    end

    def has_all_legs? # rubocop:disable Naming/PredicatePrefix
      ordered = ordered_legs
      if custom?
        ordered.size >= 1 && ordered.last.finish_id == route_plan&.finish_id
      else
        route_plan.present? && ordered.size == target_leg_count
      end
    end

    def target_leg_count
      return 0 unless route_plan

      route_plan.num_stops + 1
    end

    def distance
      meters = ordered_legs.sum { |leg| leg.distance.to_f }
      Distances.m_to_unit(meters, route_plan&.distance_unit).round(2)
    end

    def to_s
      ordered = ordered_legs
      return "EMPTY" if ordered.empty?

      unit = route_plan.distance_unit
      start_leg = ordered.first
      prefix = "[#{ordered.size}/#{target_leg_count} legs, #{distance.round(2)} #{unit}]"
      ordered[1..].inject("#{prefix} #{start_leg.to_s(unit)}") do |memo, leg|
        "#{memo} --(#{Distances.m_to_s(leg.distance, unit)})--> #{leg.finish}"
      end
    end

    private

    def check_leg_threshold
      return if custom? || route_plan.nil?

      self.leg_threshold_crossed ||= ordered_legs.size >= target_leg_count
    end

    def sync_leg_sequence_fingerprint
      fingerprint = compute_leg_sequence_fingerprint
      self.leg_sequence_fingerprint = fingerprint if fingerprint
    end

    def set_complete_bool
      return if complete

      self.complete = true if errors.empty? && has_all_legs?
    end

    def validate_leg_count
      return if custom? || route_plan.nil?

      ordered = ordered_legs
      return if ordered.size == target_leg_count

      errors.add(
        :legs,
        "This route plan requires a route to have exactly #{target_leg_count} legs (currently #{ordered.size} legs)"
      )
    end

    def validate_finish_not_used_until_end
      return if custom? || route_plan.nil?

      ordered = ordered_legs
      return unless ordered.size < target_leg_count

      return unless ordered.any? { |leg| leg.finish_id == route_plan.finish_id }

      errors.add(:legs, "The finish location #{route_plan.finish} cannot be used until the end")
    end

    def validate_finish_is_at_end
      return unless route_plan && has_all_legs?

      ordered = ordered_legs
      return if ordered.empty? || ordered.last.finish_id == route_plan.finish_id

      errors.add(:legs, "The last leg needs to finish at: #{route_plan.finish}. Currently: #{ordered.last.finish}")
    end

    def validate_route_length
      return if custom? || route_plan.nil?

      total = ordered_legs.sum { |leg| leg.distance.to_f }
      unit = route_plan.distance_unit

      if total < route_plan.min_total_distance_m
        errors.add(
          :legs,
          "Route length is too short (#{Distances.m_to_s(total, unit)} < #{route_plan.min_total_distance} #{unit})"
        )
      end

      return unless total > route_plan.max_total_distance_m

      errors.add(
        :legs,
        "Route length is too long (#{Distances.m_to_s(total, unit)} > #{route_plan.max_total_distance} #{unit})"
      )
    end

    def validate_leg_distances
      return if custom? || route_plan.nil?

      distances = ordered_legs.filter_map(&:distance)
      unit = route_plan.distance_unit

      if distances.any? { |dist| dist < route_plan.min_leg_distance_m }
        errors.add(:legs, "cannot use a leg with distance < #{route_plan.min_leg_distance} #{unit}")
      end

      return unless distances.any? { |dist| dist > route_plan.max_leg_distance_m }

      errors.add(:legs, "cannot use a leg with distance > #{route_plan.max_leg_distance} #{unit}")
    end

    def validate_leg_locations_allowed_in_route_plan
      return unless route_plan

      route_location_ids = ordered_legs.flat_map { |leg| [leg.start_id, leg.finish_id] }.compact.uniq
      allowed_ids = route_plan.location_ids
      invalid_ids = route_location_ids - allowed_ids

      invalid_ids.each do |location_id|
        errors.add(:legs, "Location #{location_id} is used in a leg but is not allowed in this route plan")
      end
    end
  end
end
