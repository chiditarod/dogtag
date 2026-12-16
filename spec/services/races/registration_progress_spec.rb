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

  # Race#registration_status reads the clock, so these freeze it at now.
  it "says whether registration has closed and on which day in the race's zone" do
    Timecop.freeze(now) do
      expect(progress).to include(closed: false, closes_on: Date.new(2026, 12, 24))

      race.update_columns(registration_close: now - 1.day)
      expect(progress).to include(closed: true, closes_on: Date.new(2026, 12, 13))
    end
  end

  it "puts a close at exactly midnight on the day before, as the deadline reads" do
    Timecop.freeze(now) do
      race.update_columns(registration_close: chicago.local(2026, 12, 13))
      expect(progress).to include(closed: true, closes_on: Date.new(2026, 12, 12))

      race.update_columns(registration_close: chicago.local(2026, 12, 13, 0, 1))
      expect(progress[:closes_on]).to eq(Date.new(2026, 12, 13))
    end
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
  end

  it "counts each window independently from the raw times" do
    offsets = [0, 30.seconds, 4.minutes, 59.minutes, 61.minutes, 3.hours, 23.hours, 25.hours, 3.days, 6.days, 8.days]
    offsets.each_with_index do |offset, i|
      team_at(now - offset, finalized_at: i.even? ? now - offset : :none)
    end
    result = progress
    times = offsets.map { now - it }
    finalized = offsets.each_index.select(&:even?).map { now - offsets[it] }

    { hour: 1.hour, day: 24.hours, week: 7.days }.each do |window, span|
      from = now - span
      expect(result[:recent][window][:created]).to eq(times.count { it.between?(from, now) })
      expect(result[:recent][window][:finalized]).to eq(finalized.count { it.between?(from, now) })
    end
  end

  it "puts finalized events on bucket edges like created ones" do
    team_at(now - 2.days, finalized_at: now)
    team_at(now - 2.days, finalized_at: now - 1.hour)
    team_at(now - 2.days, finalized_at: now - 1.hour - 1.second)
    result = progress

    expect(result[:series][:hour].last[:finalized]).to eq(1)
    expect(result[:series][:hour].first[:finalized]).to eq(1)
    expect(result[:recent][:hour][:finalized]).to eq(2)
  end

  it "counts a team created late on a daylight saving change day on that date" do
    race.update_columns(registration_open: chicago.local(2026, 3, 7, 9, 0, 0))
    team_at(chicago.local(2026, 3, 8, 23, 30, 0))
    rows = described_class.new(race, now: chicago.local(2026, 3, 10, 12, 0, 0)).to_h[:series][:since_opening]

    expect(rows.find { it[:date] == Date.new(2026, 3, 7) }[:created]).to eq(0)
    expect(rows.find { it[:date] == Date.new(2026, 3, 8) }[:created]).to eq(1)
    expect(rows.pluck(:date)).to eq((Date.new(2026, 3, 7)..Date.new(2026, 3, 10)).to_a)
  end

  it "gives an open race with no teams zero points through today" do
    race.update_columns(registration_open: now - 2.days)
    result = progress

    expect(result[:totals]).to eq(created: 0, finalized: 0)
    expect(result[:series][:since_opening].size).to eq(3)
    expect(result[:series][:since_opening].pluck(:created, :finalized).uniq).to eq([[0, 0]])
    expect(result[:series][:since_opening].last[:date]).to eq(now.in_time_zone(chicago).to_date)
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
