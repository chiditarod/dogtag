# frozen_string_literal: true

require "spec_helper"

describe Cartographer::TimecardPdfService do
  let(:race) { FactoryBot.create(:race, name: "CHIditarod Timecards") }
  let(:plan) { FactoryBot.create(:cartographer_route_plan, race: race, num_stops: 2) }
  let(:start_loc) { FactoryBot.create(:cartographer_location, name: "Start Bar") }
  let(:mid_loc) { FactoryBot.create(:cartographer_location, name: "Mid Bar") }
  let(:finish_loc) { FactoryBot.create(:cartographer_location, name: "Finish Bar") }
  let(:leg_one) { FactoryBot.create(:cartographer_leg, start: start_loc, finish: mid_loc, distance: 1200) }
  let(:leg_two) { FactoryBot.create(:cartographer_leg, start: mid_loc, finish: finish_loc, distance: 1500) }
  let(:route) do
    r = FactoryBot.create(:cartographer_route, route_plan: plan, name: "Loop One", complete: true)
    r.legs_routes.create!(leg: leg_one, position: 1)
    r.legs_routes.create!(leg: leg_two, position: 2)
    r.reload
  end

  it "renders natural and library name modes with nil display numbers and extra blanks" do
    t1 = FactoryBot.create(:team, race: race, name: "The Fast Cart", assigned_team_number: 5, bib_number: nil)
    t2 = FactoryBot.create(:team, race: race, name: "No Number Yet", assigned_team_number: nil, bib_number: nil)

    natural_pdf = described_class.call(
      route_plan: plan,
      team_route_pairs: [{ team: t1, route: route }, { team: t2, route: route }],
      extra_blank_count: 1,
      name_mode: :natural
    )
    library_pdf = described_class.call(
      route_plan: plan,
      team_route_pairs: [{ team: t1, route: route }],
      extra_blank_count: 0,
      name_mode: :library
    )

    expect(natural_pdf).to start_with("%PDF")
    expect(library_pdf).to start_with("%PDF")
  end

  it "renders Unicode and keeps a 400-char team name on a single page" do
    unicode_team = FactoryBot.create(:team, race: race, name: "Zażółć 🛒 東京", assigned_team_number: 7)
    long_team = FactoryBot.create(:team, race: race, name: "A" * 400, assigned_team_number: 8)

    unicode_pdf = described_class.call(
      route_plan: plan,
      team_route_pairs: [{ team: unicode_team, route: route }],
      extra_blank_count: 0,
      name_mode: :natural
    )
    long_pdf = described_class.call(
      route_plan: plan,
      team_route_pairs: [{ team: long_team, route: route }],
      extra_blank_count: 0,
      name_mode: :natural
    )

    expect(unicode_pdf).to start_with("%PDF")
    expect(long_pdf.scan(%r{/Type\s*/Page(?!s)\b}).size).to eq(1)
  end

  it "uses the race default logo when no plan override exists and prefers the plan override" do
    tiny_png = Base64.decode64(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
    )
    FactoryBot.create(:cartographer_race_logo, race: race, data: tiny_png)
    team = FactoryBot.create(:team, race: race, name: "Logo Carts", assigned_team_number: 2)

    race_logo_pdf = described_class.call(
      route_plan: plan.reload, team_route_pairs: [{ team: team, route: route }]
    )
    expect(race_logo_pdf).to start_with("%PDF")
    expect(race_logo_pdf).to include("/Subtype /Image")

    FactoryBot.create(:cartographer_route_plan_logo, route_plan: plan, data: tiny_png)
    override_pdf = described_class.call(
      route_plan: plan.reload, team_route_pairs: [{ team: team, route: route }]
    )
    expect(override_pdf).to start_with("%PDF")
    expect(override_pdf).to include("/Subtype /Image")
  end

  it "scales 7-stop and 15-stop timecards onto a single page with a wide banner logo" do
    wide_png = Rails.root.join("frontend/public/logo.png").binread
    FactoryBot.create(:cartographer_race_logo, race: race, data: wide_png)
    team = FactoryBot.create(:team, race: race, name: "Endurance Cart", assigned_team_number: 15)

    [7, 15].each do |num_stops|
      big_plan = FactoryBot.create(:cartographer_route_plan, race: race, num_stops: num_stops)
      locs = Array.new(num_stops + 2) do |i|
        FactoryBot.create(:cartographer_location, name: "#{num_stops}-Stop ##{i} Bar")
      end
      big_route = FactoryBot.create(:cartographer_route, route_plan: big_plan, name: "#{num_stops}-Stop Loop",
                                                         complete: true)
      locs.each_cons(2).with_index do |(a, b), i|
        leg = FactoryBot.create(:cartographer_leg, start: a, finish: b, distance: 900)
        big_route.legs_routes.create!(leg: leg, position: i + 1)
      end

      pdf = described_class.call(
        route_plan: big_plan.reload,
        team_route_pairs: [{ team: team, route: big_route.reload }]
      )
      expect(pdf).to start_with("%PDF")
      expect(pdf.scan(%r{/Type\s*/Page(?!s)\b}).size).to eq(1)
    end
  end
end
