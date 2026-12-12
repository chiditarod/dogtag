# Copyright (C) 2014 Devin Breen
# This file is part of dogtag <https://github.com/chiditarod/dogtag>.
#
# dogtag is free software: you can redistribute it and/or modify
# it under the terms of the GNU General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# dogtag is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with dogtag.  If not, see <http://www.gnu.org/licenses/>.
# Warn rather than raise so rake tasks, asset precompile, and console work without Stripe keys.
unless Rails.env.test? || (ENV["STRIPE_PUBLISHABLE_KEY"] && ENV["STRIPE_SECRET_KEY"])
  Rails.logger.warn "STRIPE_PUBLISHABLE_KEY and STRIPE_SECRET_KEY are not set; Stripe payments will not work."
end

Rails.configuration.stripe = {
  :publishable_key => ENV['STRIPE_PUBLISHABLE_KEY'],
  :secret_key      => ENV['STRIPE_SECRET_KEY']
}

Stripe.api_key = Rails.configuration.stripe[:secret_key]

# The Stripe account's API version. stripe 1.58 sends no Stripe-Version header, so calls use the account default;
# later gem versions send their own pin. Setting it here keeps the API version fixed across gem bumps. Raise it in
# its own change, after the gem upgrade, never in the same one.
Stripe.api_version = "2015-01-26"

# stripe 1.58 waits 30 s to connect and 80 s to read by default, far past Unicorn's worker timeout
# (config/unicorn.rb), so a worker waiting on a slow charge could be killed after Stripe had charged the card
# but before anything was recorded. Fail a slow call inside that budget instead, so the app sees the error and
# keeps the charge attempt (Payments::ChargeTeam) for the next payment to replay.
Stripe.open_timeout = 5
Stripe.read_timeout = 10

# Retry a dropped connection or timeout once. stripe-ruby resends the same Idempotency-Key header on the retry
# (ours for charges and refunds, a generated one for other POSTs), so a retry never charges or refunds twice.
Stripe.max_network_retries = 1
