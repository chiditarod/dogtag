# frozen_string_literal: true

json.results @results do |result|
  json.formatted_address result[:formatted_address]
  json.name result[:name]
  json.street_address result[:street_address]
  json.city result[:city]
  json.state result[:state]
  json.zip result[:zip]
  json.country result[:country]
  json.lat result[:lat]
  json.lng result[:lng]
end
