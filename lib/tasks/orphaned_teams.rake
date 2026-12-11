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

  # Read-only. Run against a production dump before deploying the unique index on
  # (race_id, assigned_team_number); the migration fails while this lists anything.
  desc "List races where two teams share a team number; exits 1 if any (read-only)"
  task duplicate_team_numbers: :environment do
    duplicates = DuplicateTeamNumbers.call
    if duplicates.empty?
      puts "No duplicate team numbers."
    else
      duplicates.each do |row|
        ids = row[:team_ids].join(", ")
        puts "race #{row[:race_id]}: team number #{row[:assigned_team_number]} used by teams #{ids}"
      end
      exit 1
    end
  end
end
