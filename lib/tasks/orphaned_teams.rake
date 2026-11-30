namespace :db do
  # Read-only. Teams whose account was deleted before teams.user_id had a foreign key. The key was added
  # NOT VALID so these rows were left as they are; `validate_foreign_key :teams, :users` (a later migration)
  # succeeds only once this lists none. Deciding what to do with each one is the owner's call.
  desc "List teams whose user_id points at a deleted user (read-only)"
  task orphaned_teams: :environment do
    teams = Team.where.not(user_id: nil)
      .where.not(User.unscoped.where("users.id = teams.user_id").arel.exists)
      .includes(:race)
      .order(:id)

    puts "#{teams.size} orphaned #{"team".pluralize(teams.size)} (user_id set, no such user)"
    teams.each do |team|
      puts [team.id, team.name, team.race&.name || "race #{team.race_id}", "user_id #{team.user_id}",
        team.finalized ? "finalized" : "not finalized"].join("\t")
    end
  end
end
