# frozen_string_literal: true

# A card charge sent to Stripe whose outcome the app has not recorded yet, one per team and fee.
# Payments::ChargeTeam writes it before Stripe::Charge.create and removes it once the charge is recorded or
# Stripe has answered that nothing was charged. If the answer is lost (a timeout, or the web worker killed
# mid-request), the row stays, and the next payment for the team and fee sends the same idempotency key and
# parameters, so Stripe returns the first charge instead of charging the card again.
class ChargeAttempt < ApplicationRecord
  # Stripe keeps idempotency keys for at least 24 hours. Older attempts are settled by looking the charge up.
  REPLAY_WINDOW = 23.hours

  belongs_to :team
  belongs_to :requirement
  belongs_to :user, optional: true

  # Deploy window: from the push until CreateChargeAttempts has run, payments charge as before, unrecorded.
  def self.available? = table_exists?

  # Saved (when the table exists) before the card is charged.
  def self.start(team:, requirement:, user:, charge_params:)
    attempt = new(team:, requirement:, user:, idempotency_key: "charge-#{SecureRandom.uuid}",
                  stripe_params: JSON.generate(charge_params))
    attempt.save! if available?
    attempt
  end

  # Exactly the parameters of the first request: Stripe refuses a replayed key with different ones.
  def charge_params = JSON.parse(stripe_params).symbolize_keys

  def customer_id = charge_params[:customer]

  def amount = charge_params[:amount]

  def replayable? = created_at.nil? || created_at > REPLAY_WINDOW.ago

  def discard
    destroy! if persisted?
  end
end
