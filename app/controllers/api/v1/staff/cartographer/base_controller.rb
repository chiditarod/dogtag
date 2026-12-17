# frozen_string_literal: true

# Cartographer staff endpoints (cartographer, admin): 401 when logged out, 403 for racers and
# other staff roles without :cartographer. Never inherit Api::V1::Staff::BaseController here,
# because that base requires :refund on :charges.
module Api
  module V1
    module Staff
      module Cartographer
        class BaseController < Api::V1::BaseController
          before_action :require_api_user!
          before_action { authorize!(:manage, :cartographer) }
        end
      end
    end
  end
end
