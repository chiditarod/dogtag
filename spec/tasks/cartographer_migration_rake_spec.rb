# frozen_string_literal: true

require "prism"
require "rake"
require "stringio"
require "tempfile"
require "spec_helper"

describe "cartographer migration rake tasks" do
  before(:all) do
    Rails.application.load_tasks unless Rake::Task.task_defined?("cartographer:import")
  end

  before do
    Rake::Task["cartographer:import"].reenable
    Rake::Task["cartographer:export_standalone_script"].reenable
  end

  describe "cartographer:import" do
    let(:race) { FactoryBot.create(:race) }
    let(:dump) do
      {
        "locations" => [
          { "id" => 1, "name" => "Rake Start", "lat" => 41.91, "lng" => -87.68 },
          { "id" => 2, "name" => "Rake Finish", "lat" => 41.90, "lng" => -87.67 }
        ],
        "legs" => [
          { "id" => 10, "start_name" => "Rake Start", "finish_name" => "Rake Finish", "distance" => 900.0 }
        ],
        "route_plans" => [
          {
            "name" => "Rake Plan",
            "start_name" => "Rake Start",
            "finish_name" => "Rake Finish",
            "num_stops" => 0,
            "routes" => []
          }
        ]
      }
    end

    def with_env(overrides)
      previous = overrides.to_h { |k, _| [k, ENV.fetch(k, nil)] }
      overrides.each { |k, v| v.nil? ? ENV.delete(k) : ENV[k] = v }
      yield
    ensure
      previous.each { |k, v| v.nil? ? ENV.delete(k) : ENV[k] = v }
    end

    it "rolls back writes in dry-run mode and persists when APPLY=1" do
      Tempfile.create(["cartographer_export", ".json"]) do |file|
        file.write(JSON.generate(dump))
        file.flush

        with_env("RACE_ID" => race.id.to_s, "APPLY" => nil) do
          expect { Rake::Task["cartographer:import"].invoke(file.path) }
            .to output(/DRY RUN.*locations=2/m).to_stdout
        end
        expect(Cartographer::Location.where(name: ["Rake Start", "Rake Finish"]).count).to eq(0)

        Rake::Task["cartographer:import"].reenable
        with_env("RACE_ID" => race.id.to_s, "APPLY" => "1") do
          expect { Rake::Task["cartographer:import"].invoke(file.path) }
            .to output(/APPLIED.*route_plans=1/m).to_stdout
        end
        expect(Cartographer::Location.where(name: ["Rake Start", "Rake Finish"]).count).to eq(2)
        expect(Cartographer::RoutePlan.exists?(race: race, name: "Rake Plan")).to be(true)
      end
    end

    it "reads JSON from stdin when json_path is '-'" do
      previous_stdin = $stdin
      $stdin = StringIO.new(JSON.generate(dump))
      begin
        with_env("RACE_ID" => race.id.to_s, "APPLY" => nil) do
          expect { Rake::Task["cartographer:import"].invoke("-") }
            .to output(/DRY RUN.*locations=2/m).to_stdout
        end
      ensure
        $stdin = previous_stdin
      end
      expect(Cartographer::Location.where(name: ["Rake Start", "Rake Finish"]).count).to eq(0)
    end
  end

  describe "cartographer:export_standalone_script" do
    it "prints syntactically valid Ruby that omits teams" do
      captured = StringIO.new
      previous = $stdout
      $stdout = captured
      begin
        Rake::Task["cartographer:export_standalone_script"].invoke
      ensure
        $stdout = previous
      end
      output = captured.string

      parsed = Prism.parse(output)
      expect(parsed.errors).to be_empty
      expect(output).to include("locations: locations")
      expect(output).to include("route_plans: route_plans")
      expect(output).not_to include("teams:")
    end
  end
end
