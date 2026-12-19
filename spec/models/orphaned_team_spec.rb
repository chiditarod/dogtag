require "spec_helper"

# Teams whose account was deleted before teams.user_id had its (NOT VALID) foreign key. Postgres re-checks
# the key on an UPDATE that leaves user_id unchanged only when the row was already written in the same
# transaction, which every row in a transactional test is. So this group commits its rows, and removes them
# by id afterwards.
describe "Team whose account was deleted", type: :model do
  self.use_transactional_tests = false

  # A unique name, so a race left behind by an interrupted run never collides with the factory sequence.
  let(:race) { FactoryBot.create(:race, name: "Race orphan #{SecureRandom.hex(4)}", people_per_team: 3) }
  let(:team) { FactoryBot.create(:team, :with_enough_people, race: race) }

  before do
    # Remember the ids before anything else can fail, so `after` never builds rows again.
    @race_id = race.id
    @team_id = team.id
    # Delete the account as legacy deletes did: session_replication_role skips the key's triggers, for this
    # connection only, so other sessions sharing the database are unaffected.
    connection = ActiveRecord::Base.connection
    connection.execute("SET session_replication_role = replica")
    User.unscoped.where(id: team.user_id).delete_all
  ensure
    connection&.execute("SET session_replication_role = DEFAULT")
  end

  after do
    Person.where(team_id: @team_id).delete_all if @team_id
    Team.where(id: @team_id).delete_all if @team_id
    Requirement.where(race_id: @race_id).delete_all if @race_id
    Race.where(id: @race_id).delete_all if @race_id
  end

  it "can still be renamed and have a racer edited" do
    expect(User.exists?(team.user_id)).to be(false)

    team.update_columns(name: "Renamed Orphan")
    team.people.order(:id).last.update!(experience: 3)

    expect(team.reload.name).to eq("Renamed Orphan")
  end

  # Each racer's after_destroy rewrote the team's new_team flag. The second write to the same row in one
  # transaction re-checks the key, so a team with two or more racers could not be deleted.
  # Removing the captain nullifies teams.captain_id (one write); the new-team refresh then writes the row
  # only when the flag changes, so the roster's remaining experience keeps it to that one write.
  it "can have its captain racer removed" do
    captain = Person.find(team.captain_id)
    captain.destroy!

    expect(team.reload.captain_id).to be_nil
    expect(team.people.count).to eq(2)
  end

  it "can be deleted with its racers" do
    team.destroy!

    expect(Team.exists?(team.id)).to be(false)
    expect(Person.where(team_id: team.id)).to be_empty
  end

  it "can have its bib number assigned via Cartographer::AssignBibNumber" do
    result = Cartographer::AssignBibNumber.call(race: race, team_id: team.id, bib_number: 42)

    expect(result.ok).to be(true)
    expect(team.reload.bib_number).to eq(42)
  end
end
