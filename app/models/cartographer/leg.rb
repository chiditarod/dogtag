# frozen_string_literal: true

module Cartographer
  class Leg < ApplicationRecord
    belongs_to :start, class_name: "Cartographer::Location", inverse_of: :starting_legs
    belongs_to :finish, class_name: "Cartographer::Location", inverse_of: :finishing_legs

    has_many :legs_routes, class_name: "Cartographer::LegsRoute",
                           inverse_of: :leg, dependent: :restrict_with_error
    has_many :routes, through: :legs_routes

    validates :distance, presence: true, numericality: { greater_than_or_equal_to: 0 }
    validates :finish_id, uniqueness: { scope: :start_id }
    validate :start_and_finish_must_differ

    after_create :create_mirror_leg

    scope :valid_for_route_plan, lambda { |route_plan|
      ids = route_plan.location_ids
      where(start_id: ids, finish_id: ids)
    }

    def to_s(unit = nil)
      "#{start || "?"} --(#{Distances.m_to_s(distance, unit)})--> #{finish || "?"}"
    end

    private

    def start_and_finish_must_differ
      return if start_id.blank? || finish_id.blank?

      errors.add(:finish_id, "must differ from start") if start_id == finish_id
    end

    def create_mirror_leg
      now = Time.current
      # ON CONFLICT DO NOTHING keeps an enclosing Postgres transaction healthy under races.
      # rubocop:disable Rails/SkipsModelValidations
      self.class.insert(
        { start_id: finish_id, finish_id: start_id, distance: distance, created_at: now, updated_at: now },
        unique_by: %i[start_id finish_id]
      )
      # rubocop:enable Rails/SkipsModelValidations
    end
  end
end
