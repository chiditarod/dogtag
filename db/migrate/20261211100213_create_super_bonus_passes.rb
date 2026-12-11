# frozen_string_literal: true

class CreateSuperBonusPasses < ActiveRecord::Migration[8.0]
  def change
    create_table :super_bonus_passes do |t|
      t.references :user, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.references :race, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.references :granted_by, index: false, foreign_key: { to_table: :users, on_delete: :nullify }
      t.text :note
      t.references :team, index: true, foreign_key: { on_delete: :nullify }
      t.datetime :reserved_at
      t.datetime :used_at
      t.datetime :revoked_at
      t.references :revoked_by, index: false, foreign_key: { to_table: :users, on_delete: :nullify }
      t.timestamps
    end

    add_index :super_bonus_passes, %i[user_id race_id]
    add_index :super_bonus_passes, :team_id,
              unique: true,
              name: "index_super_bonus_passes_one_live_per_team",
              where: "used_at IS NULL AND revoked_at IS NULL AND team_id IS NOT NULL"
  end
end
