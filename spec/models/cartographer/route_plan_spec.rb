# frozen_string_literal: true

require "spec_helper"

describe Cartographer::RoutePlan, type: :model do
  describe "validations" do
    it "defaults checkin_card_content to nil" do
      plan = FactoryBot.create(:cartographer_route_plan)
      expect(plan.reload.checkin_card_content).to be_nil
    end

    it "rejects duplicate name within a race, negative counts, and inverted distance ranges" do
      existing = FactoryBot.create(:cartographer_route_plan, name: "Draft A")

      dup = FactoryBot.build(:cartographer_route_plan, race: existing.race, name: "Draft A")
      expect(dup).not_to be_valid
      expect(dup.errors[:name]).to be_present

      other_race = FactoryBot.build(:cartographer_route_plan, name: "Draft A")
      expect(other_race).to be_valid

      bad = FactoryBot.build(:cartographer_route_plan,
                             num_stops: -1, extra_timecards: -1, blank_checkin_cards: -1,
                             min_total_distance: 6.0, max_total_distance: 4.0,
                             min_leg_distance: 3.0, max_leg_distance: 1.0)
      expect(bad).not_to be_valid
      expect(bad.errors[:num_stops]).to be_present
      expect(bad.errors[:min_total_distance]).to be_present
      expect(bad.errors[:min_leg_distance]).to be_present
    end
  end

  describe "active plan uniqueness and #activate!" do
    it "enforces at most one active plan per race at the DB level" do
      plan1 = FactoryBot.create(:cartographer_route_plan, :active)
      plan2 = FactoryBot.create(:cartographer_route_plan, race: plan1.race, active: false)

      # rubocop:disable Rails/SkipsModelValidations
      expect { plan2.update_column(:active, true) }.to raise_error(ActiveRecord::RecordNotUnique)
      # rubocop:enable Rails/SkipsModelValidations
    end

    it "atomically swaps the active plan within a race without affecting other races" do
      plan1 = FactoryBot.create(:cartographer_route_plan, :active)
      plan2 = FactoryBot.create(:cartographer_route_plan, race: plan1.race, active: false)
      other_plan = FactoryBot.create(:cartographer_route_plan, :active)

      plan2.activate!

      expect(plan1.reload.active).to be(false)
      expect(plan2.reload.active).to be(true)
      expect(other_plan.reload.active).to be(true)
    end
  end

  describe "cascade deletes" do
    it "cascades plan children when deleted while preserving shared locations and legs" do
      start_loc = FactoryBot.create(:cartographer_location)
      finish_loc = FactoryBot.create(:cartographer_location)
      leg = Cartographer::Leg.create!(start: start_loc, finish: finish_loc, distance: 1000)
      plan = FactoryBot.create(:cartographer_route_plan, start: start_loc, finish: finish_loc)
      plan.locations << [start_loc, finish_loc]
      FactoryBot.create(:cartographer_route_plan_logo, route_plan: plan)
      route = FactoryBot.create(:cartographer_route, route_plan: plan, custom: true)
      Cartographer::LegsRoute.create!(route: route, leg: leg, position: 1)
      FactoryBot.create(:cartographer_route_map, route: route)
      FactoryBot.create(:cartographer_team_assignment, route_plan: plan, route: route)
      FactoryBot.create(:cartographer_job, route_plan: plan)
      FactoryBot.create(:cartographer_export, route_plan: plan)

      plan.destroy!

      expect(Cartographer::Route.exists?(route.id)).to be(false)
      expect(Cartographer::RoutePlanLogo.where(route_plan_id: plan.id)).to be_empty
      expect(Cartographer::RouteMap.where(route_id: route.id)).to be_empty
      expect(Cartographer::TeamAssignment.where(route_plan_id: plan.id)).to be_empty
      expect(Cartographer::Job.where(route_plan_id: plan.id)).to be_empty
      expect(Cartographer::Export.where(route_plan_id: plan.id)).to be_empty
      expect(Cartographer::Location.exists?(start_loc.id)).to be(true)
      expect(Cartographer::Location.exists?(finish_loc.id)).to be(true)
      expect(Cartographer::Leg.exists?(leg.id)).to be(true)
    end
  end

  describe Cartographer::RoutePlanLogo do
    it "accepts valid PNG and JPEG logos and rejects spoofed magic bytes, bad MIME types, and > 5 MB" do
      png_logo = FactoryBot.build(:cartographer_route_plan_logo)
      expect(png_logo).to be_valid

      jpeg_logo = FactoryBot.build(:cartographer_route_plan_logo,
                                   filename: "logo.jpg",
                                   content_type: "image/jpeg",
                                   data: "#{described_class::JPEG_SIGNATURE}valid-jpeg".b)
      expect(jpeg_logo).to be_valid

      spoofed = FactoryBot.build(:cartographer_route_plan_logo, content_type: "image/png", data: "not-a-png".b)
      expect(spoofed).not_to be_valid
      expect(spoofed.errors[:data]).to be_present

      bad_mime = FactoryBot.build(:cartographer_route_plan_logo, content_type: "image/svg+xml", data: "<svg/>".b)
      expect(bad_mime).not_to be_valid
      expect(bad_mime.errors[:content_type]).to be_present

      oversized = FactoryBot.build(
        :cartographer_route_plan_logo,
        data: (described_class::PNG_SIGNATURE + ("x".b * described_class::MAX_BYTE_SIZE)).b
      )
      expect(oversized).not_to be_valid
      expect(oversized.errors[:byte_size]).to be_present
    end
  end

  describe Cartographer::RaceLogo do
    it "validates magic bytes, content type, size, cascades on race destroy, and feeds effective_logo fallback" do
      race = FactoryBot.create(:race)
      plan = FactoryBot.create(:cartographer_route_plan, race: race)
      expect(plan.effective_logo).to be_nil
      expect(plan.effective_logo_data).to be_nil

      race_logo = FactoryBot.create(:cartographer_race_logo, race: race)
      expect(race_logo).to be_valid
      expect(plan.reload.effective_logo).to eq(race_logo)
      expect(plan.effective_logo_data).to eq(race_logo.data)

      spoofed = FactoryBot.build(:cartographer_race_logo, content_type: "image/png", data: "nope".b)
      expect(spoofed).not_to be_valid
      expect(spoofed.errors[:data]).to be_present

      oversized = FactoryBot.build(
        :cartographer_race_logo,
        data: (described_class::PNG_SIGNATURE + ("x".b * described_class::MAX_BYTE_SIZE)).b
      )
      expect(oversized).not_to be_valid
      expect(oversized.errors[:byte_size]).to be_present

      plan_logo = FactoryBot.create(:cartographer_route_plan_logo, route_plan: plan)
      expect(plan.reload.effective_logo).to eq(plan_logo)
      expect(plan.effective_logo_data).to eq(plan_logo.data)

      plan.destroy!
      expect(described_class.exists?(race_logo.id)).to be(true)

      race.destroy!
      expect(described_class.exists?(race_logo.id)).to be(false)
    end
  end

  describe "meter helpers and race delegation" do
    it "converts mi and km distance bounds to meters and delegates max_teams/people_per_team" do
      plan = FactoryBot.build(
        :cartographer_route_plan,
        distance_unit: :mi, min_total_distance: 2, max_total_distance: 5,
        min_leg_distance: 0.5, max_leg_distance: 2
      )
      expect(plan.min_total_distance_m).to be_within(0.1).of(3218.68)
      expect(plan.max_total_distance_m).to be_within(0.1).of(8046.7)
      expect(plan.max_teams).to eq(plan.race.max_teams)
      expect(plan.people_per_team).to eq(plan.race.people_per_team)

      plan.distance_unit = :km
      expect(plan.min_total_distance_m).to eq(2000.0)
      expect(plan.max_leg_distance_m).to eq(2000.0)
    end
  end
end
