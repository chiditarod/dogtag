# frozen_string_literal: true

module Cartographer
  class Job < ApplicationRecord
    STATUSES = %w[pending running completed failed].freeze
    ACTIVE_STATUSES = %w[pending running].freeze
    STALL_AFTER = 15.minutes

    belongs_to :route_plan, class_name: "Cartographer::RoutePlan", inverse_of: :jobs, optional: true
    belongs_to :user, optional: true
    has_many :exports, class_name: "Cartographer::Export", inverse_of: :job, dependent: :nullify

    validates :job_type, presence: true
    validates :status, inclusion: { in: STATUSES }
    validates :progress, :total, numericality: { only_integer: true, greater_than_or_equal_to: 0 }

    def percent_complete
      return 0 if total.nil? || total.zero?

      ((progress.to_f / total) * 100).round(1)
    end

    def active?
      ACTIVE_STATUSES.include?(status)
    end

    def stalled?(now: Time.current)
      return false unless active?

      reference_time = updated_at || started_at || created_at
      return false unless reference_time

      reference_time <= now - STALL_AFTER
    end

    def mark_stalled!(now: Time.current) # rubocop:disable Naming/PredicateMethod
      return false unless stalled?(now: now)

      update!(status: "failed", message: "Job stalled and timed out", finished_at: now)
      true
    end

    def start!(total: nil, message: nil)
      attrs = { status: "running", started_at: Time.current }
      attrs[:total] = total unless total.nil?
      attrs[:message] = message unless message.nil?
      update!(attrs)
    end

    def tick!(message: nil)
      now = Time.current
      # rubocop:disable Rails/SkipsModelValidations
      self.class.where(id: id).update_all(
        ["progress = progress + 1, updated_at = ?, message = COALESCE(?, message)", now, message]
      )
      # rubocop:enable Rails/SkipsModelValidations
      reload
    end

    def complete!(message: nil, metadata_updates: nil)
      attrs = { status: "completed", progress: total, finished_at: Time.current }
      attrs[:message] = message unless message.nil?
      attrs[:metadata] = (metadata || {}).merge(metadata_updates) if metadata_updates.present?
      update!(attrs)
    end

    def fail!(message:)
      update!(status: "failed", message: message, finished_at: Time.current)
    end
  end
end
