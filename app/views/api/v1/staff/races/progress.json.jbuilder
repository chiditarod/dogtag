# frozen_string_literal: true

iso = ->(time) { time.utc.iso8601 }
counts = ->(row) { { created: row[:created], finalized: row[:finalized] } }

json.progress do
  json.now iso.call(@progress[:now])
  json.extract! @progress, :time_zone, :max_teams, :closed
  json.closes_on @progress[:closes_on]&.iso8601
  json.totals counts.call(@progress[:totals])
  json.recent do
    %i[hour day week].each { |period| json.set! period, counts.call(@progress[:recent][period]) }
  end
  json.series do
    %i[hour day week].each do |period|
      json.set! period, @progress[:series][period] do |bucket|
        json.start iso.call(bucket[:start])
        json.end iso.call(bucket[:end])
        json.merge! counts.call(bucket)
      end
    end
    json.since_opening @progress[:series][:since_opening] do |day|
      json.date day[:date].iso8601
      json.merge! counts.call(day)
    end
  end
end
