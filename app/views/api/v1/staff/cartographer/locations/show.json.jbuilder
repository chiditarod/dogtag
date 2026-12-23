# frozen_string_literal: true

json.partial! "api/v1/staff/cartographer/locations/location", location: @location

version = @location.updated_at&.to_i
suffix = version ? "?v=#{version}" : ""
base = "/api/v1/staff/cartographer/locations/#{@location.id}"
json.images_version version
json.map_image_url @location.geocoded? ? "#{base}/map_image#{suffix}" : nil
json.street_view_image_url @location.geocoded? ? "#{base}/street_view_image#{suffix}" : nil
json.used_in_route_plans @used_in_route_plans
json.leg_count @leg_count
