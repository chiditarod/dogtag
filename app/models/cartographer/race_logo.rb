# frozen_string_literal: true

module Cartographer
  class RaceLogo < ApplicationRecord
    include Cartographer::LogoAttachment

    belongs_to :race, inverse_of: :cartographer_logo

    validates :race_id, uniqueness: true
  end
end
