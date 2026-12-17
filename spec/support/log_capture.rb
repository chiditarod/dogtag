# frozen_string_literal: true

# Runs the block with the Rails and Action Controller loggers writing to a string, and returns it.
module LogCapture
  def capture_log
    io = StringIO.new
    capture = ActiveSupport::Logger.new(io)
    originals = [Rails.logger, ActionController::Base.logger]
    Rails.logger = ActionController::Base.logger = capture
    yield
    io.string
  ensure
    Rails.logger, ActionController::Base.logger = originals
  end
end

RSpec.configure do |config|
  config.include LogCapture, type: :request
end
