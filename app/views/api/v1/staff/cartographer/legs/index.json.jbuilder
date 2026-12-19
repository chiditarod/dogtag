# frozen_string_literal: true

json.count @total_count
json.legs @legs do |leg|
  json.id leg.id
  json.start do
    json.id leg.start.id
    json.name leg.start.name
  end
  json.finish do
    json.id leg.finish.id
    json.name leg.finish.name
  end
  json.distance leg.distance
  json.created_at leg.created_at&.iso8601
end
