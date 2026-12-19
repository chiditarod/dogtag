# frozen_string_literal: true

require "open3"
require "spec_helper"

describe "Cartographer boot and queue configuration" do
  it "does not load Prawn during application boot or eager load" do
    out, status = Open3.capture2e(
      { "RAILS_ENV" => "test" },
      "bin/rails", "runner",
      "Rails.application.eager_load!; print $LOADED_FEATURES.grep(%r{/prawn[-/]}).size",
      chdir: Rails.root.to_s
    )
    expect(status).to be_success, out
    expect(out.lines.last.to_s.strip).to eq("0")
  end

  it "places the cartographer queue strictly below important and default in config/sidekiq.yml" do
    config = YAML.load_file(Rails.root.join("config/sidekiq.yml"))
    weights = config.fetch(:queues).to_h { |entry| entry.is_a?(Array) ? [entry[0].to_s, entry[1]] : [entry.to_s, 1] }

    expect(weights.keys).to include("important", "default", "cartographer")
    expect(weights["important"]).to be > weights["default"]
    expect(weights["default"]).to be > weights["cartographer"]
  end

  it "schedules Workers::Cartographer::PruneExports on the cartographer queue" do
    schedule = YAML.load_file(Rails.root.join("config/schedule.yml"))
    entry = schedule["cartographer_prune_exports"]

    expect(entry).to be_present
    expect(entry["class"]).to eq("Workers::Cartographer::PruneExports")
    expect(entry["queue"]).to eq("cartographer")
  end
end
