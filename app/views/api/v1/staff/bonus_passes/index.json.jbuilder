# frozen_string_literal: true

json.can_edit @can_edit
json.races @races do |race|
  json.race do
    json.extract! race, :id, :name, :final_edits_close, :time_zone
  end
  json.passes(@passes_by_race.fetch(race.id, [])) do |pass|
    json.partial! "api/v1/staff/bonus_passes/pass", pass: pass
  end
end
