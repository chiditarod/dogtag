# frozen_string_literal: true

class AddUniqueTeamNumberIndex < ActiveRecord::Migration[8.0]
  disable_ddl_transaction!

  # Fails while two teams in a race share a number: run `rake db:duplicate_team_numbers` first.
  def change
    add_index :teams, %i[race_id assigned_team_number],
              unique: true,
              where: "assigned_team_number IS NOT NULL",
              algorithm: :concurrently,
              name: "index_teams_on_race_and_team_number"
  end
end
