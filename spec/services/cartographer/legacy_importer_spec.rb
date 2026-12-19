# frozen_string_literal: true

require "base64"
require "spec_helper"

describe Cartographer::LegacyImporter do
  let(:race) { FactoryBot.create(:race, name: "CHIditarod Import Test") }
  let(:png_bytes) { "\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01".b }
  let(:payload) do
    {
      "locations" => [
        {
          "id" => 1, "name" => "Start Bar", "max_capacity" => 100, "ideal_capacity" => 80,
          "street_address" => "100 Main St", "city" => "Chicago", "state" => "IL",
          "zip" => 60_647, "country" => "US", "lat" => 41.91, "lng" => -87.68
        },
        {
          "id" => 2, "name" => "Mid Bar", "max_capacity" => 60, "ideal_capacity" => 40,
          "street_address" => "200 Main St", "city" => "Chicago", "state" => "IL",
          "zip" => 60_622, "country" => "US", "lat" => 41.90, "lng" => -87.67
        },
        {
          "id" => 3, "name" => "Finish Bar", "max_capacity" => 120, "ideal_capacity" => 100,
          "street_address" => "300 Main St", "city" => "Chicago", "state" => "IL",
          "zip" => 60_612, "country" => "US", "lat" => 41.89, "lng" => -87.66
        }
      ],
      "legs" => [
        { "id" => 10, "start_name" => "Start Bar", "finish_name" => "Mid Bar", "distance" => 1200.0 },
        { "id" => 11, "start_name" => "Mid Bar", "finish_name" => "Start Bar", "distance" => 1200.0 },
        { "id" => 12, "start_name" => "Mid Bar", "finish_name" => "Finish Bar", "distance" => 1500.0 }
      ],
      "route_plans" => [
        {
          "name" => "Legacy Main Plan",
          "start_name" => "Start Bar",
          "finish_name" => "Finish Bar",
          "num_stops" => 1,
          "min_total_distance" => 1.0,
          "max_total_distance" => 5.0,
          "min_leg_distance" => 0.2,
          "max_leg_distance" => 3.0,
          "distance_unit" => "mi",
          "extra_timecards" => 4,
          "blank_checkin_cards" => 2,
          "checkin_card_content" => "Weigh everything",
          "location_names" => ["Mid Bar"],
          "logo" => {
            "filename" => "legacy.png",
            "content_type" => "image/png",
            "data_base64" => Base64.strict_encode64(png_bytes)
          },
          "routes" => [
            {
              "name" => "Main Complete Route",
              "notes" => "Good flow",
              "selected" => true,
              "rarity_score" => 0.8,
              "custom" => false,
              "complete" => true,
              "legs" => [
                { "position" => 1, "start_name" => "Start Bar", "finish_name" => "Mid Bar" },
                { "position" => 2, "start_name" => "Mid Bar", "finish_name" => "Finish Bar" }
              ]
            },
            {
              "name" => "Incomplete Draft",
              "complete" => false,
              "legs" => [{ "position" => 1, "start_name" => "Start Bar", "finish_name" => "Mid Bar" }]
            }
          ]
        }
      ],
      "teams" => [{ "name" => "Should Be Ignored", "dogtag_id" => 999 }]
    }
  end

  it "rolls back all writes on dry run while reporting exact created and skipped counts" do
    result = described_class.call(payload, target_race_id: race.id)

    expect(result.dry_run).to be(true)
    expect(result.created).to eq(
      locations: 3, legs: 3, route_plans: 1, logos: 1, routes: 1, incomplete_routes: 0
    )
    expect(result.skipped).to eq(
      locations: 0, legs: 0, route_plans: 0, logos: 0, routes: 0, incomplete_routes: 1
    )
    expect(Cartographer::Location.count).to eq(0)
    expect(Cartographer::Leg.count).to eq(0)
    expect(Cartographer::RoutePlan.count).to eq(0)
  end

  it "persists normalized records on apply: true, skips incomplete routes, ignores teams, and is idempotent" do
    first = described_class.call(payload, target_race_id: race.id, apply: true)

    expect(first.dry_run).to be(false)
    expect(first.created[:locations]).to eq(3)
    expect(first.created[:legs]).to eq(3)
    expect(first.skipped[:legs]).to eq(0)
    expect(first.created[:route_plans]).to eq(1)
    expect(first.created[:logos]).to eq(1)
    expect(first.created[:routes]).to eq(1)
    expect(first.skipped[:incomplete_routes]).to eq(1)

    expect(Cartographer::Location.find_by!(name: "Start Bar").zip).to eq("60647")
    plan = Cartographer::RoutePlan.find_by!(race: race, name: "Legacy Main Plan")
    expect(plan.active).to be(false)
    expect(plan.locations.pluck(:name)).to contain_exactly("Start Bar", "Mid Bar", "Finish Bar")
    expect(plan.logo.filename).to eq("legacy.png")
    expect(plan.routes.pluck(:name)).to eq(["Main Complete Route"])
    expect(Team.where(name: "Should Be Ignored")).to be_empty

    second = described_class.call(payload, target_race_id: race.id, apply: true)
    expect(second.created.values).to all(eq(0))
    expect(second.skipped).to eq(
      locations: 3, legs: 3, route_plans: 1, logos: 1, routes: 1, incomplete_routes: 1
    )
  end

  it "preserves asymmetric reverse leg distances when both directions are imported" do
    asymmetric_payload = {
      "locations" => [
        { "id" => 1, "name" => "One Way A", "lat" => 41.91, "lng" => -87.68 },
        { "id" => 2, "name" => "One Way B", "lat" => 41.90, "lng" => -87.67 }
      ],
      "legs" => [
        { "id" => 10, "start_name" => "One Way A", "finish_name" => "One Way B", "distance" => 1200.0 },
        { "id" => 11, "start_name" => "One Way B", "finish_name" => "One Way A", "distance" => 1850.0 }
      ]
    }

    result = described_class.call(asymmetric_payload, apply: true)
    loc_a = Cartographer::Location.find_by!(name: "One Way A")
    loc_b = Cartographer::Location.find_by!(name: "One Way B")

    expect(result.created[:legs]).to eq(2)
    expect(result.skipped[:legs]).to eq(0)
    expect(Cartographer::Leg.find_by!(start: loc_a, finish: loc_b).distance).to eq(1200.0)
    expect(Cartographer::Leg.find_by!(start: loc_b, finish: loc_a).distance).to eq(1850.0)
  end

  it "raises ArgumentError when route_plans are present without a valid target_race_id" do
    expect { described_class.call(payload, target_race_id: nil) }
      .to raise_error(ArgumentError, /target_race_id is required/)
    expect { described_class.call(payload, target_race_id: -1) }
      .to raise_error(ArgumentError, /not found/)
  end
end
