# frozen_string_literal: true

require "spec_helper"
require "csv"

describe "API v1 staff cartographer team assignments", type: :request do
  let(:cartographer) { FactoryBot.create(:cartographer_user) }
  let(:admin) { FactoryBot.create(:admin_user) }
  let(:race) { FactoryBot.create(:race) }
  let(:plan) { FactoryBot.create(:cartographer_route_plan, race: race) }
  let(:other_plan) { FactoryBot.create(:cartographer_route_plan, race: race) }
  let(:other_race) { FactoryBot.create(:race) }
  let!(:route_a) do
    FactoryBot.create(:cartographer_route, route_plan: plan, name: "Alpha", complete: true, selected: true)
  end
  let!(:route_b) do
    FactoryBot.create(:cartographer_route, route_plan: plan, name: "Beta", complete: true, selected: false)
  end
  let!(:incomplete_route) { FactoryBot.create(:cartographer_route, route_plan: plan, name: "Draft", complete: false) }
  let!(:other_plan_route) do
    FactoryBot.create(:cartographer_route, route_plan: other_plan, name: "Foreign", complete: true)
  end

  let!(:finalized_a) do
    FactoryBot.create(:team, race: race, name: "The Alpha Dogs", finalized: true, assigned_team_number: 5,
                             bib_number: nil)
  end
  let!(:finalized_b) do
    FactoryBot.create(:team, race: race, name: "=SUM(A1:A2)", finalized: true, assigned_team_number: 2, bib_number: 1)
  end
  let!(:finalized_nil) do
    FactoryBot.create(:team, race: race, name: "No Number", finalized: true, assigned_team_number: nil, bib_number: nil)
  end
  let!(:unfinalized_team) do
    FactoryBot.create(:team, race: race, name: "Pending Crew", finalized: nil, assigned_team_number: nil,
                             bib_number: nil)
  end
  let!(:other_race_team) do
    FactoryBot.create(:team, race: other_race, name: "Other Race Team", finalized: true)
  end

  let(:base_path) { "/api/v1/staff/cartographer/route_plans/#{plan.id}/team_assignments" }

  describe "authorization" do
    it "returns 401 when logged out" do
      get base_path
      expect(response).to have_http_status(:unauthorized)
    end

    %i[user operator_user refunder_user].each do |factory|
      it "returns 403 for #{factory}" do
        api_login(FactoryBot.create(factory))
        get base_path
        expect(response).to have_http_status(:forbidden)
      end
    end

    it "allows admin and cartographer" do
      api_login(admin)
      get base_path
      expect(response).to have_http_status(:ok)

      api_login(cartographer)
      get base_path
      expect(response).to have_http_status(:ok)
    end
  end

  describe "GET index" do
    before do
      FactoryBot.create(:cartographer_team_assignment, route_plan: plan, team: finalized_a, route: route_a)
      FactoryBot.create(:cartographer_team_assignment, route_plan: plan, team: unfinalized_team, route: route_b)
      api_login(cartographer)
    end

    it "returns finalized teams by default with nil-safe sorting, drift counts, and zero PII" do
      get base_path
      expect(response).to have_http_status(:ok)

      expect(json["summary"]).to eq(
        "total_teams" => 4,
        "finalized_teams" => 3,
        "unfinalized_teams" => 1,
        "assigned_teams" => 2,
        "unassigned_finalized_teams" => 2,
        "assigned_unfinalized_teams" => 1,
        "rookie_teams" => 0,
        "split_buddy_teams" => 0
      )

      expect(json["teams"].pluck("id")).to eq([finalized_b.id, finalized_a.id, finalized_nil.id])
      expect(json["teams"].first).to include("display_number" => 1, "bib_number" => 1, "assigned_team_number" => 2)
      expect(json["teams"].second).to include(
        "library_name" => "Alpha Dogs, The",
        "route_id" => route_a.id,
        "route_name" => "Alpha"
      )

      forbidden_keys = %w[people captain email phone user account_holder jsonform]
      json["teams"].each do |team_payload|
        expect(team_payload.keys & forbidden_keys).to eq([])
      end

      expect(json["routes"].pluck("id")).to eq([route_a.id, route_b.id])
      expect(json["routes"].pluck("id")).not_to include(incomplete_route.id)
    end

    it "includes unfinalized teams when include_unfinalized=true" do
      get base_path, params: { include_unfinalized: "true" }
      expect(response).to have_http_status(:ok)
      expect(json["teams"].pluck("id")).to include(unfinalized_team.id)
    end
  end

  describe "PUT upsert and DELETE destroy" do
    before { api_login(cartographer) }

    it "assigns, reassigns, unassigns via blank route_id, and deletes" do
      put "#{base_path}/#{finalized_a.id}", as: :json, params: { route_id: route_a.id }
      expect(response).to have_http_status(:ok)
      expect(json["team"]).to include("id" => finalized_a.id, "route_id" => route_a.id, "route_name" => "Alpha")

      put "#{base_path}/#{finalized_a.id}", as: :json, params: { route_id: route_b.id }
      expect(response).to have_http_status(:ok)
      expect(json["team"]).to include("route_id" => route_b.id, "route_name" => "Beta")

      put "#{base_path}/#{finalized_a.id}", as: :json, params: { route_id: nil }
      expect(response).to have_http_status(:ok)
      expect(json["team"]).to include("route_id" => nil, "route_name" => nil)

      put "#{base_path}/#{finalized_a.id}", as: :json, params: { route_id: route_a.id }
      delete "#{base_path}/#{finalized_a.id}"
      expect(response).to have_http_status(:no_content)
      expect(plan.team_assignments.exists?(team_id: finalized_a.id)).to be(false)
    end

    it "returns 404 for cross-race team and 422 for cross-plan route" do
      put "#{base_path}/#{other_race_team.id}", as: :json, params: { route_id: route_a.id }
      expect(response).to have_http_status(:not_found)

      put "#{base_path}/#{finalized_a.id}", as: :json, params: { route_id: other_plan_route.id }
      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["code"]).to eq("invalid_route")

      put "#{base_path}/#{finalized_a.id}", as: :json, params: { route_id: incomplete_route.id }
      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["code"]).to eq("invalid_route")
    end
  end

  describe "POST bulk and DELETE clear" do
    before do
      FactoryBot.create(:cartographer_team_assignment, route_plan: plan, team: finalized_a, route: route_a)
      FactoryBot.create(:cartographer_team_assignment, route_plan: other_plan, team: finalized_a,
                                                       route: other_plan_route)
      api_login(cartographer)
    end

    it "upserts additively by default and replaces when replace=true" do
      post "#{base_path}/bulk", as: :json, params: {
        assignments: [{ team_id: finalized_b.id, route_id: route_b.id }]
      }
      expect(response).to have_http_status(:ok)
      expect(json).to eq("updated_count" => 1, "assigned_teams" => 2)
      expect(plan.team_assignments.exists?(team_id: finalized_a.id)).to be(true)

      post "#{base_path}/bulk", as: :json, params: {
        replace: true,
        assignments: [{ team_id: finalized_b.id, route_id: route_a.id }]
      }
      expect(response).to have_http_status(:ok)
      expect(json).to eq("updated_count" => 1, "assigned_teams" => 1)
      expect(plan.team_assignments.exists?(team_id: finalized_a.id)).to be(false)
    end

    it "rejects invalid payloads and invalid references without mutating existing rows" do
      post "#{base_path}/bulk", as: :json, params: { assignments: "nope" }
      expect(response).to have_http_status(:bad_request)

      post "#{base_path}/bulk", as: :json, params: {
        replace: true,
        assignments: [{ team_id: other_race_team.id, route_id: route_a.id }]
      }
      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["code"]).to eq("invalid_team")
      expect(plan.team_assignments.count).to eq(1)

      post "#{base_path}/bulk", as: :json, params: {
        replace: true,
        assignments: [{ team_id: finalized_b.id, route_id: other_plan_route.id }]
      }
      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["code"]).to eq("invalid_route")
      expect(plan.team_assignments.count).to eq(1)
    end

    it "clears assignments only for the target plan" do
      delete "#{base_path}/clear"
      expect(response).to have_http_status(:ok)
      expect(json["deleted_count"]).to eq(1)
      expect(plan.team_assignments.count).to eq(0)
      expect(other_plan.team_assignments.count).to eq(1)
    end
  end

  describe "GET export_csv" do
    before do
      formula_route = FactoryBot.create(:cartographer_route, route_plan: plan, name: "=HYPERLINK(1)", complete: true)
      FactoryBot.create(:cartographer_team_assignment, route_plan: plan, team: finalized_b, route: formula_route)
      FactoryBot.create(:cartographer_team_assignment, route_plan: plan, team: unfinalized_team, route: route_a)
      api_login(cartographer)
    end

    it "exports formula-safe CSV without PII and respects include_unfinalized" do
      get "#{base_path}/export_csv"
      expect(response).to have_http_status(:ok)
      rows = CSV.parse(response.body)
      expect(rows.first).to eq(
        %w[team_id assigned_team_number bib_number display_number name finalized route_id route_name]
      )
      expect(rows.size).to eq(4) # header + 3 finalized teams
      first_data = rows[1]
      expect(first_data[4]).to eq("'=SUM(A1:A2)")
      expect(first_data[7]).to eq("'=HYPERLINK(1)")

      get "#{base_path}/export_csv", params: { include_unfinalized: "true" }
      expect(CSV.parse(response.body).size).to eq(5)
    end
  end

  describe "Tier 2 board intelligence and auto_assign" do
    let(:filtered_race) do
      FactoryBot.create(:race, filter_field: "cart_theme, extra_tag", jsonform: {
        schema: {
          type: "object",
          properties: {
            cart_theme: { type: "string" },
            extra_tag: { type: "string" },
            secret_note: { type: "string" }
          }
        }
      }.to_json)
    end
    let(:filtered_plan) { FactoryBot.create(:cartographer_route_plan, race: filtered_race) }
    let!(:sel_a) do
      FactoryBot.create(:cartographer_route, route_plan: filtered_plan, name: "Loop A", complete: true, selected: true)
    end
    let!(:sel_b) do
      FactoryBot.create(:cartographer_route, route_plan: filtered_plan, name: "Loop B",
                                             complete: true, selected: true, custom: true)
    end
    let!(:t1) do
      FactoryBot.create(:team, race: filtered_race, name: "One", finalized: true, new_team: true,
                               other_buddies: "The Unlisted",
                               jsonform: { cart_theme: "Space", extra_tag: "Art", secret_note: "PRIVATE" }.to_json)
    end
    let!(:t2) { FactoryBot.create(:team, race: filtered_race, name: "Two", finalized: true, new_team: false) }
    let!(:t3) { FactoryBot.create(:team, race: filtered_race, name: "Three", finalized: true, new_team: false) }

    before do
      FactoryBot.create(:team_buddy, team: t1, buddy_team: t2)
      FactoryBot.create(:team_buddy, team: t2, buddy_team: t1)
      FactoryBot.create(:team_buddy, team: t1, buddy_team: t3)
      FactoryBot.create(:cartographer_team_assignment, route_plan: filtered_plan, team: t1, route: sel_a)
      FactoryBot.create(:cartographer_team_assignment, route_plan: filtered_plan, team: t2, route: sel_b)
      api_login(cartographer)
    end

    it "exposes mutual/one-way buddies, other_buddies, split flags, rookies, and whitelisted filter_values only" do
      get "/api/v1/staff/cartographer/route_plans/#{filtered_plan.id}/team_assignments"
      expect(response).to have_http_status(:ok)
      expect(json["filter_fields"]).to eq(%w[cart_theme extra_tag])
      expect(json["summary"]).to include("rookie_teams" => 1, "split_buddy_teams" => 2)

      by_id = json["teams"].index_by { |row| row["id"] }
      expect(by_id[t1.id]["buddies"]).to eq([
        { "team_id" => t3.id, "name" => "Three", "mutual" => false },
        { "team_id" => t2.id, "name" => "Two", "mutual" => true }
      ])
      expect(by_id[t1.id]["other_buddies"]).to eq("The Unlisted")
      expect(by_id[t1.id]["split_buddy_ids"]).to eq([t2.id])
      expect(by_id[t3.id]["split_buddy_ids"]).to eq([])
      expect(by_id[t1.id]["filter_values"]).to eq("cart_theme" => "Space", "extra_tag" => "Art")
      expect(by_id[t1.id]).not_to have_key("jsonform")
      expect(response.body).not_to include("PRIVATE")
      expect(by_id[t3.id]["named_by"]).to eq([{ "team_id" => t1.id, "name" => "One" }])

      routes_by_id = json["routes"].index_by { |row| row["id"] }
      expect(routes_by_id[sel_a.id]["rookie_count"]).to eq(1)
      expect(routes_by_id[sel_a.id]["custom"]).to be(false)
      expect(routes_by_id[sel_b.id]["rookie_count"]).to eq(0)
      expect(routes_by_id[sel_b.id]["custom"]).to be(true)
    end

    it "runs auto_assign and returns 422 when no routes are selected" do
      post "/api/v1/staff/cartographer/route_plans/#{filtered_plan.id}/team_assignments/auto_assign", as: :json
      expect(response).to have_http_status(:ok)
      expect(json["assigned_count"]).to eq(1)
      expect(json["warnings"]).to eq([])

      empty_plan = FactoryBot.create(:cartographer_route_plan, race: race)
      post "/api/v1/staff/cartographer/route_plans/#{empty_plan.id}/team_assignments/auto_assign", as: :json
      expect(response).to have_http_status(:unprocessable_entity)
      expect(json["code"]).to eq("no_selected_routes")
    end

    it "exposes route notes, distance, and location_sequence in constant SQL query count" do
      count_sql = lambda do |&block|
        count = 0
        callback = lambda do |_name, _start, _finish, _id, payload|
          next if payload[:name] == "SCHEMA" || payload[:sql].match?(/\A\s*(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)/i)

          count += 1
        end
        ActiveSupport::Notifications.subscribed(callback, "sql.active_record", &block)
        count
      end

      loc_a = FactoryBot.create(:cartographer_location, name: "Start Spot")
      loc_b = FactoryBot.create(:cartographer_location, name: "Mid 1")
      loc_c = FactoryBot.create(:cartographer_location, name: "Mid 2")
      loc_d = FactoryBot.create(:cartographer_location, name: "Mid 3")
      loc_e = FactoryBot.create(:cartographer_location, name: "Mid 4")
      q_plan = FactoryBot.create(:cartographer_route_plan, race: filtered_race, start: loc_a, finish: loc_a)
      q_plan.locations << [loc_a, loc_b, loc_c, loc_d, loc_e]

      make_route = lambda do |name, mid, notes: nil|
        l1 = Cartographer::Leg.find_or_create_by!(start: loc_a, finish: mid) { |l| l.distance = 804.67 }
        l2 = Cartographer::Leg.find_or_create_by!(start: mid, finish: loc_a) { |l| l.distance = 804.67 }
        route = q_plan.routes.build(custom: true, name: name, notes: notes, complete: true, selected: true)
        route.legs_routes.build(leg: l1, position: 1)
        route.legs_routes.build(leg: l2, position: 2)
        route.save!
        route
      end

      first_route = make_route.call("R1", loc_b, notes: "Watch curbs")
      one_route_queries = count_sql.call do
        get "/api/v1/staff/cartographer/route_plans/#{q_plan.id}/team_assignments"
      end
      expect(response).to have_http_status(:ok)
      r_json = json["routes"].find { |r| r["id"] == first_route.id }
      expect(r_json).to include(
        "notes" => "Watch curbs",
        "distance" => 1.0,
        "distance_unit" => "mi",
        "location_sequence" => [
          { "id" => loc_a.id, "name" => "Start Spot" },
          { "id" => loc_b.id, "name" => "Mid 1" },
          { "id" => loc_a.id, "name" => "Start Spot" }
        ]
      )

      make_route.call("R2", loc_c)
      make_route.call("R3", loc_d)
      make_route.call("R4", loc_e)
      four_route_queries = count_sql.call do
        get "/api/v1/staff/cartographer/route_plans/#{q_plan.id}/team_assignments"
      end
      expect(response).to have_http_status(:ok)
      expect(json["routes"].size).to eq(4)
      expect(four_route_queries).to eq(one_route_queries)
    end
  end

  describe "estimated_capacity" do
    let(:start_loc) { FactoryBot.create(:cartographer_location, max_capacity: 1) }
    let(:finish_loc) { FactoryBot.create(:cartographer_location, max_capacity: 2) }

    def attach_stops(route, *stops)
      [start_loc, *stops, finish_loc].each_cons(2).with_index(1) do |(from, to), position|
        leg = Cartographer::Leg.find_or_create_by!(start: from, finish: to) { |l| l.distance = 800.0 }
        Cartographer::LegsRoute.create!(route: route, leg: leg, position: position)
      end
    end

    def query_count(&)
      count = 0
      callback = lambda do |*, payload|
        count += 1 unless payload[:cached] || %w[SCHEMA TRANSACTION].include?(payload[:name])
      end
      ActiveSupport::Notifications.subscribed(callback, "sql.active_record", &)
      count
    end

    before { api_login(cartographer) }

    it "divides the tightest intermediate stop's capacity by people per team, in constant queries" do
      roomy = FactoryBot.create(:cartographer_location, max_capacity: 100)
      tight = FactoryBot.create(:cartographer_location, max_capacity: 31)
      attach_stops(route_a, roomy, tight)

      one = query_count { get base_path }
      routes = json["routes"].index_by { |r| r["id"] }
      expect(routes[route_a.id]["estimated_capacity"]).to eq(15)
      expect(routes[route_b.id]["estimated_capacity"]).to be_nil

      unbounded = FactoryBot.create(:cartographer_location, max_capacity: 0)
      attach_stops(route_b, unbounded)
      tiny_route = FactoryBot.create(:cartographer_route, route_plan: plan, name: "Gamma", complete: true)
      attach_stops(tiny_route, FactoryBot.create(:cartographer_location, max_capacity: 1), roomy)
      FactoryBot.create(:cartographer_team_assignment, route_plan: plan, team: finalized_a, route: tiny_route)

      expect(query_count { get base_path }).to eq(one)
      routes = json["routes"].index_by { |r| r["id"] }
      expect(routes[route_b.id]["estimated_capacity"]).to be_nil
      expect(routes[tiny_route.id]["estimated_capacity"]).to eq(1)
    end
  end
end
