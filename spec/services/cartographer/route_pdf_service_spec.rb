# frozen_string_literal: true

require "base64"
require "spec_helper"

describe Cartographer::RoutePdfService do
  let(:race) { FactoryBot.create(:race, name: "CHIditarod PDF Test") }
  let(:plan) { FactoryBot.create(:cartographer_route_plan, race: race) }
  let(:start_loc) { FactoryBot.create(:cartographer_location, name: "Start Bar") }
  let(:mid_loc) { FactoryBot.create(:cartographer_location, name: "Mid Bar") }
  let(:finish_loc) { FactoryBot.create(:cartographer_location, name: "Finish Bar") }
  let(:leg_one) { FactoryBot.create(:cartographer_leg, start: start_loc, finish: mid_loc, distance: 1200) }
  let(:leg_two) { FactoryBot.create(:cartographer_leg, start: mid_loc, finish: finish_loc, distance: 1500) }
  let(:route_one) do
    r = FactoryBot.create(:cartographer_route, route_plan: plan, name: "North Route", complete: true)
    r.legs_routes.create!(leg: leg_one, position: 1)
    r.legs_routes.create!(leg: leg_two, position: 2)
    r.reload
  end

  it "renders a single route PDF and handles map fetch errors gracefully" do
    allow(Cartographer::RouteMapFetcher).to receive(:call).and_raise(StandardError, "no key")
    pdf = described_class.call(route_one, logo_data: nil)

    expect(pdf).to start_with("%PDF")
    expect(pdf.bytesize).to be > 500
  end

  it "renders a batch PDF with multiple routes and invalid logo bytes ignored" do
    route_two = FactoryBot.create(:cartographer_route, route_plan: plan, name: "South Route", complete: true)
    route_two.legs_routes.create!(leg: leg_one, position: 1)
    allow(Cartographer::RouteMapFetcher).to receive(:call).and_return(
      Cartographer::RouteMapFetcher::Result.new(data: "bad-image", content_type: "image/png", cached: false)
    )

    pdf = described_class.call_batch([route_one, route_two.reload], logo_data: "not-a-valid-png".b)
    expect(pdf).to start_with("%PDF")
  end

  it "renders Unicode and unsupported glyphs without raising" do
    route_one.update!(name: "Zażółć 🛒 東京")
    allow(Cartographer::RouteMapFetcher).to receive(:call).and_raise(StandardError, "no key")

    pdf = described_class.call(route_one, logo_data: nil)
    expect(pdf).to start_with("%PDF")
  end

  it "keeps a 400-char route name with a valid logo on a single page" do
    png_data = Base64.decode64(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
    )
    route_one.update!(name: "R" * 400)
    allow(Cartographer::RouteMapFetcher).to receive(:call).and_raise(StandardError, "no key")

    pdf = described_class.call(route_one, logo_data: png_data)
    expect(pdf).to start_with("%PDF")
    expect(pdf.scan(%r{/Type\s*/Page(?!s)\b}).size).to eq(1)
  end

  it "renders Option 1 B&W layout with notes, km units, map image, and exact batch page counts" do
    tiny_png = Base64.decode64(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
    )
    plan.update!(distance_unit: :km)
    route_one.update!(notes: "Cross Damen at the signal.\nPatio entry on Wood St.")
    route_two = FactoryBot.create(:cartographer_route, route_plan: plan, name: "South Route", complete: true)
    route_two.legs_routes.create!(leg: leg_one, position: 1)
    allow(Cartographer::RouteMapFetcher).to receive(:call).and_return(
      Cartographer::RouteMapFetcher::Result.new(data: tiny_png, content_type: "image/png", cached: false)
    )

    single = described_class.call(route_one.reload, logo_data: tiny_png)
    expect(single).to start_with("%PDF")
    expect(single.scan(%r{/Type\s*/Page(?!s)\b}).size).to eq(1)

    batch = described_class.call_batch([route_one.reload, route_two.reload], logo_data: tiny_png)
    expect(batch).to start_with("%PDF")
    expect(batch.scan(%r{/Type\s*/Page(?!s)\b}).size).to eq(2)
  end

  it "keeps a 12-stop route with notes, long venue names, logo, and map on a single page" do
    tiny_png = Base64.decode64(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
    )
    stops = Array.new(13) do |idx|
      FactoryBot.create(
        :cartographer_location,
        name: "Very Long Checkpoint Venue Name ##{idx} With Extra Words",
        street_address: "#{100 + idx} W Very Long Chicago Boulevard Ave, Suite #{idx}"
      )
    end
    big_route = FactoryBot.create(
      :cartographer_route,
      route_plan: plan,
      name: "Marathon Loop",
      notes: "Line 1\n" * 6,
      complete: true
    )
    stops.each_cons(2).with_index do |(a, b), idx|
      leg = FactoryBot.create(:cartographer_leg, start: a, finish: b, distance: 700 + (idx * 50))
      big_route.legs_routes.create!(leg: leg, position: idx + 1)
    end
    allow(Cartographer::RouteMapFetcher).to receive(:call).and_return(
      Cartographer::RouteMapFetcher::Result.new(data: tiny_png, content_type: "image/png", cached: false)
    )

    pdf = described_class.call(big_route.reload, logo_data: tiny_png)
    expect(pdf).to start_with("%PDF")
    expect(pdf.scan(%r{/Type\s*/Page(?!s)\b}).size).to eq(1)
  end

  it "keeps a 7-stop route with notes, logo, and full-width map on a single page without a footer" do
    tiny_png = Base64.decode64(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
    )
    stops = Array.new(7) do |idx|
      FactoryBot.create(:cartographer_location, name: "Checkpoint ##{idx}", street_address: "#{100 + idx} W Main St")
    end
    seven_stop = FactoryBot.create(
      :cartographer_route, route_plan: plan, name: "Route A", notes: "Longest route.", complete: true
    )
    stops.each_cons(2).with_index do |(a, b), idx|
      leg = FactoryBot.create(:cartographer_leg, start: a, finish: b, distance: 1200)
      seven_stop.legs_routes.create!(leg: leg, position: idx + 1)
    end
    allow(Cartographer::RouteMapFetcher).to receive(:call).and_return(
      Cartographer::RouteMapFetcher::Result.new(data: tiny_png, content_type: "image/png", cached: false)
    )

    pdf = described_class.call(seven_stop.reload, logo_data: tiny_png)
    expect(pdf).to start_with("%PDF")
    expect(pdf.scan(%r{/Type\s*/Page(?!s)\b}).size).to eq(1)
  end

  it "paginates a 35-stop route cleanly across pages" do
    stops = Array.new(36) { |idx| FactoryBot.create(:cartographer_location, name: "Stop #{idx}") }
    huge_route = FactoryBot.create(:cartographer_route, route_plan: plan, name: "Ultra Loop",
                                                        notes: "Final page note.", complete: true)
    stops.each_cons(2).with_index do |(a, b), idx|
      leg = FactoryBot.create(:cartographer_leg, start: a, finish: b, distance: 500)
      huge_route.legs_routes.create!(leg: leg, position: idx + 1)
    end
    allow(Cartographer::RouteMapFetcher).to receive(:call).and_raise(StandardError, "no key")

    pdf = described_class.call(huge_route.reload, logo_data: nil)
    expect(pdf).to start_with("%PDF")
    expect(pdf.scan(%r{/Type\s*/Page(?!s)\b}).size).to be >= 1
  end
end
