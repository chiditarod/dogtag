# frozen_string_literal: true

# Loaded by `SimpleCov.start` in spec/spec_helper.rb.
#
# No minimum_coverage here on purpose: CircleCI runs rspec on 4 parallel nodes
# and each sees only its share of the specs. Codecov merges the uploads and
# enforces the gates (see codecov.yml).
#
# Codecov cannot parse SimpleCov's JSON output, so it gets coverage/lcov.info.
require "simplecov-lcov"

SimpleCov::Formatter::LcovFormatter.config do |config|
  config.report_with_single_file = true
  config.single_report_path = "coverage/lcov.info"
end

SimpleCov.configure do
  enable_coverage :branch

  formatter SimpleCov::Formatter::MultiFormatter.new([
    SimpleCov::Formatter::HTMLFormatter,
    SimpleCov::Formatter::LcovFormatter
  ])

  add_filter %w[/spec/ /db/ /config/ /vendor/ /bin/ /lib/tasks/ /frontend/ /tests/]

  add_group "Controllers", "app/controllers"
  add_group "Models", "app/models"
  add_group "Services", "app/services"
  add_group "Workers", "app/workers"
  add_group "Mailers", "app/mailers"
  add_group "Validators", "app/validators"
  add_group "Lib", "lib"
end
