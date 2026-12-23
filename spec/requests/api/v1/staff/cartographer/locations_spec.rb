# frozen_string_literal: true

require "google_maps_service"
require "spec_helper"

describe "/api/v1/staff/cartographer/locations", type: :request do
  # No geocoder unless an example sets one up, whatever the developer's .env says.
  around do |example|
    original_key = ENV.fetch("GOOGLE_API_KEY", nil)
    original_mock = ENV.fetch("MOCK_MAP", nil)
    ENV.delete("GOOGLE_API_KEY")
    ENV.delete("MOCK_MAP")
    Cartographer::GoogleApiClient.reset!
    example.run
  ensure
    ENV["GOOGLE_API_KEY"] = original_key
    ENV["MOCK_MAP"] = original_mock
    Cartographer::GoogleApiClient.reset!
  end

  before { api_login(FactoryBot.create(:cartographer_user)) }

  let(:cobra_params) do
    {
      location: {
        name: "Cobra Lounge", street_address: "235 N Ashland Ave", city: "Chicago",
        state: "IL", zip: "60607", country: "USA", max_capacity: 400, ideal_capacity: 250
      }
    }
  end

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

  describe "auto-geocoding" do
    def stub_web_geocode(lat:, lng:)
      client = instance_double(GoogleMapsService::Client)
      allow(Cartographer::GoogleApiClient).to receive(:web_client).and_return(client)
      allow(client).to receive(:geocode).and_return([{ geometry: { location: { lat: lat, lng: lng } } }])
      client
    end

    it "geocodes a complete address on create with mock coordinates under MOCK_MAP" do
      ENV["MOCK_MAP"] = "1"
      allow(Cartographer::GoogleApiClient).to receive(:web_client)

      post "/api/v1/staff/cartographer/locations", params: cobra_params

      expect(response).to have_http_status(:created)
      lat, lng = Cartographer::GeocodeSearch.mock_coordinates("cobra lounge:235 n ashland ave chicago il 60607")
      expect(response.parsed_body).to include("lat" => lat, "lng" => lng, "geocoded" => true)
      expect(Cartographer::Location.find(response.parsed_body["id"])).to have_attributes(lat: lat, lng: lng)
      expect(Cartographer::GoogleApiClient).not_to have_received(:web_client)
    end

    it "geocodes through the web client on create and on an address-only update" do
      client = stub_web_geocode(lat: 41.8863, lng: -87.6668)

      post "/api/v1/staff/cartographer/locations", params: cobra_params
      expect(response).to have_http_status(:created)
      expect(response.parsed_body).to include("lat" => 41.8863, "lng" => -87.6668, "geocoded" => true)
      expect(client).to have_received(:geocode).with("235 N Ashland Ave Chicago IL 60607")

      loc = Cartographer::Location.find(response.parsed_body["id"])
      image = FactoryBot.create(:cartographer_location_image, location: loc)
      other = FactoryBot.create(:cartographer_location)
      unused_leg = Cartographer::Leg.create!(start: loc, finish: other, distance: 1200)
      allow(client).to receive(:geocode).and_return([{ geometry: { location: { lat: 41.9, lng: -87.7 } } }])

      patch "/api/v1/staff/cartographer/locations/#{loc.id}", params: { location: { street_address: "1 New St" } }

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to include("lat" => 41.9, "lng" => -87.7, "geocoded" => true)
      expect(Cartographer::LocationImage.exists?(image.id)).to be(false)
      expect(Cartographer::Leg.exists?(unused_leg.id)).to be(false)
    end

    it "geocodes an ungeocoded location on a non-address edit and drops its unused legs" do
      client = stub_web_geocode(lat: 41.8863, lng: -87.6668)
      loc = FactoryBot.create(:cartographer_location, lat: nil, lng: nil)
      unused_leg = Cartographer::Leg.create!(start: loc, finish: FactoryBot.create(:cartographer_location),
                                             distance: 1200)

      patch "/api/v1/staff/cartographer/locations/#{loc.id}", params: { location: { max_capacity: 50 } }

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to include("geocoded" => true, "max_capacity" => 50)
      expect(client).to have_received(:geocode).once
      expect(Cartographer::Leg.exists?(unused_leg.id)).to be(false)
    end

    it "does not geocode an invalid, incomplete or already geocoded location" do
      client = stub_web_geocode(lat: 41.8863, lng: -87.6668)

      post "/api/v1/staff/cartographer/locations", params: { location: cobra_params[:location].merge(name: "") }
      expect(response).to have_http_status(:unprocessable_entity)

      post "/api/v1/staff/cartographer/locations",
           params: { location: { name: "Coords Only", lat: 41.88, lng: -87.63, city: "Chicago",
                                 max_capacity: 10, ideal_capacity: 5 } }
      expect(response).to have_http_status(:created)

      post "/api/v1/staff/cartographer/locations",
           params: { location: cobra_params[:location].merge(name: "Pinned", lat: 41.5, lng: -87.5) }
      expect(response).to have_http_status(:created)
      expect(response.parsed_body).to include("lat" => 41.5, "lng" => -87.5)

      expect(client).not_to have_received(:geocode)
    end

    it "still saves without coordinates when the geocoder fails, logging a scrubbed error" do
      ENV["GOOGLE_API_KEY"] = "secret-test-key"
      client = instance_double(GoogleMapsService::Client)
      allow(Cartographer::GoogleApiClient).to receive(:web_client).and_return(client)
      allow(client).to receive(:geocode).and_raise(HTTPClient::TimeoutError, "timed out ?key=secret-test-key")

      log = capture_log { post "/api/v1/staff/cartographer/locations", params: cobra_params }

      expect(response).to have_http_status(:created)
      expect(response.parsed_body["geocoded"]).to be(false)
      expect(log).to include("Cartographer auto-geocode skipped", "HTTPClient::TimeoutError")
      expect(log).not_to include("secret-test-key")
    end

    it "still saves when no API key is configured" do
      post "/api/v1/staff/cartographer/locations", params: cobra_params

      expect(response).to have_http_status(:created)
      expect(response.parsed_body["geocoded"]).to be(false)
    end
  end

  describe "usage summary" do
    it "lists the route plans using a location and its leg count on show, not on index" do
      loc = FactoryBot.create(:cartographer_location)
      other = FactoryBot.create(:cartographer_location)
      Cartographer::Leg.create!(start: loc, finish: other, distance: 1000)
      race = FactoryBot.create(:race, name: "Race Usage")
      as_start = FactoryBot.create(:cartographer_route_plan, race: race, start: loc, name: "Start Plan")
      in_pool = FactoryBot.create(:cartographer_route_plan, :active, race: race, name: "Pool Plan")
      in_pool.locations << loc
      FactoryBot.create(:cartographer_route_plan, race: race, name: "Unrelated")

      get "/api/v1/staff/cartographer/locations/#{loc.id}"

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body["leg_count"]).to eq(2)
      expect(response.parsed_body["used_in_route_plans"]).to eq([
        { "id" => in_pool.id, "name" => "Pool Plan", "race_name" => "Race Usage", "active" => true },
        { "id" => as_start.id, "name" => "Start Plan", "race_name" => "Race Usage", "active" => false }
      ])

      patch "/api/v1/staff/cartographer/locations/#{other.id}", params: { location: { max_capacity: 10 } }
      expect(response.parsed_body).to include("used_in_route_plans" => [], "leg_count" => 2)

      get "/api/v1/staff/cartographer/locations"
      row = response.parsed_body["locations"].find { |l| l["id"] == loc.id }
      expect(row.keys).not_to include("used_in_route_plans", "leg_count")
    end
  end
end
