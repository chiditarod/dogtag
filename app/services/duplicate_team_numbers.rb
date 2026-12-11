# frozen_string_literal: true

# Read-only. Races where two teams share an assigned_team_number (the unique index
# index_teams_on_race_and_team_number cannot be built while any exist).
class DuplicateTeamNumbers
  def self.call(relation = Team.all)
    relation.where.not(assigned_team_number: nil)
            .group(:race_id, :assigned_team_number)
            .having("COUNT(*) > 1")
            .order(:race_id, :assigned_team_number)
            .pluck(:race_id, :assigned_team_number, Arel.sql("ARRAY_AGG(teams.id ORDER BY teams.id)"))
            .map { |race_id, number, ids| { race_id: race_id, assigned_team_number: number, team_ids: ids } }
  end
end
