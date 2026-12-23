# frozen_string_literal: true

require "spec_helper"

describe "/api/v1/staff/cartographer/route_plans/:route_plan_id/routes", type: :request do
  let(:start_loc) { FactoryBot.create(:cartographer_location, name: "=Start", lat: 41.88, lng: -87.63) }
  let(:stop_loc) { FactoryBot.create(:cartographer_location, name: "Mid Stop", lat: 41.89, lng: -87.64) }
  let(:finish_loc) { FactoryBot.create(:cartographer_location, name: "Finish", lat: 41.90, lng: -87.65) }
  let(:plan) do
    p = FactoryBot.create(:cartographer_route_plan, start: start_loc, finish: finish_loc, num_stops: 1)
    p.locations << [start_loc, stop_loc, finish_loc]
    p
  end

  before do
    Cartographer::Leg.create!(start: start_loc, finish: finish_loc, distance: 1609.34)
    Cartographer::Leg.create!(start: start_loc, finish: stop_loc, distance: 1000.0)
    Cartographer::Leg.create!(start: stop_loc, finish: finish_loc, distance: 1000.0)
    api_login(FactoryBot.create(:cartographer_user))
  end

  it "creates custom 1-leg and multi-leg routes, rejects duplicates, and exposes map_image_url" do
    post "/api/v1/staff/cartographer/route_plans/#{plan.id}/routes",
         params: { route: { name: "Direct", location_ids: [] } }, as: :json
    expect(response).to have_http_status(:created), response.body
    direct_id = response.parsed_body["id"]
    expect(response.parsed_body["custom"]).to be(true)
    expect(response.parsed_body["selected"]).to be(false)
    expect(response.parsed_body["map_image_url"]).to include("/routes/#{direct_id}/map_image")

    post "/api/v1/staff/cartographer/route_plans/#{plan.id}/routes",
         params: { route: { name: "Dup", location_ids: [] } }, as: :json
    expect(response).to have_http_status(:unprocessable_entity), response.body
    expect(response.parsed_body["code"]).to eq("duplicate_route")

    post "/api/v1/staff/cartographer/route_plans/#{plan.id}/routes",
         params: { route: { name: "=Two Legs", location_ids: [stop_loc.id], selected: true } }, as: :json
    expect(response).to have_http_status(:created), response.body
    two_leg_id = response.parsed_body["id"]
    expect(response.parsed_body["selected"]).to be(true)

    get "/api/v1/staff/cartographer/route_plans/#{plan.id}/routes/export_csv"
    expect(response).to have_http_status(:ok)
    rows = CSV.parse(response.body)
    expect(rows.size).to eq(3)
    expect(rows[0]).to include("Leg 2 Distance", "Finish")
    expect(rows.pluck(1)).to include("'=Two Legs")

    post "/api/v1/staff/cartographer/route_plans/#{plan.id}/routes/export_csv",
         params: { ids: [two_leg_id] }, as: :json
    expect(response).to have_http_status(:ok)
    expect(response.content_type).to include("text/csv")
    filtered_rows = CSV.parse(response.body)
    expect(filtered_rows.size).to eq(2)
    expect(filtered_rows.pluck(1)).to eq(["Name", "'=Two Legs"])

    post "/api/v1/staff/cartographer/route_plans/#{plan.id}/routes/bulk_select",
         params: { ids: [two_leg_id] }, as: :json
    expect(response).to have_http_status(:ok)
    expect(Cartographer::Route.find(two_leg_id).selected).to be(true)
    expect(Cartographer::Route.find(direct_id).selected).to be(false)

    delete "/api/v1/staff/cartographer/route_plans/#{plan.id}/routes/bulk_destroy",
           params: { ids: [direct_id] }, as: :json
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body["deleted_count"]).to eq(1)
  end

  it "exposes geocoded and image urls on leg stops without querying location images" do
    post "/api/v1/staff/cartographer/route_plans/#{plan.id}/routes",
         params: { route: { name: "Direct", location_ids: [] } }, as: :json
    route_id = response.parsed_body["id"]

    sql = []
    callback = ->(_n, _s, _f, _i, payload) { sql << payload[:sql] }
    ActiveSupport::Notifications.subscribed(callback, "sql.active_record") do
      get "/api/v1/staff/cartographer/route_plans/#{plan.id}/routes/#{route_id}"
    end

    expect(response).to have_http_status(:ok)
    leg = response.parsed_body["legs"].first
    version = start_loc.reload.updated_at.to_i
    expect(leg["start"]).to include(
      "geocoded" => true,
      "map_image_url" => "/api/v1/staff/cartographer/locations/#{start_loc.id}/map_image?v=#{version}",
      "street_view_image_url" => "/api/v1/staff/cartographer/locations/#{start_loc.id}/street_view_image?v=#{version}"
    )
    expect(leg["finish"]).to include("geocoded" => true)
    expect(leg["finish"]["map_image_url"]).to include("/locations/#{finish_loc.id}/map_image")
    expect(sql.grep(/cartographer_location_images/)).to be_empty
  end

  it "streams map_image with nosniff headers via RouteMapFetcher" do
    post "/api/v1/staff/cartographer/route_plans/#{plan.id}/routes",
         params: { route: { name: "Direct", location_ids: [] } }, as: :json
    expect(response).to have_http_status(:created), response.body
    route_id = response.parsed_body["id"]

    allow(Cartographer::RouteMapFetcher).to receive(:call).and_return(
      Cartographer::RouteMapFetcher::Result.new(data: "png-bytes".b, content_type: "image/png", cached: true)
    )

    get "/api/v1/staff/cartographer/route_plans/#{plan.id}/routes/#{route_id}/map_image"
    expect(response).to have_http_status(:ok)
    expect(response.headers["X-Content-Type-Options"]).to eq("nosniff")
    expect(response.content_type).to eq("image/png")
    expect(response.body).to eq("png-bytes")
  end

  it "loads GET /routes in constant SQL query count regardless of route count" do
    count_sql = lambda do |&block|
      count = 0
      callback = lambda do |_name, _start, _finish, _id, payload|
        next if payload[:name] == "SCHEMA" || payload[:sql].match?(/\A\s*(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)/i)

        count += 1
      end
      ActiveSupport::Notifications.subscribed(callback, "sql.active_record", &block)
      count
    end

    extra_a = FactoryBot.create(:cartographer_location, lat: 41.885, lng: -87.635)
    extra_b = FactoryBot.create(:cartographer_location, lat: 41.895, lng: -87.645)
    extra_c = FactoryBot.create(:cartographer_location, lat: 41.892, lng: -87.638)
    plan.locations << [extra_a, extra_b, extra_c]

    make_route = lambda do |name, mid|
      l1 = Cartographer::Leg.find_or_create_by!(start: start_loc, finish: mid) { |l| l.distance = 900.0 }
      l2 = Cartographer::Leg.find_or_create_by!(start: mid, finish: finish_loc) { |l| l.distance = 900.0 }
      route = plan.routes.build(custom: true, name: name, complete: true)
      route.legs_routes.build(leg: l1, position: 1)
      route.legs_routes.build(leg: l2, position: 2)
      route.save!
    end

    make_route.call("Route 1", stop_loc)
    one_route_queries = count_sql.call { get "/api/v1/staff/cartographer/route_plans/#{plan.id}/routes" }
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body["routes"].size).to eq(1)

    make_route.call("Route 2", extra_a)
    make_route.call("Route 3", extra_b)
    make_route.call("Route 4", extra_c)
    four_route_queries = count_sql.call { get "/api/v1/staff/cartographer/route_plans/#{plan.id}/routes" }
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body["routes"].size).to eq(4)
    expect(four_route_queries).to eq(one_route_queries)
  end

  describe "DELETE destroy re-ranking" do
    def generated_route(name, mid)
      first = Cartographer::Leg.find_or_create_by!(start: start_loc, finish: mid) { |l| l.distance = 1000.0 }
      second = Cartographer::Leg.find_or_create_by!(start: mid, finish: finish_loc) { |l| l.distance = 1000.0 }
      route = plan.routes.build(custom: false, name: name, complete: true)
      route.legs_routes.build(leg: first, position: 1)
      route.legs_routes.build(leg: second, position: 2)
      route.save!
      route
    end

    let(:other_stop) { FactoryBot.create(:cartographer_location, name: "Other Stop", lat: 41.895, lng: -87.645) }
    let!(:route_one) { generated_route("One", stop_loc) }
    let!(:route_two) do
      plan.locations << other_stop
      generated_route("Two", other_stop)
    end

    before do
      Cartographer::RouteRanker.call(plan)
      allow(Cartographer::RouteRanker).to receive(:call).and_call_original
    end

    it "re-ranks the remaining generated routes after deleting a generated route" do
      expect(route_one.reload.rarity_score).to eq(50.0)

      delete "/api/v1/staff/cartographer/route_plans/#{plan.id}/routes/#{route_two.id}"

      expect(response).to have_http_status(:no_content)
      expect(Cartographer::RouteRanker).to have_received(:call).with(plan)
      expect(route_one.reload.rarity_score).to eq(0.0)
    end

    it "does not re-rank after deleting a custom route or the last generated route" do
      route_two.update!(custom: true)
      delete "/api/v1/staff/cartographer/route_plans/#{plan.id}/routes/#{route_two.id}"
      expect(response).to have_http_status(:no_content)

      delete "/api/v1/staff/cartographer/route_plans/#{plan.id}/routes/#{route_one.id}"
      expect(response).to have_http_status(:no_content)

      expect(Cartographer::RouteRanker).not_to have_received(:call)
    end
  end

  describe "DELETE bulk_destroy re-ranking" do
    def generated_route(name, mid)
      first = Cartographer::Leg.find_or_create_by!(start: start_loc, finish: mid) { |l| l.distance = 1000.0 }
      second = Cartographer::Leg.find_or_create_by!(start: mid, finish: finish_loc) { |l| l.distance = 1000.0 }
      route = plan.routes.build(custom: false, name: name, complete: true)
      route.legs_routes.build(leg: first, position: 1)
      route.legs_routes.build(leg: second, position: 2)
      route.save!
      route
    end

    let(:other_stop) { FactoryBot.create(:cartographer_location, name: "Other Stop", lat: 41.895, lng: -87.645) }
    let!(:route_one) { generated_route("One", stop_loc) }
    let!(:route_two) do
      plan.locations << other_stop
      generated_route("Two", other_stop)
    end
    let(:path) { "/api/v1/staff/cartographer/route_plans/#{plan.id}/routes/bulk_destroy" }

    before do
      Cartographer::RouteRanker.call(plan)
      allow(Cartographer::RouteRanker).to receive(:call).and_call_original
    end

    it "re-ranks the remaining generated routes after a partial delete" do
      expect(route_one.reload.rarity_score).to eq(50.0)

      delete path, params: { ids: [route_two.id] }, as: :json

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body["deleted_count"]).to eq(1)
      expect(Cartographer::RouteRanker).to have_received(:call).with(plan)
      expect(route_one.reload.rarity_score).to eq(0.0)
    end

    it "does not re-rank after deleting everything or nothing" do
      delete path, params: { ids: [0] }, as: :json
      expect(response.parsed_body["deleted_count"]).to eq(0)

      delete path, params: { all: true }, as: :json
      expect(response.parsed_body["deleted_count"]).to eq(2)

      expect(Cartographer::RouteRanker).not_to have_received(:call)
    end

    it "does not re-rank when only custom routes remain" do
      route_one.update!(custom: true)

      delete path, params: { ids: [route_two.id] }, as: :json

      expect(response).to have_http_status(:ok)
      expect(Cartographer::RouteRanker).not_to have_received(:call)
    end
  end
end
