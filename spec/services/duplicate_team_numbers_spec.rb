# frozen_string_literal: true

require "spec_helper"

describe DuplicateTeamNumbers do
  it "lists each race and number used by more than one team, ignoring NULL numbers" do
    values = "(1, 7, 11), (1, 7, 10), (2, 3, 12), (2, NULL, 13), (2, NULL, 14)"
    relation = Team.unscoped.from("(VALUES #{values}) AS teams(race_id, assigned_team_number, id)")

    expect(described_class.call(relation)).to eq([{ race_id: 1, assigned_team_number: 7, team_ids: [10, 11] }])
  end

  it "returns nothing when every number is unique within its race" do
    race = FactoryBot.create(:race)
    FactoryBot.create(:team, race: race).update_column(:assigned_team_number, 1) # rubocop:disable Rails/SkipsModelValidations -- test setup writes past validations
    FactoryBot.create(:team, race: race).update_column(:assigned_team_number, 2) # rubocop:disable Rails/SkipsModelValidations -- test setup writes past validations

    expect(described_class.call).to eq([])
  end
end
