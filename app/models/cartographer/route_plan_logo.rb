# frozen_string_literal: true

module Cartographer
  class RoutePlanLogo < ApplicationRecord
    include Cartographer::LogoAttachment

    belongs_to :route_plan, class_name: "Cartographer::RoutePlan", inverse_of: :logo

    validates :route_plan_id, uniqueness: true
  end
end
