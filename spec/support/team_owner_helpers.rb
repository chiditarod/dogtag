# teams.user_id has a NOT VALID foreign key to users (AddUserForeignKeyToTeams).
module TeamOwnerHelpers
  # Deletes users the way legacy deletes did before the foreign key, leaving their teams orphaned, as some
  # production teams are. `SET LOCAL session_replication_role = replica` skips the key's triggers for the
  # delete only, scoped to the test transaction. Unlike dropping and re-adding the key, it takes no table
  # locks, so other checkouts' runs on a shared test database are not blocked.
  def delete_users_leaving_orphaned_teams(*users)
    connection = ActiveRecord::Base.connection
    raise "needs the test transaction (SET LOCAL)" unless connection.transaction_open?

    connection.execute("SET LOCAL session_replication_role = replica")
    User.unscoped.where(id: users.map(&:id)).delete_all
  ensure
    connection&.execute("SET LOCAL session_replication_role = DEFAULT") if connection&.transaction_open?
  end

  # A team created for `user` between User#deletion_blocker and the delete: the blocker runs for real and
  # finds nothing, then the team arrives, so only the foreign key can stop the delete. Controllers load the
  # user with User.find, which returns this same instance.
  def team_arrives_after_blocker(user)
    allow(User).to receive(:find).and_call_original
    allow(User).to receive(:find).with(user.id.to_s).and_return(user)
    arrived = nil
    allow(user).to receive(:deletion_blocker).and_wrap_original do |original, **kwargs|
      original.call(**kwargs).tap { arrived ||= FactoryBot.create(:team, user: user) }
    end
  end
end

RSpec.configure do |config|
  config.include TeamOwnerHelpers
end
