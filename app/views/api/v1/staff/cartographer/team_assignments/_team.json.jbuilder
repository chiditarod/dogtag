# frozen_string_literal: true

json.id team.id
json.name team.name
json.library_name team.library_name
json.assigned_team_number team.assigned_team_number
json.bib_number team.bib_number
json.display_number team.display_number
json.finalized team.finalized == true
json.route_id route&.id
json.route_name route&.name
json.collaborating team.collaborating
json.new_team team.new_team
json.other_buddies team.other_buddies

if defined?(@buddy_info) && @buddy_info
  info = @buddy_info.fetch(team.id)
  json.buddies info[:buddies]
  json.named_by info[:named_by]
  json.split_buddy_ids info[:split_buddy_ids]
end

if defined?(@filter_values_by_team_id) && @filter_values_by_team_id
  json.filter_values @filter_values_by_team_id.fetch(team.id, {})
end
