json.extract! user, :id, :first_name, :last_name, :email, :phone
json.roles user.roles.map(&:to_s)
# Passes that matter now: available or reserved, for races that still take edits. One query.
rows = SuperBonusPass.live
                     .where(user_id: user.id)
                     .joins(:race).where("races.final_edits_close > ?", Time.zone.now)
                     .left_joins(:team)
                     .order(:race_id, :id)
                     .pluck(:race_id, :team_id, "teams.name")
json.bonus_passes(rows.group_by(&:first).map do |race_id, passes|
  {
    race_id:,
    available: passes.count { |_, team_id, _| team_id.nil? },
    reserved: passes.filter_map { |_, team_id, name| { team_id:, team_name: name } if team_id }
  }
end)
