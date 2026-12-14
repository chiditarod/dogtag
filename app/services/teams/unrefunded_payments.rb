# frozen_string_literal: true

# The one answer to "does this team still hold money?": its payments that are paid or have a refund queued
# (CompletedRequirement.payment_status_sql decides, nothing here re-derives it). Reopened payments were
# refunded first, so they never count. Team#unrefunded_payments is the single-team form.
module Teams
  class UnrefundedPayments
    # { team_id => [CompletedRequirement] } for the teams that have any, in one query plus one for the
    # requirements. Each row carries `payment_status` and its `requirement`.
    def self.for(team_ids)
      status = CompletedRequirement.payment_status_sql
      rows = CompletedRequirement.unrefunded.where(team_id: team_ids)
      rows = rows.select("completed_requirements.*", "#{status} AS payment_status")
      rows.includes(:requirement).order(:id).group_by(&:team_id)
    end

    # What a payment took, in cents: the column, else the legacy metadata amount (0 when neither is there).
    def self.amount_cents(payment)
      (payment.amount_cents || (payment.metadata.is_a?(Hash) ? payment.metadata["amount"] : nil)).to_i
    end
  end
end
