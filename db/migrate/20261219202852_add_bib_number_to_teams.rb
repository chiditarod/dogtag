# frozen_string_literal: true

class AddBibNumberToTeams < ActiveRecord::Migration[8.0]
  disable_ddl_transaction!

  def change
    add_column :teams, :bib_number, :integer, if_not_exists: true
    add_index :teams, %i[race_id bib_number],
              unique: true,
              where: "bib_number IS NOT NULL",
              algorithm: :concurrently,
              if_not_exists: true,
              name: "index_teams_on_race_id_and_bib_number"
  end
end
