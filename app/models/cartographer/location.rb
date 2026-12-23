# frozen_string_literal: true

require "digest"

module Cartographer
  class Location < ApplicationRecord
    has_many :starting_legs, class_name: "Cartographer::Leg", foreign_key: :start_id,
                             inverse_of: :start, dependent: :restrict_with_error
    has_many :finishing_legs, class_name: "Cartographer::Leg", foreign_key: :finish_id,
                              inverse_of: :finish, dependent: :restrict_with_error
    has_many :starting_route_plans, class_name: "Cartographer::RoutePlan", foreign_key: :start_id,
                                    inverse_of: :start, dependent: :restrict_with_error
    has_many :finishing_route_plans, class_name: "Cartographer::RoutePlan", foreign_key: :finish_id,
                                     inverse_of: :finish, dependent: :restrict_with_error
    has_many :locations_route_plans, class_name: "Cartographer::LocationsRoutePlan",
                                     inverse_of: :location, dependent: :restrict_with_error
    has_many :route_plans, through: :locations_route_plans
    has_many :location_images, class_name: "Cartographer::LocationImage",
                               inverse_of: :location, dependent: :destroy

    validates :name, presence: true, uniqueness: true
    validates :max_capacity, :ideal_capacity, numericality: { only_integer: true, greater_than_or_equal_to: 0 }
    validates :lat, numericality: { greater_than_or_equal_to: -90, less_than_or_equal_to: 90 }, allow_nil: true
    validates :lng, numericality: { greater_than_or_equal_to: -180, less_than_or_equal_to: 180 }, allow_nil: true
    validate :address_or_coordinates_present

    def full_address
      [street_address, city, state, zip].compact_blank.join(" ")
    end

    def to_s
      name
    end

    def geocoded?
      lat.present? && lng.present?
    end

    def lat_lng
      return nil unless geocoded?

      "#{lat},#{lng}"
    end

    def compute_image_digest(kind:)
      return nil unless geocoded?

      Digest::SHA256.hexdigest("#{kind}:v1:#{format("%.6f", lat)}:#{format("%.6f", lng)}")
    end

    private

    def complete_address?
      street_address.present? && city.present? && state.present? && zip.present?
    end

    def address_or_coordinates_present
      return if complete_address? || geocoded?

      errors.add(:base, "must include either a complete address (street, city, state, zip) or latitude and longitude")
    end
  end
end
