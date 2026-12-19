# frozen_string_literal: true

require "spec_helper"

describe "GET /api/v1/staff/cartographer/races", type: :request do
  let(:cartographer) { FactoryBot.create(:cartographer_user) }

  it "returns non-PII race summaries including archival races with nil limits" do
    api_login(cartographer)
    race = FactoryBot.create(:race, name: "Race Current", max_teams: 100, people_per_team: 5)
    FactoryBot.create(:finalized_team, race: race)
    plan = FactoryBot.create(:cartographer_route_plan, :active, race: race)

    archival = FactoryBot.create(:race, name: "Race Archival")
    archival.update_columns(max_teams: nil, people_per_team: nil, race_datetime: nil) # rubocop:disable Rails/SkipsModelValidations

    get "/api/v1/staff/cartographer/races"

    expect(response).to have_http_status(:ok)
    races = response.parsed_body.fetch("races")
    current_row = races.find { |r| r["id"] == race.id }
    archival_row = races.find { |r| r["id"] == archival.id }

    expect(current_row).to include(
      "name" => "Race Current",
      "max_teams" => 100,
      "people_per_team" => 5,
      "team_count" => 1,
      "finalized_team_count" => 1,
      "route_plan_count" => 1,
      "active_route_plan_id" => plan.id
    )
    expect(current_row.keys).not_to include("email", "racer_emails", "money_totals", "jsonform")
    expect(archival_row).to include("max_teams" => nil, "people_per_team" => nil, "race_datetime" => nil)
  end

  it "forbids operators without the cartographer role" do
    api_login(FactoryBot.create(:operator_user))

    get "/api/v1/staff/cartographer/races"

    expect(response).to have_http_status(:forbidden)
  end
end
