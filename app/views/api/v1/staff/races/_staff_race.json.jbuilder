json.extract! race, :id, :name, :race_datetime, :registration_open, :registration_close, :final_edits_close, :time_zone, :max_teams
json.registration_status race.registration_status
json.featured race.featured ? true : false
json.setup_problems race.setup_problems
