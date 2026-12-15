# frozen_string_literal: true

# The one answer to "does this team still hold money?": its payments that are paid or have a refund queued
# (CompletedRequirement.payment_status_sql decides, nothing here re-derives it). Reopened payments were
# refunded first, so they never count. Team#unrefunded_payments is the single-team form.
module Teams
  class UnrefundedPayments
    STATUSES = %w[paid refunding].freeze

    # { team_id => [CompletedRequirement] } for the teams that have any, in one query for the payments plus one
    # for the requirements. Each row carries `payment_status` and its `requirement`. The status is read in the
    # same statement as the rows, so a payment that changes status mid-read (a refund that fails or stalls
    # turns refunding back into paid) is still seen once, as one or the other, never missed.
    def self.for(team_ids)
      rows = CompletedRequirement.joins(:requirement).where(team_id: team_ids)
                                 .select("completed_requirements.*", CompletedRequirement.payment_status_column)
                                 .to_a.select { |row| STATUSES.include?(row.payment_status) }
      ActiveRecord::Associations::Preloader.new(records: rows, associations: :requirement).call
      rows.sort_by(&:id).group_by(&:team_id)
    end

    # What a payment took, in cents: the column, else the legacy metadata amount (0 when neither is there).
    def self.amount_cents(payment)
      (payment.amount_cents || (payment.metadata.is_a?(Hash) ? payment.metadata["amount"] : nil)).to_i
    end
  end
end
