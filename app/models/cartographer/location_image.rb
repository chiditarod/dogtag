# frozen_string_literal: true

module Cartographer
  # Lazily fetched Google Static Map / Street View image for a location, cached in Postgres.
  # An "unavailable" row is a zero-byte negative cache entry. The table has its own 50 MB LRU
  # cap and is deliberately exempt from Cartographer::Export's pruning and storage cap.
  class LocationImage < ApplicationRecord
    KINDS = %w[map street_view].freeze
    STATUSES = %w[available unavailable].freeze
    ALLOWED_CONTENT_TYPES = %w[image/jpeg image/png].freeze
    MAX_TOTAL_BYTES = 50.megabytes

    class StorageLimitExceeded < StandardError; end

    belongs_to :location, class_name: "Cartographer::Location", inverse_of: :location_images

    before_validation :sync_byte_size

    validates :kind, inclusion: { in: KINDS }, uniqueness: { scope: :location_id }
    validates :status, inclusion: { in: STATUSES }
    validates :digest, :fetched_at, presence: true

    with_options if: :available? do
      validates :data, presence: true
      validates :content_type, inclusion: { in: ALLOWED_CONTENT_TYPES }
      validates :byte_size, numericality: { only_integer: true, greater_than: 0 }
    end

    with_options if: :unavailable? do
      validates :data, absence: true
      validates :byte_size, numericality: { only_integer: true, equal_to: 0 }
    end

    def self.total_bytes
      sum(:byte_size)
    end

    # Evicts the least recently fetched rows that hold bytes until `incoming_bytes` more fit.
    # Zero-byte negative-cache rows free nothing, so they are never evicted here.
    def self.enforce_storage_cap!(incoming_bytes: 0)
      if incoming_bytes > MAX_TOTAL_BYTES
        raise StorageLimitExceeded, "Image exceeds #{MAX_TOTAL_BYTES} byte location image storage limit"
      end

      target_limit = MAX_TOTAL_BYTES - incoming_bytes
      remaining = total_bytes
      deleted_count = 0

      if remaining > target_limit
        where("byte_size > 0").order(:fetched_at, :id).pluck(:id, :byte_size).each do |image_id, byte_size|
          break if remaining <= target_limit

          deleted = where(id: image_id).delete_all
          next unless deleted.positive?

          deleted_count += deleted
          remaining -= byte_size
        end
      end

      { deleted: deleted_count, remaining_bytes: [remaining, 0].max }
    end

    def available?
      status == "available"
    end

    def unavailable?
      status == "unavailable"
    end

    private

    def sync_byte_size
      return unless available?

      self.byte_size = data.present? ? data.bytesize : 0
    end
  end
end
