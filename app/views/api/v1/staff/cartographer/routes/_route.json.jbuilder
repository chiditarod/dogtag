# frozen_string_literal: true

unit = @route_plan.distance_unit
target_leg_count = @route_plan.num_stops + 1

if @legs_by_route_id
  raw_legs = @legs_by_route_id[route.id] || []
  stops_data = raw_legs.empty? ? [] : [raw_legs.first[1], *raw_legs.pluck(2)]
  meters = raw_legs.sum { |entry| entry[3] }
  total_distance = Cartographer::Distances.m_to_unit(meters, unit).round(2)
  leg_count = raw_legs.size

  json.id route.id
  json.route_plan_id route.route_plan_id
  json.name route.name
  json.complete route.complete
  json.custom route.custom
  json.selected route.selected
  json.rarity_score route.rarity_score&.to_f
  json.notes route.notes
  json.distance total_distance
  json.distance_unit unit
  json.leg_count leg_count
  json.target_leg_count target_leg_count
  json.created_at route.created_at&.iso8601
  json.location_sequence stops_data do |stop_id|
    json.id stop_id
    json.name @locations_by_id[stop_id]
  end
  json.leg_distances raw_legs do |entry|
    json.distance entry[3]
    json.distance_display Cartographer::Distances.m_to_s(entry[3], unit)
  end
else
  ordered_legs = route.ordered_legs
  stops = route.ordered_stops

  json.id route.id
  json.route_plan_id route.route_plan_id
  json.name route.name
  json.complete route.complete
  json.custom route.custom
  json.selected route.selected
  json.rarity_score route.rarity_score&.to_f
  json.notes route.notes
  json.distance route.distance
  json.distance_unit unit
  json.leg_count ordered_legs.size
  json.target_leg_count target_leg_count
  json.created_at route.created_at&.iso8601
  json.location_sequence stops do |stop|
    json.id stop.id
    json.name stop.name
  end
  json.leg_distances ordered_legs do |leg|
    json.distance leg.distance
    json.distance_display Cartographer::Distances.m_to_s(leg.distance, unit)
  end

  if @include_details
    # Computed from the preloaded start/finish columns only: no per-stop queries.
    stop_image_url = lambda do |stop, kind|
      next nil unless stop.lat.present? && stop.lng.present?

      version = stop.updated_at&.to_i
      "/api/v1/staff/cartographer/locations/#{stop.id}/#{kind}#{"?v=#{version}" if version}"
    end

    json.legs ordered_legs do |leg|
      json.id leg.id
      json.start do
        json.id leg.start.id
        json.name leg.start.name
        json.lat leg.start.lat
        json.lng leg.start.lng
        json.geocoded leg.start.lat.present? && leg.start.lng.present?
        json.map_image_url stop_image_url.call(leg.start, "map_image")
        json.street_view_image_url stop_image_url.call(leg.start, "street_view_image")
      end
      json.finish do
        json.id leg.finish.id
        json.name leg.finish.name
        json.lat leg.finish.lat
        json.lng leg.finish.lng
        json.geocoded leg.finish.lat.present? && leg.finish.lng.present?
        json.map_image_url stop_image_url.call(leg.finish, "map_image")
        json.street_view_image_url stop_image_url.call(leg.finish, "street_view_image")
      end
      json.distance leg.distance
      json.distance_display Cartographer::Distances.m_to_s(leg.distance, unit)
    end
    json.map_image_url "/api/v1/staff/cartographer/route_plans/#{route.route_plan_id}/routes/#{route.id}/map_image"
  end
end
