# Charges a team's card for a payment requirement and records the completed requirement.
# Shared by the JSON API payment endpoints so every caller enforces the same rules:
# the amount always comes from the requirement's active tier (never from the client), a
# requirement must belong to the team's race, a paid requirement is never charged twice, a racer in a
# full race cannot pay, and a client that shows a price passes it as expected_amount_cents so
# the card is never charged more (or less) than the payer was shown.
#
# Every charge is first saved as a ChargeAttempt with its own Stripe idempotency key. When Stripe's
# answer is lost (a timeout, or the worker killed mid-request), the next payment for the team and fee
# replays that key and records the charge Stripe already made instead of charging the card again.
module Payments
  class ChargeTeam
    Result = Data.define(:ok, :error_code, :message, :completed_requirement)

    def self.call(**) = new(**).call

    # Admins and operators may take payment when a racer could not (closed, full, short roster).
    def self.staff_payer?(user) = user.is_any_of?(:admin, :operator)

    def initialize(user:, team:, requirement:, stripe_token:, stripe_email:, expected_amount_cents: nil,
                   gateway: Payments::StripeGateway.new)
      @user = user
      @gateway = gateway
      @expected_amount_cents = expected_amount_cents
      @team = team
      @requirement = requirement
      @stripe_token = stripe_token
      @stripe_email = stripe_email
    end

    def call
      return failure(:wrong_race) if requirement.race_id != team.race_id
      return failure(:not_payable) unless chargeable?

      refusal = refusal_before_charging
      # An earlier charge may have taken the money already, so it is settled even when this payer may not pay.
      return refusal if refusal && !earlier_attempt?

      with_advisory_lock { settle(refusal) }
    rescue Stripe::CardError => e
      stripe_failure(:card_error, e, e.message)
    rescue Stripe::InvalidRequestError => e
      flag_unknown_charge_outcome(e) if idempotency_error?(e)
      stripe_failure(:stripe_error, e, I18n.t("charges.invalid_request", reason: StripeHelper.exception_to_hash(e)[:reason]))
    rescue Stripe::APIConnectionError => e
      flag_unknown_charge_outcome(e)
      stripe_failure(:stripe_error, e, I18n.t("charges.api_connection", reason: StripeHelper.exception_to_hash(e)[:reason]))
    rescue Stripe::StripeError => e
      flag_unknown_charge_outcome(e)
      stripe_failure(:stripe_error, e, I18n.t("charges.stripe_error"))
    rescue => e
      flag_unknown_charge_outcome(e)
      stripe_failure(:unexpected, e, I18n.t("charges.unexpected"))
    end

    private

    attr_reader :user, :team, :requirement, :stripe_token, :stripe_email, :expected_amount_cents, :gateway

    # Only real payment requirements are charged; mock requirements never reach Stripe.
    def chargeable?
      requirement.is_a?(PaymentRequirement) && !requirement.is_a?(MockPaymentRequirement)
    end

    # Registration must be open with places left, except that admins and operators may take payment
    # any time and a Super Bonus Pass holder until final_edits_close.
    def pay? = access.allowed?(:pay)

    def access = @access ||= RegistrationAccess.new(user:, race: team.race, team:)

    # A payment allowed only through a Super Bonus Pass holds the pass for this team before the card
    # is charged; false when it was taken or revoked meanwhile.
    def pass_reserved?
      !access.via_pass?(:pay) || access.reserve_pass!(team).present?
    end

    def refused_payment
      code = access.pay_refusal
      failure(code, I18n.t("api.errors.#{code}"))
    end

    def refusal_before_charging
      return refused_payment unless pay?

      failure(:roster_incomplete) if roster_incomplete?
    end

    # A team must name all of its racers before paying; staff may take payment regardless.
    def roster_incomplete?
      team.needs_people? && !staff?
    end

    def staff? = self.class.staff_payer?(user)

    # Checked inside the lock, right before charging, so a tier change cannot slip in between.
    def price_changed?(amount)
      !expected_amount_cents.nil? && amount != expected_amount_cents
    end

    # Serializes payments for one team and requirement across processes, so two requests (even with
    # different card tokens) cannot both pass the already-paid check and charge. The same lock guards
    # refunds of the payment (Payments::RefundCharge).
    def with_advisory_lock
      result = Payments::AdvisoryLock.with_lock(team_id: team.id, requirement_id: requirement.id) { yield }
      result.equal?(Payments::AdvisoryLock::HELD) ? failure(:in_progress) : result
    end

    # Runs inside the lock.
    def settle(refusal)
      return already_paid if requirement.completed?(team)

      settle_earlier_attempt || refusal || charge_and_record
    end

    def earlier_attempt? = ChargeAttempt.available? && ChargeAttempt.exists?(team:, requirement:)

    def earlier_attempt = (ChargeAttempt.find_by(team:, requirement:) if ChargeAttempt.available?)

    # An attempt left over once the fee is paid may hide a charge nobody recorded: alert, and drop it so a
    # payment after a reopen starts fresh instead of replaying an old charge.
    def already_paid
      if (attempt = earlier_attempt)
        alert("Dropped an unsettled charge attempt (key #{attempt.idempotency_key}) for team #{team.id}, requirement #{requirement.id}: the fee is already paid. Check Stripe for a charge with this key and refund it if there is one.")
        discard(attempt)
      end
      failure(:already_paid)
    end

    # A Result when an earlier attempt's charge is recorded now, or nil when that attempt charged nothing
    # (or there is none) and this request may charge.
    def settle_earlier_attempt
      attempt = earlier_attempt
      return unless attempt

      charge = attempt.replayable? ? replay(attempt) : find_unrecorded_charge(attempt)
      return record(charge, attempt) if charge

      Rails.logger.info("Charge attempt #{attempt.idempotency_key} for team #{team.id}, requirement #{requirement.id} charged nothing; charging afresh.")
      discard(attempt)
      nil
    end

    # Stripe answers a replayed key with the saved answer of the first request: the charge, or its error.
    # That answer can be stale: the charge may have been refunded since (still_charged), and if the first
    # request ended in a server error, Stripe saved and keeps replaying that error (a stuck key).
    def replay(attempt)
      still_charged(send_charge(attempt), attempt)
    rescue Stripe::CardError, Stripe::InvalidRequestError => e
      raise if idempotency_error?(e)

      nil
    rescue Stripe::APIError => e
      raise unless stuck_key?(e)

      stuck_key_charge(attempt, e)
    end

    # The saved answer still says "not refunded" when staff refunded the unrecorded charge at Stripe before
    # the racer paid again, so the charge is read afresh. A refunded charge is not the payment: nil, and the
    # payer is charged afresh.
    def still_charged(charge, attempt)
      current = gateway.retrieve_charge(charge.id)
      return charge unless current[:refunded] || current[:amount_refunded].to_i.positive?

      alert("Charge #{charge.id} (key #{attempt.idempotency_key}) for team #{team.id}, requirement #{requirement.id} was refunded at Stripe before it was recorded; charging afresh.")
      nil
    end

    # A 5xx (not a 409, which means the first request is still running) saved under the key is replayed
    # until Stripe forgets the key. The charge may still have been made, so look for it before giving up
    # on the key; with none, nil makes the payer charge afresh under a new key.
    def stuck_key?(error) = error.http_status.to_i >= 500

    def stuck_key_charge(attempt, error)
      charge = find_unrecorded_charge(attempt)
      unless charge
        alert("Stripe replayed a server error (#{error.http_status}) for key #{attempt.idempotency_key}, team #{team.id}, requirement #{requirement.id}, and has no charge for it; charging afresh under a new key. If the card shows two charges, refund one.")
      end
      charge
    end

    # Past the replay window Stripe may have forgotten the key, so look for the charge itself.
    def find_unrecorded_charge(attempt)
      recorded = team.all_completed_requirements.where(requirement:).map(&:charge_id)
      since = (attempt.created_at - 5.minutes).to_i
      gateway.charges_since(customer: attempt.customer_id, created_gte: since).find do |charge|
        charge.paid && !charge.refunded && recorded.exclude?(charge.id) && for_this_payment?(charge)
      end
    end

    def for_this_payment?(charge)
      metadata = charge.metadata.respond_to?(:to_hash) ? charge.metadata.to_hash.transform_keys(&:to_s) : {}
      metadata["team_id"].to_s == team.id.to_s && metadata["requirement_id"].to_s == requirement.id.to_s
    end

    def charge_and_record
      amount = requirement.amount_due_cents
      return failure(:no_active_tier) if amount.nil?
      return failure(:price_changed, I18n.t("charges.price_changed", amount: format_cents(amount))) if price_changed?(amount)
      return refused_payment unless pass_reserved?

      customer = Customer.get(user, stripe_token, stripe_email, gateway: gateway)
      unless customer
        Rails.logger.error "Unable to create/retrieve customer from Stripe, User ID: #{user.id}"
        return failure(:customer_failed)
      end

      attempt = ChargeAttempt.start(team:, requirement:, user:, charge_params: charge_params(customer, amount))
      record(send_charge(attempt), attempt)
    end

    def charge_params(customer, amount)
      params = requirement.stripe_params(team)
      {
        customer: customer.id,
        amount: amount,
        description: params[:description],
        metadata: JSON.parse(params[:metadata]),
        currency: "usd"
      }
    end

    # A declined card or a refused request charged nothing, so the attempt goes and the payer may try again
    # (another card). Any other error leaves the outcome unknown and the attempt in place.
    def send_charge(attempt)
      @charge_attempted = true
      gateway.create_charge(attempt.charge_params, idempotency_key: attempt.idempotency_key)
    rescue Stripe::CardError, Stripe::InvalidRequestError => e
      raise if idempotency_error?(e)

      @charge_attempted = false
      discard(attempt)
      raise
    end

    # Stripe refuses a replayed key whose parameters differ; the first request's outcome is still unknown.
    def idempotency_error?(error)
      body = error.respond_to?(:json_body) && error.json_body
      body.is_a?(Hash) && body.dig(:error, :type) == "idempotency_error"
    end

    # The card has been charged. A failure here must never be silent: the charge id is logged
    # so the money can be refunded by hand. The attempt stays until the charge is recorded, so paying
    # again replays it and records the same charge.
    def record(charge, attempt)
      payer = attempt.user || user
      cr = requirement.complete(team.id, payer, "customer_id" => attempt.customer_id, "charge_id" => charge.id, "amount" => attempt.amount)
      if cr
        discard(attempt)
        return success(cr)
      end

      if requirement.completed?(team)
        log_duplicate_charge(charge)
        discard(attempt)
        failure(:duplicate_charge)
      else
        alert("Charged but not recorded: charge #{charge.id} for team #{team.id}, requirement #{requirement.id}, user #{payer.id}. Paying again records it; otherwise refund or record it manually.")
        failure(:unexpected)
      end
    rescue ActiveRecord::RecordNotUnique
      log_duplicate_charge(charge)
      discard(attempt)
      failure(:duplicate_charge)
    rescue => e
      # An after_commit listener (e.g. team finalization) can raise after the record was committed.
      if (recorded = recorded_for(charge))
        alert("Charge #{charge.id} was recorded for team #{team.id}, requirement #{requirement.id}, but a step after saving raised #{e.class}: #{e.message}")
        discard(attempt)
        success(recorded)
      else
        alert("Charged but not recorded (#{e.class}: #{e.message}): charge #{charge.id} for team #{team.id}, requirement #{requirement.id}, user #{user.id}. Paying again records it; otherwise refund or record it manually.")
        failure(:unexpected)
      end
    end

    # A leftover attempt is harmless once the fee is recorded (already_paid drops it), so a failure to
    # delete it never changes the result.
    def discard(attempt)
      attempt.discard
    rescue => e
      Rails.logger.error("Could not delete charge attempt #{attempt.idempotency_key} for team #{team.id}, requirement #{requirement.id}: #{e.class}: #{e.message}")
    end

    # The completed requirement for this very charge, if it was committed.
    def recorded_for(charge)
      cr = requirement.cr_for(team)
      cr if cr&.metadata&.dig("charge_id") == charge.id
    rescue StandardError
      nil
    end

    # A timeout or connection error while creating the charge does not tell us whether the card was
    # charged. The charge attempt stays, so the next payment for this team and fee replays its idempotency
    # key and records the charge if there was one; until then, log enough to reconcile in Stripe.
    def flag_unknown_charge_outcome(exception)
      return unless @charge_attempted

      alert("Charge outcome unknown (#{exception.class}: #{exception.message}) for team #{team.id}, requirement #{requirement.id}, user #{user.id}. Paying again records the charge if Stripe made it; otherwise check Stripe for a charge with this team_id/requirement_id metadata and record or refund it.")
    end

    def log_duplicate_charge(charge)
      alert("Duplicate charge #{charge.id} for team #{team.id}, requirement #{requirement.id}, user #{user.id}: a concurrent request already completed this requirement. Refund this charge.")
    end

    def format_cents(cents) = ActiveSupport::NumberHelper.number_to_currency(cents / 100.0)

    def alert(message) = Payments::AdvisoryLock.alert(message)

    def success(completed_requirement)
      Result.new(ok: true, error_code: nil, message: nil, completed_requirement: completed_requirement)
    end

    MESSAGE_KEYS = { no_active_tier: "no_active_price", customer_failed: "unable_to_get_customer" }.freeze

    def failure(code, message = I18n.t("charges.#{MESSAGE_KEYS.fetch(code, code)}"))
      Result.new(ok: false, error_code: code, message: message, completed_requirement: nil)
    end

    def stripe_failure(code, exception, message)
      StripeHelper.log_and_return_error(exception)
      failure(code, message)
    end
  end
end
