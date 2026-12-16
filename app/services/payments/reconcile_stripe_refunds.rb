# frozen_string_literal: true

# Records refunds that were made at Stripe (the dashboard, for example) but never written here, so a race's
# Money card and the staff Payments page match Stripe. It never refunds anything and never emails a racer:
# it only reads each charge and, when `apply` is true, records a charge Stripe shows as fully refunded.
#
# - Dry run by default: the same checks run and the result lists what would be recorded.
# - Safe to repeat: it looks only at payments not yet recorded as refunded, and re-checks each one under the
#   payment's advisory lock (the one Payments::RefundCharge and ChargeTeam use) before writing.
# - Records only a charge Stripe shows fully refunded whose amount equals the recorded amount. A partial
#   refund, an amount mismatch or a charge Stripe cannot find is listed and left alone.
# - Written like RefundCharge's record_outside_refund: refunded_by is blank ("Done at Stripe"), refunded_at is
#   when Stripe refunded it, and updated_at is left as it was.
module Payments
  class ReconcileStripeRefunds
    Finding = Data.define(:completed_requirement_id, :race_id, :charge_id, :code, :amount_cents, :detail)
    Result = Data.define(:apply, :checked, :findings) do
      def with(code) = findings.select { |finding| finding.code == code }
      def recorded_cents = with(:recorded).sum(&:amount_cents)
    end

    # What a payment looked like at Stripe. :refunded and :recorded are the ones that mean "was refunded".
    CODES = %i[refunded recorded partially_refunded amount_mismatch not_found stripe_error lock_held].freeze

    def self.call(**) = new(**).call

    # race: limit to one race (nil = every race). apply: write what is found (false = report only).
    def initialize(race: nil, apply: false)
      @race = race
      @apply = apply
    end

    def call
      findings = []
      checked = scope.count
      scope.find_each do |payment|
        finding = check(payment)
        findings << finding if finding
      end
      Result.new(apply: @apply, checked: checked, findings: findings)
    end

    private

    def scope
      rows = CompletedRequirement
             .joins(:requirement, :team)
             .where(refunded_at: nil)
             .where.not(charge_id: [nil, ""])
             .where.not(requirements: { type: "MockPaymentRequirement" })
      rows = rows.where(teams: { race_id: @race.id }) if @race
      rows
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

      @apply ? record(payment, charge) : finding(payment, :refunded, "would record")
    rescue Stripe::InvalidRequestError => e
      finding(payment, e.http_status == 404 ? :not_found : :stripe_error, e.message)
    rescue Stripe::StripeError => e
      finding(payment, :stripe_error, "#{e.class}: #{e.message}")
    end

    def record(payment, charge)
      outcome = AdvisoryLock.with_lock(team_id: payment.team_id, requirement_id: payment.requirement_id) do
        payment.reload
        next nil if payment.refunded_at # recorded meanwhile (for example by a staff refund)

        refund = covering_refund(charge)
        # Skips validations on purpose, like RefundCharge: a refund Stripe made is always recorded.
        payment.update_columns( # rubocop:disable Rails/SkipsModelValidations
          refunded_at: refund&.created ? Time.at(refund.created).utc : Time.current,
          refunded_by_id: nil,
          stripe_refund_id: refund&.id,
          metadata: JSON.generate((payment.metadata || {}).merge("refunded" => true))
        )
        finding(payment, :recorded, refund&.id.to_s)
      end
      if outcome.equal?(AdvisoryLock::HELD)
        finding(payment, :lock_held,
                "another request holds this payment; run again")
      else
        outcome
      end
    end

    # The refund that refunded the whole charge, else the newest one (which completed it); as RefundCharge does.
    def covering_refund(charge)
      refunds = charge[:refunds]&.data.to_a
      refunds.find { |refund| refund.amount == charge.amount } || refunds.max_by { |refund| refund.created.to_i }
    end

    def finding(payment, code, detail)
      Finding.new(completed_requirement_id: payment.id, race_id: payment.team.race_id, charge_id: payment.charge_id,
                  code: code, amount_cents: payment.amount_cents.to_i, detail: detail)
    end
  end
end
