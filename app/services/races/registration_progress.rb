# frozen_string_literal: true

# Registration pace for one race: teams created and finalized per time bucket.
#
# - series[:hour|:day|:week] are trailing windows ending at now (see WINDOWS); each series sums
#   exactly to its recent count.
# - series[:since_opening] is cumulative per calendar day in the race's time zone.
# - closed is true once registration has closed (Race#registration_status); closes_on is the last day
#   of registration in the race's zone, for the chart's marker: a close at exactly midnight is the
#   day before, as the deadline reads everywhere else (DateHelper.deadline_display_time).
# - A finalized team with no finalized_at (finalized before it was recorded) counts in the totals
#   and in since_opening from the first day, but in no window.
module Races
  class RegistrationProgress
    WINDOWS = { hour: [12, 5.minutes], day: [24, 1.hour], week: [7, 24.hours] }.freeze

    def initialize(race, now: Time.current)
      @race = race
      @now = now
    end

    def to_h
      buckets = WINDOWS.to_h { |name, (count, size)| [name, buckets_for(count, size)] }
      {
        now: now,
        time_zone: race.time_zone,
        max_teams: race.max_teams,
        closed: race.registration_status == :closed,
        closes_on: closes_on,
        totals: { created: created_times.size, finalized: finalized_at_values.size },
        recent: buckets.transform_values { |list| tally(list) },
        series: buckets.merge(since_opening: since_opening)
      }
    end

    private

    attr_reader :race, :now

    def closes_on
      close = race.registration_close&.in_time_zone(Time.find_zone!(race.time_zone))
      close && DateHelper.deadline_display_time(close).to_date
    end

    def tally(list)
      { created: list.sum { it[:created] }, finalized: list.sum { it[:finalized] } }
    end

    def rows
      @rows ||= race.teams.pluck(:created_at, :finalized, :finalized_at)
    end

    def created_times
      @created_times ||= rows.map(&:first)
    end

    # Times of finalized teams; nil for those finalized before finalized_at existed.
    def finalized_at_values
      @finalized_at_values ||= rows.select { |_, finalized, _| finalized }.map(&:last)
    end

    def finalized_times
      @finalized_times ||= finalized_at_values.compact
    end

    def buckets_for(count, size)
      Array.new(count) do |i|
        from = now - ((count - i) * size)
        to = from + size
        last = i == count - 1
        within = ->(t) { t >= from && (t < to || (last && t == to)) }
        { start: from, end: to, created: created_times.count(&within), finalized: finalized_times.count(&within) }
      end
    end

    def since_opening
      zone = Time.find_zone!(race.time_zone)
      first = [race.registration_open, created_times.min].compact.min
      return [] unless first

      start_date = first.in_time_zone(zone).to_date
      last_event = (created_times + finalized_times).max
      limit = [race.final_edits_close, last_event].compact.max
      today = now.in_time_zone(zone).to_date
      end_date = limit ? [limit.in_time_zone(zone).to_date, today].min : today
      undated = finalized_at_values.count(&:nil?)

      (start_date..end_date).map do |date|
        cutoff = date == today ? now : date.in_time_zone(zone).end_of_day
        {
          date: date,
          created: created_times.count { it <= cutoff },
          finalized: undated + finalized_times.count { it <= cutoff }
        }
      end
    end
  end
end
