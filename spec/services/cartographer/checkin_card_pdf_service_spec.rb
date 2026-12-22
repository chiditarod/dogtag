# frozen_string_literal: true

require "spec_helper"

describe Cartographer::CheckinCardPdfService do
  let(:race) { FactoryBot.create(:race, name: "CHIditarod Checkin") }
  let(:plan) { FactoryBot.create(:cartographer_route_plan, race: race, checkin_card_content: "Weigh food at desk.") }

  it "renders team cards (including nil display numbers), blanks, and both name modes" do
    t1 = FactoryBot.create(:team, race: race, name: "The Heavy Cart", assigned_team_number: 3, bib_number: 1)
    t2 = FactoryBot.create(:team, race: race, name: "Unnumbered", assigned_team_number: nil, bib_number: nil)

    natural_pdf = described_class.call(route_plan: plan, teams: [t1, t2], blank_count: 1, name_mode: :natural)
    library_pdf = described_class.call(route_plan: plan, teams: [t1], blank_count: 0, name_mode: :library)

    expect(natural_pdf).to start_with("%PDF")
    expect(library_pdf).to start_with("%PDF")
  end

  it "renders Unicode and keeps a 400-char team name on a single page" do
    unicode_team = FactoryBot.create(:team, race: race, name: "Zażółć 🛒 東京", assigned_team_number: 7)
    long_team = FactoryBot.create(:team, race: race, name: "A" * 400, assigned_team_number: 8)

    unicode_pdf = described_class.call(route_plan: plan, teams: [unicode_team], blank_count: 0, name_mode: :natural)
    long_pdf = described_class.call(route_plan: plan, teams: [long_team], blank_count: 0, name_mode: :natural)

    expect(unicode_pdf).to start_with("%PDF")
    expect(long_pdf.scan(%r{/Type\s*/Page(?!s)\b}).size).to eq(1)
  end

  it "formats markdown headings and bold in notes while escaping only &, <, >" do
    note = %(## Drop Off\nDon't forget "cans" & **bags** <script>alert(1)</script>)
    formatted = described_class.format_notes(note)

    expect(formatted).to include("<b>Drop Off</b>")
    expect(formatted).to include(%(Don't forget "cans" &amp;))
    expect(formatted).to include("<b>bags</b>")
    expect(formatted).not_to include("##")
    expect(formatted).not_to include("**")
    expect(formatted).not_to include("&#39;")
    expect(formatted).not_to include("&quot;")
    expect(formatted).not_to include("<script>")
    expect(formatted).to include("&lt;script&gt;")

    quoted_plan = FactoryBot.create(:cartographer_route_plan, race: race, checkin_card_content: note)
    team = FactoryBot.create(:team, race: race, name: "Quote Team", assigned_team_number: 9)
    pdf = described_class.call(route_plan: quoted_plan, teams: [team], blank_count: 0, name_mode: :natural)
    expect(pdf).to start_with("%PDF")
  end

  it "renders a valid PDF when checkin_card_content is nil" do
    blank_plan = FactoryBot.create(:cartographer_route_plan, race: race, checkin_card_content: nil)
    team = FactoryBot.create(:team, race: race, name: "Clean Grid Team", assigned_team_number: 12)

    pdf = described_class.call(route_plan: blank_plan, teams: [team], blank_count: 0, name_mode: :natural)
    expect(pdf).to start_with("%PDF")
  end

  it "renders race default and plan override logos on a single page even with notes and a long team name" do
    tiny_png = Base64.decode64(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
    )
    logo_race = FactoryBot.create(:race, name: "Logo Race")
    FactoryBot.create(:cartographer_race_logo, race: logo_race, data: tiny_png)
    logo_plan = FactoryBot.create(
      :cartographer_route_plan, race: logo_race, checkin_card_content: "## Note\nBring cans."
    )
    team = FactoryBot.create(:team, race: logo_race, name: "B" * 200, assigned_team_number: 4)

    race_logo_pdf = described_class.call(route_plan: logo_plan, teams: [team], blank_count: 0, name_mode: :natural)
    expect(race_logo_pdf).to start_with("%PDF")
    expect(race_logo_pdf.scan(%r{/Type\s*/Page(?!s)\b}).size).to eq(1)

    FactoryBot.create(:cartographer_route_plan_logo, route_plan: logo_plan, data: tiny_png)
    override_pdf = described_class.call(
      route_plan: logo_plan.reload, teams: [team], blank_count: 0, name_mode: :natural
    )
    expect(override_pdf).to start_with("%PDF")
    expect(override_pdf.scan(%r{/Type\s*/Page(?!s)\b}).size).to eq(1)
  end

  it "fits a wide banner logo inside the card width on a 2-up page" do
    wide_png = Rails.root.join("frontend/public/logo.png").binread
    FactoryBot.create(:cartographer_race_logo, race: race, data: wide_png)
    t1 = FactoryBot.create(:team, race: race, name: "Banner Team A", assigned_team_number: 1)
    t2 = FactoryBot.create(:team, race: race, name: "Banner Team B", assigned_team_number: 2)

    pdf = described_class.call(route_plan: plan.reload, teams: [t1, t2], blank_count: 0, name_mode: :natural)
    expect(pdf).to start_with("%PDF")
    expect(pdf.scan(%r{/Type\s*/Page(?!s)\b}).size).to eq(1)
  end
end
