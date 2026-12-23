# frozen_string_literal: true

require "spec_helper"

describe "/api/v1/staff/cartographer/route_plans", type: :request do
  let(:cartographer) { FactoryBot.create(:cartographer_user) }
  let(:race) { FactoryBot.create(:race) }
  let(:start_loc) { FactoryBot.create(:cartographer_location) }
  let(:finish_loc) { FactoryBot.create(:cartographer_location) }

  before { api_login(cartographer) }

  it "creates, lists filtered by race_id, shows, updates, activates, duplicates, and deletes plans" do
    post "/api/v1/staff/cartographer/route_plans", params: {
      route_plan: {
        race_id: race.id, name: "Draft 1", num_stops: 1,
        min_total_distance: 1.0, max_total_distance: 5.0,
        min_leg_distance: 0.5, max_leg_distance: 3.0,
        start_id: start_loc.id, finish_id: finish_loc.id,
        distance_unit: "mi", location_ids: [start_loc.id, finish_loc.id]
      }
    }
    expect(response).to have_http_status(:created)
    plan_id = response.parsed_body["id"]
    expect(response.parsed_body["location_ids"]).to contain_exactly(start_loc.id, finish_loc.id)

    other_plan = FactoryBot.create(:cartographer_route_plan)
    get "/api/v1/staff/cartographer/route_plans", params: { race_id: race.id }
    expect(response.parsed_body["route_plans"].pluck("id")).to eq([plan_id])
    expect(response.parsed_body["route_plans"].pluck("id")).not_to include(other_plan.id)

    post "/api/v1/staff/cartographer/route_plans/#{plan_id}/activate"
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body["active"]).to be(true)

    post "/api/v1/staff/cartographer/route_plans/#{plan_id}/deactivate"
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body["active"]).to be(false)

    other_race = FactoryBot.create(:race)
    patch "/api/v1/staff/cartographer/route_plans/#{plan_id}", params: { route_plan: { race_id: other_race.id } }
    expect(response).to have_http_status(:unprocessable_entity)
    expect(response.parsed_body["code"]).to eq("race_id_immutable")

    patch "/api/v1/staff/cartographer/route_plans/#{plan_id}", params: { route_plan: { race_id: race.id } }
    expect(response).to have_http_status(:ok)

    plan = Cartographer::RoutePlan.find(plan_id)
    FactoryBot.create(:cartographer_route_plan_logo, route_plan: plan)
    route = FactoryBot.create(:cartographer_route, route_plan: plan)
    FactoryBot.create(:cartographer_team_assignment, route_plan: plan, route: route)

    patch "/api/v1/staff/cartographer/route_plans/#{plan_id}", params: { route_plan: { num_stops: 3 } }
    expect(response).to have_http_status(:unprocessable_entity)
    expect(response.parsed_body["code"]).to eq("plan_has_routes")

    post "/api/v1/staff/cartographer/route_plans/#{plan_id}/duplicate"
    expect(response).to have_http_status(:created)
    copy_id = response.parsed_body["id"]
    expect(response.parsed_body).to include("name" => "Copy of Draft 1", "active" => false, "has_logo" => true,
                                            "route_count" => 0)
    expect(Cartographer::TeamAssignment.where(route_plan_id: copy_id)).to be_empty

    post "/api/v1/staff/cartographer/route_plans/#{plan_id}/duplicate"
    expect(response.parsed_body["name"]).to eq("Copy of Draft 1 (2)")

    patch "/api/v1/staff/cartographer/route_plans/#{copy_id}", params: { route_plan: { name: "Draft 2" } }
    expect(response.parsed_body["name"]).to eq("Draft 2")

    delete "/api/v1/staff/cartographer/route_plans/#{copy_id}"
    expect(response).to have_http_status(:no_content)
  end

  it "uploads, serves with nosniff, rejects spoofed bytes, and deletes route plan logos" do
    plan = FactoryBot.create(:cartographer_route_plan, race: race)
    png_file = Tempfile.new(["logo", ".png"])
    png_file.binmode
    png_file.write("#{Cartographer::RoutePlanLogo::PNG_SIGNATURE}valid-png")
    png_file.rewind
    upload = Rack::Test::UploadedFile.new(png_file.path, "image/png", true, original_filename: "logo.png")

    put "/api/v1/staff/cartographer/route_plans/#{plan.id}/logo", params: { logo: upload }
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body["has_logo"]).to be(true)

    get "/api/v1/staff/cartographer/route_plans/#{plan.id}/logo"
    expect(response).to have_http_status(:ok)
    expect(response.headers["X-Content-Type-Options"]).to eq("nosniff")
    expect(response.content_type).to eq("image/png")

    spoof_file = Tempfile.new(["bad", ".png"])
    spoof_file.write("not-a-png")
    spoof_file.rewind
    bad_upload = Rack::Test::UploadedFile.new(spoof_file.path, "image/png", true, original_filename: "bad.png")
    put "/api/v1/staff/cartographer/route_plans/#{plan.id}/logo", params: { logo: bad_upload }
    expect(response).to have_http_status(:unprocessable_entity)

    delete "/api/v1/staff/cartographer/route_plans/#{plan.id}/logo"
    expect(response).to have_http_status(:no_content)
  ensure
    png_file&.close!
    spoof_file&.close!
  end

  describe "readiness on create" do
    def create_plan(name, target_race = race)
      post "/api/v1/staff/cartographer/route_plans", params: {
        route_plan: {
          race_id: target_race.id, name: name, num_stops: 1,
          min_total_distance: 1.0, max_total_distance: 5.0,
          min_leg_distance: 0.5, max_leg_distance: 3.0,
          start_id: start_loc.id, finish_id: finish_loc.id, distance_unit: "mi"
        }
      }
      expect(response).to have_http_status(:created)
      response.parsed_body
    end

    it "activates the first plan of a race only, and duplicates start inactive" do
      first = create_plan("First")
      expect(first["active"]).to be(true)

      second = create_plan("Second")
      expect(second["active"]).to be(false)

      other_race_plan = create_plan("Elsewhere", FactoryBot.create(:race))
      expect(other_race_plan["active"]).to be(true)

      post "/api/v1/staff/cartographer/route_plans/#{first["id"]}/duplicate"
      expect(response.parsed_body["active"]).to be(false)

      expect(Cartographer::RoutePlan.where(race_id: race.id, active: true).pluck(:id)).to eq([first["id"]])
    end

    it "leaves a new plan inactive when the race already has an active plan" do
      existing = FactoryBot.create(:cartographer_route_plan, :active, race: race)

      expect(create_plan("Later")["active"]).to be(false)
      expect(existing.reload.active).to be(true)
    end
  end

  it "exposes assigned team counts and location capacities" do
    big = FactoryBot.create(:cartographer_location, max_capacity: 300, ideal_capacity: 120)
    plan = FactoryBot.create(:cartographer_route_plan, race: race, start: big, finish: finish_loc)
    plan.locations << big
    route = FactoryBot.create(:cartographer_route, route_plan: plan, complete: true)
    FactoryBot.create_list(:cartographer_team_assignment, 2, route_plan: plan, route: route)
    empty_plan = FactoryBot.create(:cartographer_route_plan, race: race)

    get "/api/v1/staff/cartographer/route_plans", params: { race_id: race.id }
    counts = response.parsed_body["route_plans"].to_h { |row| [row["id"], row["assigned_team_count"]] }
    expect(counts).to eq(plan.id => 2, empty_plan.id => 0)

    get "/api/v1/staff/cartographer/route_plans/#{plan.id}"
    expect(response.parsed_body["assigned_team_count"]).to eq(2)
    expect(response.parsed_body["locations"].find { |l| l["id"] == big.id })
      .to include("max_capacity" => 300, "ideal_capacity" => 120)
  end
end
