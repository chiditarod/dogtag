# frozen_string_literal: true

require "spec_helper"

describe "GET /api/v1/staff/cartographer/geocode_search", type: :request do
  before { api_login(FactoryBot.create(:cartographer_user)) }

  it "returns 400 when query is blank" do
    get "/api/v1/staff/cartographer/geocode_search", params: { query: "  " }

    expect(response).to have_http_status(:bad_request)
  end

  it "returns search results, 503 for missing key, and 502 for upstream failures" do
    allow(Cartographer::GeocodeSearch).to receive(:call).with("Cobra").and_return([
      { formatted_address: "235 N Ashland", name: "Cobra", street_address: "235 N Ashland",
        city: "Chicago", state: "IL", zip: "60607", country: "US", lat: 41.88, lng: -87.66 }
    ])
    get "/api/v1/staff/cartographer/geocode_search", params: { query: "Cobra" }
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body["results"].first["zip"]).to eq("60607")

    allow(Cartographer::GeocodeSearch).to receive(:call)
      .and_raise(Cartographer::GoogleApiClient::MissingApiKeyError, "missing")
    get "/api/v1/staff/cartographer/geocode_search", params: { query: "Cobra" }
    expect(response).to have_http_status(:service_unavailable)
    expect(response.parsed_body["code"]).to eq("missing_api_key")

    allow(Cartographer::GeocodeSearch).to receive(:call)
      .and_raise(Cartographer::GeocodeSearch::Error, "upstream [FILTERED]")
    get "/api/v1/staff/cartographer/geocode_search", params: { query: "Cobra" }
    expect(response).to have_http_status(:bad_gateway)
    expect(response.parsed_body["code"]).to eq("geocode_failed")
  end
end
