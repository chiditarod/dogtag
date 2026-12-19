# frozen_string_literal: true

module Cartographer
  module Distances
    KM_PER_MILE = 1.60934
    MILES_PER_KM = 0.621371

    module_function

    def m_to_s(meters, unit = nil)
      return "?" if meters.nil?

      value = meters.to_f
      case unit&.to_s
      when "mi"
        "#{m_to_mi(value).round(2)} mi"
      when "km"
        "#{(value / 1000.0).round(2)} km"
      else
        "#{meters} m"
      end
    end

    def mi_to_m(miles)
      mi_to_km(miles) * 1000.0
    end

    def mi_to_km(miles)
      miles.to_f * KM_PER_MILE
    end

    def km_to_mi(kilometers)
      kilometers.to_f * MILES_PER_KM
    end

    def m_to_mi(meters)
      km_to_mi(meters.to_f / 1000.0)
    end

    def m_to_unit(meters, unit)
      unit.to_s == "km" ? meters.to_f / 1000.0 : m_to_mi(meters.to_f)
    end
  end
end
