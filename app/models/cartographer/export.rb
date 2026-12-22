# frozen_string_literal: true

module Cartographer
  class Export < ApplicationRecord
    EXPORT_TYPES = %w[route_pdf timecard_pdf checkin_card_pdf].freeze
    DEFAULT_TTL = 4.hours
    HARD_EXPIRY = 24.hours
    MAX_SINGLE_EXPORT_BYTES = 25.megabytes
    MAX_TOTAL_BINARY_BYTES = 100.megabytes

    class StorageLimitExceeded < StandardError; end

    belongs_to :route_plan, class_name: "Cartographer::RoutePlan", inverse_of: :exports
    belongs_to :job, class_name: "Cartographer::Job", inverse_of: :exports, optional: true
    belongs_to :user, optional: true

    before_validation :sync_byte_size
    before_validation :assign_default_expires_at

    validates :export_type, inclusion: { in: EXPORT_TYPES }
    validates :filename, :content_type, :data, :expires_at, presence: true
    validates :byte_size, numericality: { only_integer: true, greater_than: 0,
                                          less_than_or_equal_to: MAX_SINGLE_EXPORT_BYTES }

    def self.total_binary_bytes
      sum(:byte_size) + RouteMap.sum(:byte_size)
    end

    def self.prune!(now: Time.current)
      exports_deleted = where(expires_at: ..now).delete_all
      exports_deleted += where(created_at: ..(now - HARD_EXPIRY)).delete_all

      cap_exports_deleted, maps_deleted, remaining_bytes = evict_to_byte_limit!(MAX_TOTAL_BINARY_BYTES)

      {
        exports_deleted: exports_deleted + cap_exports_deleted,
        maps_deleted: maps_deleted,
        remaining_bytes: remaining_bytes
      }
    end

    def self.enforce_storage_cap!(incoming_bytes: 0, now: Time.current)
      if incoming_bytes > MAX_SINGLE_EXPORT_BYTES
        raise StorageLimitExceeded, "Export exceeds #{MAX_SINGLE_EXPORT_BYTES} byte single-export limit"
      end
      if incoming_bytes > MAX_TOTAL_BINARY_BYTES
        raise StorageLimitExceeded, "Export exceeds #{MAX_TOTAL_BINARY_BYTES} byte storage limit"
      end

      prune!(now: now)
      target_limit = MAX_TOTAL_BINARY_BYTES - incoming_bytes
      exports_deleted, maps_deleted, remaining = evict_to_byte_limit!(target_limit)

      raise StorageLimitExceeded, "Unable to free space for #{incoming_bytes} byte export" if remaining > target_limit

      {
        exports_deleted: exports_deleted,
        maps_deleted: maps_deleted,
        remaining_bytes: remaining
      }
    end

    def self.evict_to_byte_limit!(limit)
      remaining = total_binary_bytes
      return [0, 0, remaining] if remaining <= limit

      exports_deleted = 0
      maps_deleted = 0

      order(:created_at, :id).pluck(:id, :byte_size).each do |export_id, byte_size|
        break if remaining <= limit

        deleted = where(id: export_id).delete_all
        next unless deleted.positive?

        exports_deleted += deleted
        remaining -= byte_size
      end

      if remaining > limit
        RouteMap.order(:fetched_at, :id).pluck(:id, :byte_size).each do |map_id, byte_size|
          break if remaining <= limit

          deleted = RouteMap.where(id: map_id).delete_all
          next unless deleted.positive?

          maps_deleted += deleted
          remaining -= byte_size
        end
      end

      [exports_deleted, maps_deleted, [remaining, 0].max]
    end
    private_class_method :evict_to_byte_limit!

    private

    def sync_byte_size
      self.byte_size = data.presence&.bytesize
    end

    def assign_default_expires_at
      self.expires_at ||= DEFAULT_TTL.from_now
    end
  end
end
