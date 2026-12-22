# frozen_string_literal: true

namespace :cartographer do
  desc "Import standalone Cartographer JSON export (dry run unless APPLY=1; set RACE_ID=n for route_plans)"
  task :import, [:json_path] => :environment do |_task, args|
    path = args[:json_path].to_s.strip
    abort "Usage: bundle exec rake \"cartographer:import[/path/to/export.json|-]\" [RACE_ID=n] [APPLY=1]" if path.empty?

    raw_json = if path == "-"
                 $stdin.read
               else
                 abort "File not found: #{path}" unless File.exist?(path)

                 File.read(path)
               end
    payload = JSON.parse(raw_json)
    apply = ENV["APPLY"] == "1"
    race_id = ENV["RACE_ID"].presence&.to_i

    result = Cartographer::LegacyImporter.call(payload, target_race_id: race_id, apply: apply)
    mode = result.dry_run ? "DRY RUN (rolled back; pass APPLY=1 to persist)" : "APPLIED"
    puts "Cartographer legacy import: #{mode}"
    puts "Created: #{result.created.map { |k, v| "#{k}=#{v}" }.join(", ")}"
    puts "Skipped: #{result.skipped.map { |k, v| "#{k}=#{v}" }.join(", ")}"
  end

  desc "Print a rails runner export script to execute in the legacy standalone Cartographer app"
  task export_standalone_script: :environment do
    puts <<~RUBY
      # Run inside the legacy standalone Cartographer app:
      #   bundle exec rails runner /path/to/this_script.rb > cartographer_export.json
      #
      # Explicitly omits teams — Dogtag's live DB is the source of truth for teams and racers.
      require "base64"
      require "json"

      locations = Location.order(:id).map do |loc|
        {
          id: loc.id,
          name: loc.name,
          max_capacity: loc.max_capacity,
          ideal_capacity: loc.ideal_capacity,
          street_address: loc.street_address,
          city: loc.city,
          state: loc.state,
          zip: loc.zip,
          country: loc.country,
          lat: loc.lat,
          lng: loc.lng
        }
      end

      loc_names = Location.pluck(:id, :name).to_h

      legs = Leg.order(:id).map do |leg|
        {
          id: leg.id,
          start_name: loc_names.fetch(leg.start_id),
          finish_name: loc_names.fetch(leg.finish_id),
          distance: leg.distance
        }
      end

      route_plans = Race.includes(:locations, :start, :finish).order(:id).map do |race|
        logo = if race.logo.attached?
                 {
                   filename: race.logo.filename.to_s,
                   content_type: race.logo.content_type,
                   data_base64: Base64.strict_encode64(race.logo.download)
                 }
               end

        routes = race.routes.where(complete: true).order(:id).map do |route|
          ordered_legs = LegsRoute.where(route_id: route.id).order(:order).includes(:leg).map do |lr|
            {
              position: lr.order,
              start_name: loc_names.fetch(lr.leg.start_id),
              finish_name: loc_names.fetch(lr.leg.finish_id)
            }
          end

          {
            name: route.name,
            notes: route.notes,
            selected: route.selected == true,
            rarity_score: route.rarity_score&.to_f,
            custom: route.custom == true,
            complete: true,
            legs: ordered_legs
          }
        end

        {
          name: race.name,
          start_name: race.start&.name,
          finish_name: race.finish&.name,
          num_stops: race.num_stops,
          min_total_distance: race.min_total_distance,
          max_total_distance: race.max_total_distance,
          min_leg_distance: race.min_leg_distance,
          max_leg_distance: race.max_leg_distance,
          distance_unit: race.distance_unit,
          extra_timecards: race.extra_timecards,
          blank_checkin_cards: race.blank_checkin_cards,
          checkin_card_content: race.checkin_card_content,
          location_names: race.locations.map(&:name),
          logo: logo,
          routes: routes
        }
      end

      puts JSON.pretty_generate(
        locations: locations,
        legs: legs,
        route_plans: route_plans
      )
    RUBY
  end
end
