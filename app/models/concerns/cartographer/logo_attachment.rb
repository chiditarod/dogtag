# frozen_string_literal: true

module Cartographer
  module LogoAttachment
    extend ActiveSupport::Concern

    ALLOWED_CONTENT_TYPES = %w[image/png image/jpeg].freeze
    MAX_BYTE_SIZE = 5.megabytes
    PNG_SIGNATURE = "\x89PNG\r\n\x1a\n".b.freeze
    JPEG_SIGNATURE = "\xff\xd8\xff".b.freeze

    included do
      before_validation :sync_byte_size

      validates :filename, presence: true
      validates :content_type, inclusion: { in: ALLOWED_CONTENT_TYPES }
      validates :data, presence: true
      validates :byte_size, numericality: { only_integer: true, greater_than: 0, less_than_or_equal_to: MAX_BYTE_SIZE }
      validate :magic_bytes_match_content_type
    end

    private

    def sync_byte_size
      self.byte_size = data.presence&.bytesize
    end

    def magic_bytes_match_content_type
      return if data.blank? || ALLOWED_CONTENT_TYPES.exclude?(content_type)

      bytes = data.to_s.b
      matches = case content_type
                when "image/png" then bytes.start_with?(PNG_SIGNATURE)
                when "image/jpeg" then bytes.start_with?(JPEG_SIGNATURE)
                else false
                end
      errors.add(:data, "file contents do not match #{content_type}") unless matches
    end
  end
end
