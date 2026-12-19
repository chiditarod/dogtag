# frozen_string_literal: true

require "spec_helper"

describe "/api/v1/staff/cartographer/locations", type: :request do
  before { api_login(FactoryBot.create(:cartographer_user)) }

  it "creates, reads, lists, updates, and deletes an unreferenced location" do
    post "/api/v1/staff/cartographer/locations", params: {
      location: {
        name: "Cobra Lounge", street_address: "235 N Ashland Ave", city: "Chicago",
        state: "IL", zip: "60607", country: "USA", max_capacity: 400, ideal_capacity: 250
      }
    }

    expect(response).to have_http_status(:created)
    loc_id = response.parsed_body["id"]
    expect(response.parsed_body).to include("name" => "Cobra Lounge", "zip" => "60607", "geocoded" => false)

    get "/api/v1/staff/cartographer/locations"
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body["locations"].pluck("id")).to include(loc_id)

    get "/api/v1/staff/cartographer/locations/#{loc_id}"
    expect(response).to have_http_status(:ok)

    patch "/api/v1/staff/cartographer/locations/#{loc_id}", params: {
      location: { lat: 41.8863, lng: -87.6668 }
    }
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body["geocoded"]).to be(true)

    delete "/api/v1/staff/cartographer/locations/#{loc_id}"
    expect(response).to have_http_status(:no_content)
    expect(Cartographer::Location.exists?(loc_id)).to be(false)
  end

  it "clears coordinates and deletes unused legs when address or coordinates change, keeping in-use legs" do
    loc = FactoryBot.create(:cartographer_location, street_address: "100 Old St", lat: 41.88, lng: -87.63)
    other = FactoryBot.create(:cartographer_location, lat: 41.89, lng: -87.64)
    finish = FactoryBot.create(:cartographer_location, lat: 41.90, lng: -87.65)
    unused_leg = Cartographer::Leg.create!(start: loc, finish: other, distance: 1200)
    used_leg = Cartographer::Leg.create!(start: loc, finish: finish, distance: 1500)
    plan = FactoryBot.create(:cartographer_route_plan, start: loc, finish: finish, num_stops: 0)
    plan.locations << [loc, finish]
    route = plan.routes.build(custom: true, complete: true)
    route.legs_routes.build(leg: used_leg, position: 1)
    route.save!

    patch "/api/v1/staff/cartographer/locations/#{loc.id}", params: { location: { street_address: "200 New St" } }
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body["lat"]).to be_nil
    expect(response.parsed_body["lng"]).to be_nil
    expect(response.parsed_body["geocoded"]).to be(false)
    expect(Cartographer::Leg.exists?(unused_leg.id)).to be(false)
    expect(Cartographer::Leg.exists?(used_leg.id)).to be(true)
  end

  it "deletes unused legs on destroy and returns 422 when location is referenced by a route plan" do
    post "/api/v1/staff/cartographer/locations", params: { location: { name: "" } }
    expect(response).to have_http_status(:unprocessable_entity)
    expect(response.parsed_body["errors"]["name"]).to be_present

    unused_leg = FactoryBot.create(:cartographer_leg)
    delete "/api/v1/staff/cartographer/locations/#{unused_leg.start_id}"
    expect(response).to have_http_status(:no_content)
    expect(Cartographer::Location.exists?(unused_leg.start_id)).to be(false)
    expect(Cartographer::Leg.exists?(unused_leg.id)).to be(false)

    plan = FactoryBot.create(:cartographer_route_plan)
    delete "/api/v1/staff/cartographer/locations/#{plan.start_id}"
    expect(response).to have_http_status(:unprocessable_entity)
    expect(response.parsed_body["code"]).to eq("in_use")
    expect(Cartographer::Location.exists?(plan.start_id)).to be(true)
  end
end
