require_relative "boot"

# Only the frameworks the app uses. rails/all also loads Action Cable, Active
# Storage, Action Text and Action Mailbox (about 30 MB per process, with their
# routes and engines), and the app uses none of them.
require "rails"
require "active_model/railtie"
require "active_job/railtie"
require "active_record/railtie"
require "action_controller/railtie"
require "action_mailer/railtie"
require "action_view/railtie"

# Require the gems listed in Gemfile, including any gems
# you've limited to :test, :development, or :production.
Bundler.require(*Rails.groups)

module Dogtag
  class Application < Rails::Application
    # Initialize configuration defaults for originally generated Rails version.
    config.load_defaults 8.0

    # load_defaults 8.0 turns YJIT on. It costs roughly 20-60 MB per process,
    # which matters on 512 MB dynos, and buys little at the traffic we see.
    # Set RAILS_YJIT=true to turn it back on without a code change.
    config.yjit = ENV["RAILS_YJIT"] == "true"

    # Add lib/ to autoload paths for Zeitwerk (Rails 7.1+ syntax)
    config.autoload_lib(ignore: %w[assets tasks])

    # Configuration for the application, engines, and railties goes here.
    #
    # These settings can be overridden in specific environments using the files
    # in config/environments, which are processed later.
    #
    # config.time_zone = "Central Time (US & Canada)"
    # config.eager_load_paths << Rails.root.join("extras")
  end
end
