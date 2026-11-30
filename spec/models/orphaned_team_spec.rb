require "spec_helper"

# Teams whose account was deleted before teams.user_id had its (NOT VALID) foreign key. Postgres re-checks
# the key on an UPDATE that leaves user_id unchanged only when the row was already written in the same
# transaction, which every row in a transactional test is. So this group commits its rows, and removes them
# by id afterwards.
describe "Team whose account was deleted", type: :model do
  self.use_transactional_tests = false

  let(:race) { FactoryBot.create(:race, people_per_team: 3) }
  let(:team) { FactoryBot.create(:team, :with_enough_people, race: race) }

  before do
    # Delete the account as legacy deletes did: session_replication_role skips the key's triggers, for this
    # connection only, so other sessions sharing the database are unaffected.
    connection = ActiveRecord::Base.connection
    connection.execute("SET session_replication_role = replica")
    User.unscoped.where(id: team.user_id).delete_all
  ensure
    connection&.execute("SET session_replication_role = DEFAULT")
  end

  after do
    Person.where(team_id: team.id).delete_all
    Team.where(id: team.id).delete_all
    Requirement.where(race_id: race.id).delete_all
    Race.where(id: race.id).delete_all
  end

  it "can still be renamed and have a racer edited" do
    expect(User.exists?(team.user_id)).to be(false)

    team.update_columns(name: "Renamed Orphan")
    team.people.order(:id).last.update!(experience: 3)

    expect(team.reload.name).to eq("Renamed Orphan")
  end

  # Each racer's after_destroy rewrote the team's new_team flag. The second write to the same row in one
  # transaction re-checks the key, so a team with two or more racers could not be deleted.
  it "can be deleted with its racers" do
    team.destroy!

    expect(Team.exists?(team.id)).to be(false)
    expect(Person.where(team_id: team.id)).to be_empty
  end
end
