# frozen_string_literal: true

# Runs the block with the Rails and Action Controller loggers writing to a string, and returns it.
module LogCapture
  def capture_log
    originals = [Rails.logger, ActionController::Base.logger]
    io = StringIO.new
    Rails.logger = ActionController::Base.logger = ActiveSupport::Logger.new(io)
    yield
    io.string
  ensure
    Rails.logger, ActionController::Base.logger = originals
  end
end

RSpec.configure do |config|
  config.include LogCapture
end
