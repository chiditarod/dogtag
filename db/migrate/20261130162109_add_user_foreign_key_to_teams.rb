# A team must point at a real account. User#deletion_blocker refuses to delete a user who owns a team,
# but it checks and then deletes without a lock, so a team created in between was left pointing at a
# deleted user. Only the database can close that race.
#
# NOT VALID: production has teams whose account was deleted years ago (legacy deletes had no guard).
# Postgres skips the scan of existing rows, so those orphans stay as they are, while every new INSERT,
# every UPDATE that changes user_id and every user DELETE is checked from now on. An UPDATE that leaves
# user_id unchanged is not re-checked unless the row was already written earlier in the same transaction,
# so an orphaned team takes one write per transaction (see CLAUDE.md Known Quirks 13). `rake
# db:orphaned_teams` lists them; once there are none, a later migration runs `validate_foreign_key :teams, :users`.
#
# ON DELETE is the default (NO ACTION): deleting a user who owns a team fails. Never cascade (it would
# delete teams and their payments) or nullify (teams.user_id is required).
class AddUserForeignKeyToTeams < ActiveRecord::Migration[8.0]
  def change
    add_user_foreign_key
  end

  # Public so the spec can add the key over its own orphaned rows without running up or down.
  def add_user_foreign_key
    add_foreign_key :teams, :users, validate: false
  end
end
