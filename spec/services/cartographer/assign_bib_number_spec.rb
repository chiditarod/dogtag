# frozen_string_literal: true

require "spec_helper"

describe Cartographer::AssignBibNumber do
  let(:race) { FactoryBot.create(:race) }
  let(:team) { FactoryBot.create(:team, race: race) }

  it "sets, updates, and clears a team's bib number" do
    set_result = described_class.call(race: race, team_id: team.id, bib_number: "42")
    expect(set_result.ok).to be(true)
    expect(set_result.code).to eq(:ok)
    expect(team.reload.bib_number).to eq(42)

    update_result = described_class.call(race: race, team_id: team.id, bib_number: 101)
    expect(update_result.ok).to be(true)
    expect(team.reload.bib_number).to eq(101)

    clear_result = described_class.call(race: race, team_id: team.id, bib_number: "")
    expect(clear_result.ok).to be(true)
    expect(team.reload.bib_number).to be_nil

    nil_result = described_class.call(race: race, team_id: team.id, bib_number: 7)
    expect(nil_result.ok).to be(true)
    expect(described_class.call(race: race, team_id: team.id, bib_number: nil).ok).to be(true)
    expect(team.reload.bib_number).to be_nil
  end

  it "rejects invalid bib values without touching the team" do
    invalid_values = [
      0, -5, 1.5, "abc", "-1", "0", "12a", true, false, [1], { a: 1 }, described_class::MAX_BIB_NUMBER + 1
    ]
    invalid_values.each do |value|
      result = described_class.call(race: race, team_id: team.id, bib_number: value)
      expect(result.ok).to be(false), "expected #{value.inspect} to fail"
      expect(result.code).to eq(:invalid_bib_number)
    end
    expect(team.reload.bib_number).to be_nil
  end

  it "refuses teams from another race and returns :not_found" do
    other_team = FactoryBot.create(:team)

    result = described_class.call(race: race, team_id: other_team.id, bib_number: 9)
    expect(result.ok).to be(false)
    expect(result.code).to eq(:not_found)
    expect(other_team.reload.bib_number).to be_nil
  end

  it "returns :duplicate_bib_number when another team in the same race already holds that bib" do
    other = FactoryBot.create(:team, race: race)
    described_class.call(race: race, team_id: other.id, bib_number: 17)

    result = described_class.call(race: race, team_id: team.id, bib_number: 17)
    expect(result.ok).to be(false)
    expect(result.code).to eq(:duplicate_bib_number)
    expect(team.reload.bib_number).to be_nil
  end

  it "refuses a bib number matching another team's assigned_team_number and skips bibs when finalizing" do
    other = FactoryBot.create(:team, race: race, assigned_team_number: 5, bib_number: nil)

    collision = described_class.call(race: race, team_id: team.id, bib_number: 5)
    expect(collision.ok).to be(false)
    expect(collision.code).to eq(:duplicate_bib_number)
    expect(team.reload.bib_number).to be_nil

    expect(described_class.call(race: race, team_id: team.id, bib_number: 1).ok).to be(true)
    expect(other.send(:next_available_team_num)).to eq(2)
  end

  it "refuses clearing a bib when another team is displaying this team's assigned_team_number" do
    team_y = FactoryBot.create(:team, race: race, assigned_team_number: 37, bib_number: nil)
    team_x = FactoryBot.create(:team, race: race, assigned_team_number: 12, bib_number: nil)

    expect(described_class.call(race: race, team_id: team_y.id, bib_number: 9).ok).to be(true)
    expect(described_class.call(race: race, team_id: team_x.id, bib_number: 37).ok).to be(true)

    clear = described_class.call(race: race, team_id: team_y.id, bib_number: nil)
    expect(clear.ok).to be(false)
    expect(clear.code).to eq(:duplicate_bib_number)
    expect(clear.message).to include("team number 37")
    expect(team_y.reload.bib_number).to eq(9)
  end

  it "succeeds on a legacy team whose saved jsonform fails current validation" do
    jsonform_race = FactoryBot.create(:race_with_jsonform)
    legacy_team = FactoryBot.create(:team, race: jsonform_race)
    # rubocop:disable Rails/SkipsModelValidations
    legacy_team.update_column(:jsonform, '{"stale":"answer"}')
    # rubocop:enable Rails/SkipsModelValidations

    result = described_class.call(race: jsonform_race, team_id: legacy_team.id, bib_number: 88)
    expect(result.ok).to be(true)
    expect(legacy_team.reload.bib_number).to eq(88)
  end

  describe ".auto_fill" do
    it "assigns sequential bibs atomically, shifts overlapping bibs within the set, and rejects collisions/bad input" do
      t1 = FactoryBot.create(:team, race: race, assigned_team_number: 1, bib_number: 102)
      t2 = FactoryBot.create(:team, race: race, assigned_team_number: 2, bib_number: 103)
      outside = FactoryBot.create(:team, race: race, assigned_team_number: 3, bib_number: 105)

      bad_start = described_class.auto_fill(race: race, team_ids: [t1.id], start_number: 0)
      expect(bad_start.ok).to be(false)
      expect(bad_start.code).to eq(:invalid_bib_number)

      empty = described_class.auto_fill(race: race, team_ids: [], start_number: 101)
      expect(empty.ok).to be(false)
      expect(empty.code).to eq(:invalid_team)

      malformed = described_class.auto_fill(race: race, team_ids: [t1.id, "abc"], start_number: 200)
      expect(malformed.ok).to be(false)
      expect(malformed.code).to eq(:invalid_team)
      expect(malformed.message).to include("positive integers")

      zero_id = described_class.auto_fill(race: race, team_ids: [t1.id, 0], start_number: 200)
      expect(zero_id.ok).to be(false)
      expect(zero_id.code).to eq(:invalid_team)

      overflow = described_class.auto_fill(
        race: race, team_ids: [t1.id, t2.id], start_number: described_class::MAX_BIB_NUMBER
      )
      expect(overflow.ok).to be(false)
      expect(overflow.code).to eq(:invalid_bib_number)

      other_race_team = FactoryBot.create(:team)
      foreign = described_class.auto_fill(race: race, team_ids: [t1.id, other_race_team.id], start_number: 200)
      expect(foreign.ok).to be(false)
      expect(foreign.code).to eq(:invalid_team)

      collision = described_class.auto_fill(race: race, team_ids: [t1.id, t2.id], start_number: 104)
      expect(collision.ok).to be(false)
      expect(collision.code).to eq(:duplicate_bib_number)
      expect(collision.message).to include("105")

      ok = described_class.auto_fill(race: race, team_ids: [t1.id, t2.id], start_number: 101)
      expect(ok.ok).to be(true)
      expect(ok.assigned_count).to eq(2)
      expect(ok.assignments).to eq(t1.id => 101, t2.id => 102)
      expect(t1.reload.bib_number).to eq(101)
      expect(t2.reload.bib_number).to eq(102)
      expect(outside.reload.bib_number).to eq(105)
    end
  end
end
