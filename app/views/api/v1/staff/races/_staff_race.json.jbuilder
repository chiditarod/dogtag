json.extract! race, :id, :name, :race_datetime, :registration_open, :registration_close, :final_edits_close, :time_zone, :max_teams
json.registration_status race.registration_status
json.featured race.headliner?
json.setup_problems race.setup_problems
json.over_limit_by race.over_limit_by
