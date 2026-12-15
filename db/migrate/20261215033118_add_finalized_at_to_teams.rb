# frozen_string_literal: true

class AddFinalizedAtToTeams < ActiveRecord::Migration[8.0]
  def up
    add_column :teams, :finalized_at, :datetime
    backfill_finalized_at
  end

  def down
    remove_column :teams, :finalized_at
  end

  # Idempotent: only fills rows that have no finalized_at yet.
  def backfill_finalized_at
    execute <<~SQL.squish
      UPDATE teams SET finalized_at = notified_at
      WHERE finalized AND finalized_at IS NULL AND notified_at IS NOT NULL
    SQL
  end
end
