# frozen_string_literal: true

require "spec_helper"

RSpec.describe RegistrationAccess do
  let(:zone) { ActiveSupport::TimeZone["America/Chicago"] }
  let(:opens) { zone.local(2027, 1, 1, 9) }
  let(:closes) { zone.local(2027, 2, 1, 23, 59) }
  let(:final_edits) { zone.local(2027, 2, 15, 23, 59) }
  let(:race) do
    FactoryBot.build(:race, registration_open: opens, registration_close: closes, final_edits_close: final_edits,
                            max_teams: 2)
  end
  let(:racer) { FactoryBot.build(:user) }
  let(:operator) { FactoryBot.build(:operator_user) }
  let(:admin) { FactoryBot.build(:admin_user) }
  let(:refunder) { FactoryBot.build(:refunder_user) }

  def access(user = racer) = described_class.new(user: user, race: race)
  def fill_race = race.finalized_teams_count = race.max_teams
  def at(time, &) = Timecop.freeze(time, &)

  describe "a racer without a pass" do
    it "may create a team while open and not full, including at the exact close" do
      at(zone.local(2027, 1, 15)) { expect(access.allowed?(:create_team)).to be(true) }
      at(closes) { expect(access.allowed?(:create_team)).to be(true) }
    end

    it "may not create a team when full or after registration closes" do
      at(zone.local(2027, 1, 15)) do
        fill_race
        expect(access.allowed?(:create_team)).to be(false)
      end
      at(closes + 1.second) { expect(access.allowed?(:create_team)).to be(false) }
    end

    it "may not create a team before registration opens" do
      at(opens - 1.second) { expect(access.allowed?(:create_team)).to be(false) }
    end

    it "may still edit a team and delete one when the race is full, but not after close" do
      at(zone.local(2027, 1, 15)) do
        fill_race
        expect(access.allowed?(:edit_team)).to be(true)
        expect(access.allowed?(:delete_team)).to be(true)
      end
      at(closes + 1.second) do
        expect(access.allowed?(:edit_team)).to be(false)
        expect(access.allowed?(:delete_team)).to be(false)
      end
    end

    it "may edit people while open and in the final-edits window, not after" do
      at(zone.local(2027, 1, 15)) { expect(access.allowed?(:edit_people)).to be(true) }
      at(closes + 1.day) { expect(access.allowed?(:edit_people)).to be(true) }
      at(final_edits) { expect(access.allowed?(:edit_people)).to be(true) }
      at(final_edits + 1.second) { expect(access.allowed?(:edit_people)).to be(false) }
    end

    it "may pay while open and not full" do
      at(zone.local(2027, 1, 15)) { expect(access.allowed?(:pay)).to be(true) }
    end

    it "may not pay when the race is full, even if the team already paid a fee" do
      team = FactoryBot.build(:team, race: race)
      at(zone.local(2027, 1, 15)) do
        fill_race
        expect(described_class.new(user: racer, race: race, team: team).allowed?(:pay)).to be(false)
      end
    end

    it "may not pay after registration closes" do
      at(closes + 1.second) { expect(access.allowed?(:pay)).to be(false) }
    end

    it "is not staff and is never allowed via a pass" do
      expect(access.staff?).to be(false)
      expect(access.via_pass?(:create_team)).to be(false)
    end
  end

  describe "an admin or operator" do
    it "may create a team and pay when the race is full and closed" do
      at(closes + 1.day) do
        fill_race
        [operator, admin].each do |user|
          expect(access(user).staff?).to be(true)
          expect(access(user).allowed?(:create_team)).to be(true)
          expect(access(user).allowed?(:pay)).to be(true)
          expect(access(user).allowed?(:edit_team)).to be(true)
          expect(access(user).allowed?(:delete_team)).to be(true)
        end
      end
    end

    it "may edit people only until final edits close, like everyone else" do
      at(final_edits + 1.second) { expect(access(operator).allowed?(:edit_people)).to be(false) }
    end
  end

  describe "#to_h in the final-edits window" do
    it "lets a racer edit racers but not add them, and staff add them" do
      at(closes + 1.day) do
        expect(access.to_h).to include(add_racers: false, edit_racers: true, edit_team: false, delete_team: false)
        expect(access(operator).to_h).to include(add_racers: true, edit_racers: true, delete_team: true)
      end
    end
  end

  it "does not treat a refunder as staff" do
    at(closes + 1.day) do
      expect(access(refunder).staff?).to be(false)
      expect(access(refunder).allowed?(:create_team)).to be(false)
    end
  end

  it "raises ArgumentError for an unknown action" do
    expect { access.allowed?(:fly) }.to raise_error(ArgumentError)
  end

  describe "#to_h" do
    it "reports each page permission, and edit_questions also needs a JSONForm" do
      at(zone.local(2027, 1, 15)) do
        expect(access.to_h).to eq(edit_team: true, add_racers: true, edit_racers: true, set_captain: true,
                                  edit_questions: false, pay: true, delete_team: true)
        race.jsonform = "{}"
        expect(access.to_h[:edit_questions]).to be(true)
        fill_race
        expect(access.to_h).to include(edit_team: true, pay: false)
      end
    end
  end
end
