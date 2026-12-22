# frozen_string_literal: true

require "spec_helper"

describe Workers::Cartographer::GeneratePdf do
  let(:user) { FactoryBot.create(:cartographer_user) }
  let(:race) { FactoryBot.create(:race) }
  let(:plan) { FactoryBot.create(:cartographer_route_plan, race: race, extra_timecards: 0, blank_checkin_cards: 0) }
  let(:loc_a) { FactoryBot.create(:cartographer_location) }
  let(:loc_b) { FactoryBot.create(:cartographer_location) }
  let(:leg) { FactoryBot.create(:cartographer_leg, start: loc_a, finish: loc_b, distance: 1000) }
  let!(:route) do
    r = FactoryBot.create(:cartographer_route, route_plan: plan, name: "Main Loop", complete: true, selected: true)
    r.legs_routes.create!(leg: leg, position: 1)
    r
  end
  let!(:team) { FactoryBot.create(:team, race: race, finalized: true, assigned_team_number: 1) }

  before do
    FactoryBot.create(:cartographer_team_assignment, route_plan: plan, team: team, route: route)
    allow(Cartographer::RouteMapFetcher).to receive(:call).and_raise(StandardError, "no map")
  end

  %w[route_pdf timecard_pdf checkin_card_pdf].each do |export_type|
    it "generates and stores a #{export_type} export and marks the job completed" do
      job = FactoryBot.create(:cartographer_job, route_plan: plan, user: user, job_type: "export_#{export_type}")
      described_class.new.run(
        "job_id" => job.id,
        "route_plan_id" => plan.id,
        "export_type" => export_type
      )

      job.reload
      expect(job.status).to eq("completed")
      export = Cartographer::Export.find(job.metadata["export_id"])
      expect(export.export_type).to eq(export_type)
      expect(export.data).to start_with("%PDF")
    end
  end

  it "marks the job failed when there are no routes to export" do
    empty_plan = FactoryBot.create(:cartographer_route_plan, race: race)
    job = FactoryBot.create(:cartographer_job, route_plan: empty_plan, user: user, job_type: "export_route_pdf")
    described_class.new.run("job_id" => job.id, "route_plan_id" => empty_plan.id, "export_type" => "route_pdf")

    job.reload
    expect(job.status).to eq("failed")
    expect(job.message).to include("No routes")
  end

  it "passes race default logo to RoutePdfService and prefers plan override when present" do
    race_logo = FactoryBot.create(:cartographer_race_logo, race: race)
    expect(Cartographer::RoutePdfService).to receive(:call_batch)
      .with([route], logo_data: race_logo.data, on_route: kind_of(Proc))
      .and_return("%PDF-race".b)
    job = FactoryBot.create(:cartographer_job, route_plan: plan, user: user, job_type: "export_route_pdf")
    described_class.new.run("job_id" => job.id, "route_plan_id" => plan.id, "export_type" => "route_pdf")
    expect(job.reload.status).to eq("completed")

    plan_logo = FactoryBot.create(:cartographer_route_plan_logo, route_plan: plan)
    expect(Cartographer::RoutePdfService).to receive(:call_batch)
      .with([route], logo_data: plan_logo.data, on_route: kind_of(Proc))
      .and_return("%PDF-plan".b)
    job2 = FactoryBot.create(:cartographer_job, route_plan: plan, user: user, job_type: "export_route_pdf")
    described_class.new.run("job_id" => job2.id, "route_plan_id" => plan.id, "export_type" => "route_pdf")
    expect(job2.reload.status).to eq("completed")
  end

  it "excludes incomplete routes from explicit route_ids, enforces MAX_ROUTES_PER_PDF = 80, and ticks progress" do
    incomplete = FactoryBot.create(:cartographer_route, route_plan: plan, name: "Draft", complete: false)
    job = FactoryBot.create(:cartographer_job, route_plan: plan, user: user, job_type: "export_route_pdf")
    described_class.new.run(
      "job_id" => job.id, "route_plan_id" => plan.id, "export_type" => "route_pdf",
      "route_ids" => [route.id, incomplete.id]
    )
    expect(job.reload.status).to eq("completed")
    expect(job.progress).to eq(1)
    expect(job.total).to eq(1)
    expect(described_class::MAX_ROUTES_PER_PDF).to eq(80)
  end
end
