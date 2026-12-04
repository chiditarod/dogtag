require "spec_helper"
require Rails.root.join("db/migrate/20261130162109_add_user_foreign_key_to_teams")

describe AddUserForeignKeyToTeams do
  let(:connection) { ActiveRecord::Base.connection }

  def user_key
    connection.foreign_keys(:teams).find { |key| key.to_table == "users" }
  end

  # Starts from the database before the migration: no key, and a team whose account was deleted.
  it "adds the key NOT VALID over an orphaned team without touching it" do
    orphan = FactoryBot.create(:team, name: "Left Behind")
    owner_id = orphan.user_id
    connection.remove_foreign_key :teams, :users
    User.unscoped.where(id: owner_id).delete_all

    migration = described_class.new
    migration.suppress_messages { migration.add_user_foreign_key }

    expect(user_key).to have_attributes(column: "user_id", on_delete: nil)
    expect(user_key.validated?).to be(false)
    expect(Team.find(orphan.id)).to have_attributes(name: "Left Behind", user_id: owner_id)
  end

  it "leaves the key NOT VALID in the loaded schema" do
    expect(user_key.validated?).to be(false)
  end
end
