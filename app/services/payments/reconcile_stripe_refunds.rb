# frozen_string_literal: true

# Records refunds that were made at Stripe (the dashboard, for example) but never written here, so a race's
# Money card and the staff Payments page match Stripe. It never refunds anything and never emails a racer:
# it only reads each charge and, when `apply` is true, records a charge Stripe shows as fully refunded.
#
# - Dry run by default: the same checks run and the result lists what would be recorded, with the refund id
#   and time that would be written.
# - Safe to repeat: it looks only at payments not yet recorded as refunded, and re-checks each one under the
#   payment's advisory lock (the one Payments::RefundCharge and ChargeTeam use) before writing.
# - Records only a charge Stripe shows fully refunded whose amount equals the recorded amount and whose refund
#   Stripe can name (the refund time comes from it). Anything else is listed and left alone.
# - Written like RefundCharge's record_outside_refund: refunded_by is blank ("Done at Stripe"), refunded_at is
#   when Stripe refunded it, and updated_at is left as it was.
# - A payment whose charge id is only in its metadata (recorded by a dyno that booted before the payment
#   columns existed) is listed as :charge_only_in_metadata: rerun the payment-columns backfill, then this.
module Payments
  class ReconcileStripeRefunds
    Finding = Data.define(:completed_requirement_id, :race_id, :charge_id, :code, :amount_cents, :detail)
    Result = Data.define(:apply, :checked, :findings) do
      def findings_for(code) = findings.select { |finding| finding.code == code }
    end

    # :refunded (dry run) and :recorded (applied) mean "was refunded at Stripe"; every other code is left alone.
    CODES = %i[
      refunded recorded partially_refunded amount_mismatch no_refund_details charge_only_in_metadata
      not_found stripe_error lock_held error
    ].freeze

    class UnsafeKey < StandardError; end

    # A key that cannot change anything at Stripe: a restricted live key, or any test-mode secret key.
    SAFE_KEY = /\A(rk_|sk_test_)/

    # The key the rake task uses: STRIPE_READ_ONLY_KEY when set (it must be a safe key), else the app's own key.
    # Writing (apply) with the app's full live key is refused: this only needs to read Stripe.
    def self.stripe_key(apply:, env: ENV, default: Stripe.api_key)
      given = env["STRIPE_READ_ONLY_KEY"].presence
      key = given || default
      raise UnsafeKey, "No Stripe key is set. Set STRIPE_READ_ONLY_KEY." if key.blank?

      if given && key !~ SAFE_KEY
        raise UnsafeKey,
              "STRIPE_READ_ONLY_KEY must be a restricted key (rk_...), not #{key[0, 8]}."
      end
      if apply && key !~ SAFE_KEY
        raise UnsafeKey,
              "APPLY=1 needs a read-only key: set STRIPE_READ_ONLY_KEY to a restricted key (rk_...)."
      end

      key
    end

    def self.call(...) = new(...).call

    # race: limit to one race (nil = every race). apply: write what is found (false = report only).
    # progress: called as progress.call(done, total) after each payment checked.
    def initialize(race: nil, apply: false, progress: nil)
      @race = race
      @apply = apply
      @progress = progress
    end

    def call
      findings = metadata_only_findings
      checked = scope.count
      done = 0
      scope.preload(:team).find_each do |payment|
        finding = check(payment)
        findings << finding if finding
        @progress&.call(done += 1, checked)
      end
      Result.new(apply: @apply, checked: checked, findings: findings)
    end

    private

    def unrefunded
      rows = CompletedRequirement
             .joins(:requirement, :team)
             .where(refunded_at: nil)
             .where.not(requirements: { type: "MockPaymentRequirement" })
      rows = rows.where(teams: { race_id: @race.id }) if @race
      rows
    end

    def scope = unrefunded.where.not(charge_id: [nil, ""])

    def metadata_only_findings
      unrefunded.where(charge_id: [nil, ""]).preload(:team).filter_map do |payment|
        charge_id = payment.metadata.is_a?(Hash) ? payment.metadata["charge_id"] : nil
        next if charge_id.blank?

        finding(payment, :charge_only_in_metadata, "#{charge_id} is only in metadata; rerun the backfill",
                charge_id: charge_id)
      end
    end

    # Returns a Finding for a payment that was refunded or needs a look, nil for one Stripe shows unrefunded.
    def check(payment)
      charge = Stripe::Charge.retrieve(payment.charge_id)
      return nil if !charge.refunded && charge.amount_refunded.to_i.zero?

      unless charge.refunded
        return finding(payment, :partially_refunded,
                       "#{charge.amount_refunded} of #{charge.amount} cents refunded")
      end
      unless charge.amount == payment.amount_cents
        return finding(payment, :amount_mismatch,
                       "Stripe #{charge.amount} cents, recorded #{payment.amount_cents.inspect}")
      end

      refund = covering_refund(charge)
      return finding(payment, :no_refund_details, "Stripe listed no refund for this charge") unless refund

      @apply ? record(payment, refund) : finding(payment, :refunded, "would record #{describe(refund)}")
    rescue Stripe::InvalidRequestError => e
      finding(payment, e.http_status == 404 ? :not_found : :stripe_error, e.message)
    rescue Stripe::StripeError => e
      finding(payment, :stripe_error, "#{e.class}: #{e.message}")
    rescue StandardError => e
      # One bad row (a database error, unexpected metadata) must not end a long run and lose its report.
      finding(payment, :error, "#{e.class}: #{e.message}")
    end

    def record(payment, refund)
      race_id = payment.team.race_id # read before reload, which drops the preloaded team
      outcome = AdvisoryLock.with_lock(team_id: payment.team_id, requirement_id: payment.requirement_id) do
        payment.reload
        next nil if payment.refunded_at # recorded meanwhile (for example by a staff refund)

        # Skips validations on purpose, like RefundCharge: a refund Stripe made is always recorded.
        payment.update_columns( # rubocop:disable Rails/SkipsModelValidations
          refunded_at: refunded_at(refund),
          refunded_by_id: nil,
          stripe_refund_id: refund.id,
          metadata: JSON.generate((payment.metadata || {}).merge("refunded" => true))
        )
        finding(payment, :recorded, describe(refund), race_id: race_id)
      end
      if outcome.equal?(AdvisoryLock::HELD)
        finding(payment, :lock_held, "another request holds this payment; run again", race_id: race_id)
      else
        outcome
      end
    end

    # The refund that refunded the whole charge, else the newest one (which completed it); as RefundCharge does.
    # A charge read with an API version that leaves out its refunds (2022-11-15 on) is asked for them.
    def covering_refund(charge)
      refunds = refunds_of(charge)
      refunds.find { |refund| refund.amount == charge.amount } || refunds.max_by { |refund| refund.created.to_i }
    end

    def refunds_of(charge)
      embedded = charge[:refunds]&.data.to_a
      return embedded if embedded.any?

      Stripe::Refund.list(charge: charge.id, limit: 100).data.select { |refund| refund.charge == charge.id }
    end

    def refunded_at(refund) = Time.at(refund.created.to_i).utc

    def describe(refund) = "#{refund.id} at #{refunded_at(refund).iso8601}"

    def finding(payment, code, detail, charge_id: payment.charge_id, race_id: payment.team.race_id)
      Finding.new(completed_requirement_id: payment.id, race_id: race_id, charge_id: charge_id,
                  code: code, amount_cents: payment.amount_cents.to_i, detail: detail)
    end
  end
end
