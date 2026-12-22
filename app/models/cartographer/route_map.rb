# frozen_string_literal: true

module Cartographer
  class RouteMap < ApplicationRecord
    ALLOWED_CONTENT_TYPES = %w[image/jpeg image/png].freeze

    belongs_to :route, class_name: "Cartographer::Route", inverse_of: :route_map

    before_validation :sync_byte_size

    validates :route_id, uniqueness: true
    validates :content_type, inclusion: { in: ALLOWED_CONTENT_TYPES }
    validates :digest, :data, :fetched_at, presence: true
    validates :byte_size, numericality: { only_integer: true, greater_than: 0 }

    private

    def sync_byte_size
      self.byte_size = data.presence&.bytesize
    end
  end
end
