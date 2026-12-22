# frozen_string_literal: true

json.id location.id
json.name location.name
json.street_address location.street_address
json.city location.city
json.state location.state
json.zip location.zip
json.country location.country
json.lat location.lat
json.lng location.lng
json.max_capacity location.max_capacity
json.ideal_capacity location.ideal_capacity
json.full_address location.full_address
json.geocoded location.geocoded?
json.created_at location.created_at&.iso8601
json.updated_at location.updated_at&.iso8601
