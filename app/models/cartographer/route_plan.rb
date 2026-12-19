# frozen_string_literal: true

module Cartographer
  class RoutePlan < ApplicationRecord
    attr_readonly :race_id

    belongs_to :race, inverse_of: :cartographer_route_plans
    belongs_to :start, class_name: "Cartographer::Location", inverse_of: :starting_route_plans
    belongs_to :finish, class_name: "Cartographer::Location", inverse_of: :finishing_route_plans

    has_many :locations_route_plans, class_name: "Cartographer::LocationsRoutePlan",
                                     inverse_of: :route_plan, dependent: :delete_all
    has_many :locations, through: :locations_route_plans
    # DB FK ON DELETE CASCADE avoids loading bytea before deletion.
    has_one :logo, class_name: "Cartographer::RoutePlanLogo",
                   inverse_of: :route_plan, dependent: nil
    has_many :routes, class_name: "Cartographer::Route",
                      inverse_of: :route_plan, dependent: :delete_all
    has_many :team_assignments, class_name: "Cartographer::TeamAssignment",
                                inverse_of: :route_plan, dependent: :delete_all
    has_many :jobs, class_name: "Cartographer::Job",
                    inverse_of: :route_plan, dependent: :delete_all
    has_many :exports, class_name: "Cartographer::Export",
                       inverse_of: :route_plan, dependent: :delete_all

    delegate :max_teams, :people_per_team, to: :race, allow_nil: true

    enum :distance_unit, { mi: 0, km: 1 }

    validates :name, presence: true, uniqueness: { scope: :race_id }
    validates :num_stops, :extra_timecards, :blank_checkin_cards,
              numericality: { only_integer: true, greater_than_or_equal_to: 0 }
    validates :min_total_distance, :max_total_distance, :min_leg_distance, :max_leg_distance,
              numericality: { greater_than_or_equal_to: 0 }
    validate :distance_ranges_ordered

    scope :active, -> { where(active: true) }

    def activate!
      self.class.transaction do
        race.lock!("FOR NO KEY UPDATE")
        # rubocop:disable Rails/SkipsModelValidations
        self.class.where(race_id: race_id, active: true).where.not(id: id).update_all(active: false)
        # rubocop:enable Rails/SkipsModelValidations
        update!(active: true)
      end
    end

    def min_total_distance_m
      mi? ? Distances.mi_to_m(min_total_distance) : min_total_distance.to_f * 1000.0
    end

    def max_total_distance_m
      mi? ? Distances.mi_to_m(max_total_distance) : max_total_distance.to_f * 1000.0
    end

    def min_leg_distance_m
      mi? ? Distances.mi_to_m(min_leg_distance) : min_leg_distance.to_f * 1000.0
    end

    def max_leg_distance_m
      mi? ? Distances.mi_to_m(max_leg_distance) : max_leg_distance.to_f * 1000.0
    end

    def effective_logo
      logo || race&.cartographer_logo
    end

    def effective_logo_data
      effective_logo&.data
    end

    def to_s
      "#{name}; stops: #{num_stops}; race min/max #{min_total_distance}/#{max_total_distance} #{distance_unit}; " \
        "leg min/max #{min_leg_distance}/#{max_leg_distance} #{distance_unit}"
    end

    private

    def distance_ranges_ordered
      if min_total_distance.present? && max_total_distance.present? && min_total_distance > max_total_distance
        errors.add(:min_total_distance, "must be less than or equal to max total distance")
      end

      return unless min_leg_distance.present? && max_leg_distance.present? && min_leg_distance > max_leg_distance

      errors.add(:min_leg_distance, "must be less than or equal to max leg distance")
    end
  end
end
