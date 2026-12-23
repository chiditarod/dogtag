# frozen_string_literal: true

json.locations @stats[:locations]
json.ungeocoded_locations @stats[:ungeocoded_locations]
json.legs @stats[:legs]
json.route_plans @stats[:route_plans]
json.routes @stats[:routes]
json.complete_routes @stats[:complete_routes]
json.active_plan_selected_routes @stats[:active_plan_selected_routes]
json.active_plan_assigned_teams @stats[:active_plan_assigned_teams]
json.has_exports @stats[:has_exports]
