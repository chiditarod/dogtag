# frozen_string_literal: true

module Cartographer
  class LegsRoute < ApplicationRecord
    belongs_to :leg, class_name: "Cartographer::Leg", inverse_of: :legs_routes
    belongs_to :route, class_name: "Cartographer::Route", inverse_of: :legs_routes

    before_validation :assign_default_position, if: -> { position.nil? && route_id.present? }

    validates :position, numericality: { only_integer: true, greater_than: 0 },
                         uniqueness: { scope: :route_id }

    def to_s
      "Leg: #{leg_id} Route: #{route_id}"
    end

    private

    def assign_default_position
      last_position = self.class.where(route_id: route_id).maximum(:position) || 0
      self.position = last_position + 1
    end
  end
end
