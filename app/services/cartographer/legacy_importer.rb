# frozen_string_literal: true

require "base64"

module Cartographer
  class LegacyImporter
    Result = Struct.new(:dry_run, :created, :skipped, keyword_init: true)

    COUNTERS = %i[locations legs route_plans logos routes incomplete_routes].freeze

    def self.call(payload, target_race_id: nil, apply: false)
      new(payload, target_race_id: target_race_id, apply: apply).call
    end

    def initialize(payload, target_race_id:, apply:)
      @payload = payload.to_h.deep_stringify_keys
      @target_race_id = target_race_id
      @apply = apply == true
      @created = COUNTERS.index_with(0)
      @skipped = COUNTERS.index_with(0)
      @locations_by_name = {}
      @locations_by_legacy_id = {}
      @legs_by_legacy_id = {}
      @legs_by_pair = {}
      @mirror_leg_pairs = Set.new
    end

    def call
      target_race = resolve_target_race

      ActiveRecord::Base.transaction do
        import_locations(Array(@payload["locations"]))
        import_legs(Array(@payload["legs"]))
        import_route_plans(Array(@payload["route_plans"]), target_race) if target_race
        raise ActiveRecord::Rollback unless @apply
      end

      Result.new(dry_run: !@apply, created: @created, skipped: @skipped)
    end

    private

    def resolve_target_race
      plans = Array(@payload["route_plans"])
      return nil if plans.empty?
      raise ArgumentError, "target_race_id is required when importing route_plans" if @target_race_id.blank?

      Race.find_by(id: @target_race_id) || raise(ArgumentError, "Race #{@target_race_id} not found")
    end

    def import_locations(rows)
      rows.each do |raw|
        data = raw.deep_stringify_keys
        name = data["name"].to_s.strip
        raise ArgumentError, "Location name is required" if name.empty?

        location = Cartographer::Location.find_by(name: name)
        if location
          @skipped[:locations] += 1
        else
          location = Cartographer::Location.create!(
            name: name,
            max_capacity: data.fetch("max_capacity", 0).to_i,
            ideal_capacity: data.fetch("ideal_capacity", 0).to_i,
            street_address: data["street_address"].presence,
            city: data["city"].presence,
            state: data["state"].presence,
            zip: data["zip"].to_s.strip.presence,
            country: data["country"].presence,
            lat: data["lat"],
            lng: data["lng"]
          )
          @created[:locations] += 1
        end

        @locations_by_name[name] = location
        @locations_by_legacy_id[data["id"].to_s] = location if data["id"].present?
      end
    end

    def import_legs(rows)
      rows.each do |raw|
        data = raw.deep_stringify_keys
        start_loc = resolve_location(name: data["start_name"], legacy_id: data["start_id"])
        finish_loc = resolve_location(name: data["finish_name"], legacy_id: data["finish_id"])
        raise ArgumentError, "Leg references unknown location: #{data.inspect}" unless start_loc && finish_loc

        leg = Cartographer::Leg.find_by(start_id: start_loc.id, finish_id: finish_loc.id)
        if leg
          if @mirror_leg_pairs.delete?([start_loc.id, finish_loc.id])
            leg.update!(distance: data.fetch("distance").to_f)
            @created[:legs] += 1
          else
            @skipped[:legs] += 1
          end
        else
          mirror_existed = Cartographer::Leg.exists?(start_id: finish_loc.id, finish_id: start_loc.id)
          leg = Cartographer::Leg.create!(
            start: start_loc,
            finish: finish_loc,
            distance: data.fetch("distance").to_f
          )
          @mirror_leg_pairs.add([finish_loc.id, start_loc.id]) unless mirror_existed || start_loc.id == finish_loc.id
          @created[:legs] += 1
        end

        record_leg(leg, legacy_id: data["id"])
      end
    end

    def record_leg(leg, legacy_id: nil)
      @legs_by_pair[[leg.start_id, leg.finish_id]] = leg
      @legs_by_legacy_id[legacy_id.to_s] = leg if legacy_id.present?
      leg
    end

    def import_route_plans(rows, target_race)
      rows.each do |raw|
        data = raw.deep_stringify_keys
        plan = find_or_create_route_plan(data, target_race)
        import_logo(plan, data["logo"]) if data["logo"].present?
        import_routes(plan, Array(data["routes"]))
      end
    end

    def find_or_create_route_plan(data, target_race)
      name = data["name"].to_s.strip
      raise ArgumentError, "Route plan name is required" if name.empty?

      existing = Cartographer::RoutePlan.find_by(race_id: target_race.id, name: name)
      if existing
        @skipped[:route_plans] += 1
        return existing
      end

      start_loc = resolve_location(name: data["start_name"], legacy_id: data["start_id"])
      finish_loc = resolve_location(name: data["finish_name"], legacy_id: data["finish_id"])
      unless start_loc && finish_loc
        raise ArgumentError, "Route plan #{name.inspect} references unknown start or finish location"
      end

      plan = Cartographer::RoutePlan.create!(
        race: target_race,
        name: name,
        active: false,
        start: start_loc,
        finish: finish_loc,
        num_stops: data.fetch("num_stops", 0).to_i,
        min_total_distance: data.fetch("min_total_distance", 0).to_f,
        max_total_distance: data.fetch("max_total_distance", 0).to_f,
        min_leg_distance: data.fetch("min_leg_distance", 0).to_f,
        max_leg_distance: data.fetch("max_leg_distance", 0).to_f,
        distance_unit: normalize_distance_unit(data["distance_unit"]),
        extra_timecards: data.fetch("extra_timecards", 0).to_i,
        blank_checkin_cards: data.fetch("blank_checkin_cards", 0).to_i,
        checkin_card_content: data["checkin_card_content"]
      )
      attach_plan_locations(plan, data, start_loc, finish_loc)
      @created[:route_plans] += 1
      plan
    end

    def attach_plan_locations(plan, data, start_loc, finish_loc)
      locations = [start_loc, finish_loc]
      Array(data["location_names"]).each do |loc_name|
        loc = resolve_location(name: loc_name)
        locations << loc if loc
      end
      Array(data["location_ids"]).each do |legacy_id|
        loc = resolve_location(legacy_id: legacy_id)
        locations << loc if loc
      end
      plan.locations = locations.uniq
    end

    def import_logo(plan, raw_logo)
      if plan.logo.present?
        @skipped[:logos] += 1
        return
      end

      logo_data = raw_logo.deep_stringify_keys
      encoded = logo_data["data_base64"].to_s
      raise ArgumentError, "Logo data_base64 is required" if encoded.empty?

      plan.create_logo!(
        filename: logo_data["filename"].presence || "logo.png",
        content_type: logo_data["content_type"].presence || "image/png",
        data: Base64.decode64(encoded)
      )
      @created[:logos] += 1
    end

    def import_routes(plan, rows)
      rows.each do |raw|
        data = raw.deep_stringify_keys
        unless data["complete"] == true
          @skipped[:incomplete_routes] += 1
          next
        end

        legs = resolve_route_legs(data)
        raise ArgumentError, "Complete route #{data["name"].inspect} has no resolvable legs" if legs.empty?

        fingerprint = Cartographer::Route.fingerprint_for_leg_ids(legs.map(&:id))
        if plan.routes.exists?(leg_sequence_fingerprint: fingerprint)
          @skipped[:routes] += 1
          next
        end

        custom = data["custom"] == true
        route = plan.routes.build(
          name: data["name"].presence,
          notes: data["notes"].presence,
          selected: data["selected"] == true,
          rarity_score: data["rarity_score"],
          custom: custom,
          complete: true,
          leg_threshold_crossed: !custom
        )
        legs.each_with_index do |leg, index|
          route.legs_routes.build(leg: leg, position: index + 1)
        end
        route.save!
        @created[:routes] += 1
      end
    end

    def resolve_route_legs(data)
      if data["legs"].is_a?(Array)
        ordered = data["legs"].map(&:deep_stringify_keys).sort_by.with_index do |entry, index|
          [entry["position"] || entry["order"] || index, index]
        end
        return ordered.map { |entry| resolve_leg(entry) }
      end

      Array(data["leg_ids"]).map do |legacy_id|
        @legs_by_legacy_id[legacy_id.to_s] || raise(ArgumentError, "Unknown legacy leg_id: #{legacy_id}")
      end
    end

    def resolve_leg(entry)
      start_loc = resolve_location(name: entry["start_name"], legacy_id: entry["start_id"])
      finish_loc = resolve_location(name: entry["finish_name"], legacy_id: entry["finish_id"])
      if start_loc && finish_loc
        found = @legs_by_pair[[start_loc.id, finish_loc.id]] ||
                Cartographer::Leg.find_by(start_id: start_loc.id, finish_id: finish_loc.id)
        return record_leg(found) if found
      end

      return @legs_by_legacy_id[entry["id"].to_s] if entry["id"].present? && @legs_by_legacy_id.key?(entry["id"].to_s)

      raise ArgumentError, "Route references unknown leg: #{entry.inspect}"
    end

    def resolve_location(name: nil, legacy_id: nil)
      if name.present?
        clean = name.to_s.strip
        @locations_by_name[clean] ||= Cartographer::Location.find_by(name: clean)
      elsif legacy_id.present?
        @locations_by_legacy_id[legacy_id.to_s]
      end
    end

    def normalize_distance_unit(raw)
      return :km if raw.to_s == "km" || raw == 1

      :mi
    end
  end
end
