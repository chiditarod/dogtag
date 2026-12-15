# frozen_string_literal: true

# rubocop:disable Rails/SkipsModelValidations -- specs place events at exact times
require "spec_helper"

RSpec.describe Races::RegistrationProgress do
  let(:chicago) { ActiveSupport::TimeZone["America/Chicago"] }
  let(:now) { chicago.local(2026, 12, 14, 12, 0, 0) }
  let(:race) do
    FactoryBot.create(:race).tap do |r|
      r.update_columns(registration_open: now - 10.days, registration_close: now + 10.days,
                       final_edits_close: now + 20.days, time_zone: "America/Chicago")
    end
  end

  def team_at(created_at, finalized_at: :none, race: self.race)
    FactoryBot.create(:team, race: race).tap do |t|
      t.update_columns(created_at: created_at, finalized: finalized_at != :none,
                       finalized_at: (finalized_at == :none ? nil : finalized_at))
    end
  end

  def progress
    described_class.new(race, now: now).to_h
  end

  it "is empty for a race with no teams" do
    race.update_columns(registration_open: now + 1.day)
    result = progress

    expect(result[:totals]).to eq(created: 0, finalized: 0)
    expect(result[:recent].values).to all(eq(created: 0, finalized: 0))
    expect(result[:series].values_at(:hour, :day, :week).map(&:size)).to eq([12, 24, 7])
    expect(result[:series].values_at(:hour, :day, :week).flatten.sum { it[:created] + it[:finalized] }).to eq(0)
    expect(result[:series][:since_opening]).to eq([])
    expect(result[:time_zone]).to eq("America/Chicago")
  end

  it "puts events on bucket edges in the right bucket" do
    team_at(now)
    team_at(now - 5.minutes)
    team_at(now - 1.hour)
    team_at(now - 1.hour - 1.second)
    result = progress

    expect(result[:series][:hour].last[:created]).to eq(2)
    expect(result[:series][:hour].first[:created]).to eq(1)
    expect(result[:recent][:hour][:created]).to eq(3)
    %i[hour day week].each do |window|
      expect(result[:series][window].sum { it[:created] }).to eq(result[:recent][window][:created])
      expect(result[:series][window].sum { it[:finalized] }).to eq(result[:recent][window][:finalized])
    end
  end

  it "counts finalized by finalized_at, not created_at" do
    team_at(now - 3.days, finalized_at: now - 30.minutes)
    result = progress

    expect(result[:recent][:hour][:finalized]).to eq(1)
    expect(result[:recent][:day][:created]).to eq(0)
  end

  it "counts unfinalized teams only as created" do
    team_at(now - 1.minute)
    result = progress

    expect(result[:recent][:hour]).to eq(created: 1, finalized: 0)
    expect(result[:totals]).to eq(created: 1, finalized: 0)
  end

  it "counts a finalized team with no finalized_at from the first day only" do
    team_at(now - 2.days, finalized_at: nil)
    result = progress

    expect(result[:totals][:finalized]).to eq(1)
    expect(result[:series].values_at(:hour, :day, :week).flatten.sum { it[:finalized] }).to eq(0)
    expect(result[:series][:since_opening].first[:finalized]).to eq(1)
    expect(result[:series][:since_opening].last[:finalized]).to eq(result[:totals][:finalized])
  end

  it "runs to today when activity came after final edits closed" do
    race.update_columns(final_edits_close: now - 5.days)
    team_at(now - 8.days, finalized_at: now - 1.hour)
    result = progress

    expect(result[:series][:since_opening].last[:date]).to eq(now.in_time_zone(chicago).to_date)
    expect(result[:series][:since_opening].last[:finalized]).to eq(result[:totals][:finalized])
  end

  it "stops at final_edits_close for a race whose last activity was before it" do
    close = now - 10.days
    race.update_columns(registration_open: now - 40.days, final_edits_close: close)
    team_at(now - 20.days, finalized_at: now - 20.days)

    expect(progress[:series][:since_opening].last[:date]).to eq(close.in_time_zone(chicago).to_date)
  end

  it "buckets days in the race time zone" do
    la = ActiveSupport::TimeZone["America/Los_Angeles"]
    local_now = la.local(2026, 12, 14, 1, 0, 0)
    race.update_columns(time_zone: "America/Los_Angeles", registration_open: la.local(2026, 12, 12, 9, 0, 0))
    team_at(la.local(2026, 12, 13, 23, 30, 0))
    rows = described_class.new(race, now: local_now).to_h[:series][:since_opening]

    expect(rows.find { it[:date] == Date.new(2026, 12, 13) }[:created]).to eq(1)
    expect(rows.find { it[:date] == Date.new(2026, 12, 12) }[:created]).to eq(0)
    expect(rows.last[:date]).to eq(Date.new(2026, 12, 14))
  end

  it "is cumulative" do
    race.update_columns(registration_open: chicago.local(2026, 12, 10, 9, 0, 0))
    team_at(chicago.local(2026, 12, 10, 10, 0, 0))
    team_at(chicago.local(2026, 12, 12, 10, 0, 0))
    created = progress[:series][:since_opening].pluck(:created)

    expect(created.first(3)).to eq([1, 1, 2])
    expect(created).to eq(created.sort)
  end
end
# rubocop:enable Rails/SkipsModelValidations
