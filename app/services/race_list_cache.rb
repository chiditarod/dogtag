# frozen_string_literal: true

# Keeps the rendered body of GET /api/v1/races for a few seconds, so the crowd of tabs that asks
# when a registration opens costs one render per cache, not one per tab. The body holds no
# per-viewer data (see api/v1/races/_race.json.jbuilder): keep it that way, or this cache would
# hand one viewer's data to everyone.
#
# An entry never outlives TTL, nor the next moment the list changes by the clock alone (a race's
# registration opening or closing, its race time, a fee's next price), so the opening is never
# hidden behind a stale "not yet open". Other changes (a team finalizing, a staff edit made on
# another dyno or by a worker) can show up to TTL late. Race, requirement and tier commits clear
# the entry, which reaches only this store.
#
# The store is Rails.cache: the file store under tmp/cache in production (shared by the Unicorn
# processes of one dyno), the null store in test (nothing is cached unless a spec sets `store`)
# and in development unless caching is toggled on with `bin/rails dev:cache`.
class RaceListCache
  KEY = "api/v1/races/index"
  TTL = 3.seconds

  class << self
    attr_writer :store

    def store = @store || Rails.cache

    # Returns the cached body, or yields for `[body, races]` (the races the body lists, with their
    # requirements and tiers loaded) and caches that body.
    def fetch
      cached = store.read(KEY)
      return cached if cached

      started = Time.current
      body, races = yield
      expires_at = [started + TTL, next_change(races, after: started)].compact.min
      store.write(KEY, body, expires_at:) if expires_at > Time.current
      body
    end

    def clear = store.delete(KEY)

    private

    # The first moment from `after` on at which the list could render differently by the clock alone
    # (`after` itself included: a tier whose begin_at is exactly now changes the price right after).
    def next_change(races, after:)
      races.flat_map { |race| moments(race) }.compact.select { |time| time >= after }.min
    end

    def moments(race)
      tiers = race.requirements.grep(PaymentRequirement).flat_map { |requirement| requirement.tiers.map(&:begin_at) }
      [race.registration_open, race.registration_close, race.race_datetime, *tiers]
    end
  end
end
