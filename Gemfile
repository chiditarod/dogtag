source 'https://rubygems.org'
ruby '3.4.13'

# Reduces boot times through caching; required in config/boot.rb
gem 'bootsnap', require: false

group :production do
  gem 'rails_12factor' # 12 factor support for rails (http://12factor.net/)
  gem 'rollbar'
end

gem 'authlogic', '~> 6.0'  # authentication - Rails 6.0+ support
gem 'scrypt' # Required by authlogic 6.x for SCrypt crypto provider
gem 'cancancan', '~> 3.0'  # authorization, Rails 6.0+ support
gem 'role_model', '~> 0.8.2' # roles

# payments
gem 'stripe', '~> 1.58.0'

# bulk insert db capabilities added natively to Rails 6+

gem 'pg'
gem 'json-schema'
gem 'csv' # Required as bundled gem in Ruby 3.4+

# pub/sub
gem 'wisper-activerecord'

gem 'nokogiri'


gem 'rails', '~> 8.0.0'

# Use unicorn as the app server (heroku)
gem 'unicorn'
# Use Puma as the app server
# see https://yuanjiang.space/switch-rails-server-from-unicorn-to-puma
# gem 'puma', '~> 3.0'


gem 'httpclient'

# Build JSON APIs with ease. Read more: https://github.com/rails/jbuilder
gem 'jbuilder'

# workers
gem 'sidekiq'
gem 'sidekiq-failures'
gem 'sidekiq-unique-jobs'
gem "sidekiq-cron"

group :development do
  # Access an IRB console on exception pages or by using <%= console %> anywhere in the code.
  gem 'web-console'
  gem 'listen'
  gem 'capistrano'
  gem 'webrick' # Development server for Rails 7+
end

group :test do
  gem 'test-unit'
  gem 'wisper-rspec'
  gem 'webmock'
  gem 'simplecov'
  gem 'simplecov-lcov', require: false
  gem 'simplecov_json_formatter', '~> 0.1.4'
  gem 'stripe-ruby-mock', '~> 2.4.1'
  gem 'zonebie'
  gem 'timecop'
  gem 'rspec_junit_formatter'
end

group :test, :development do
  gem 'rspec-rails'
  gem 'factory_bot_rails'
  gem 'dotenv-rails'
  # Call 'byebug' anywhere in the code to stop execution and get a debugger console
  gem 'byebug', platform: :mri
  gem 'rubocop-rails', require: false
  gem 'brakeman', require: false
  gem 'bundler-audit', require: false
end

group :doc do
  # bundle exec rake doc:rails generates the API under doc/api.
  gem 'sdoc', require: false
end

# Use ActiveModel has_secure_password
# gem 'bcrypt-ruby', '~> 3.0.0'

gem 'tzinfo-data'

gem "commonmarker", "~> 2.0"

# cartographer (route planning & printable PDFs; prawn loaded lazily inside PDF services)
gem "google_maps_service_ruby", require: false
gem "prawn", "~> 2.5", require: false
