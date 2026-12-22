# frozen_string_literal: true

require "csv"

module Cartographer
  module RouteCsvExporter
    module_function

    def call(routes, distance_unit:)
      max_legs = routes.map { |r| r.ordered_legs.size }.max || 0
      header = ["Route ID", "Name", "Custom", "Leg Count", "Target Leg Count",
                "Total Distance", "Rarity Score", "Unit", "Start"]
      (1..max_legs).each do |i|
        header << "Leg #{i} Distance"
        header << (i == max_legs ? "Finish" : "Stop #{i}")
      end

      CSV.generate do |csv|
        csv << header
        routes.each { |route| csv << build_row(route, distance_unit, max_legs) }
      end
    end

    def build_row(route, unit, max_legs)
      ordered = route.ordered_legs
      row = [
        route.id || 0,
        SpreadsheetSafe.call(route.name),
        route.custom,
        ordered.size,
        route.target_leg_count,
        route.distance.round(2),
        route.rarity_score.nil? ? "" : route.rarity_score,
        unit,
        ordered.empty? ? "" : SpreadsheetSafe.call(ordered.first.start.to_s)
      ]
      ordered.each do |leg|
        row << Distances.m_to_s(leg.distance, unit)
        row << SpreadsheetSafe.call(leg.finish.to_s)
      end
      ((max_legs - ordered.size) * 2).times { row << "" }
      row
    end
  end
end
