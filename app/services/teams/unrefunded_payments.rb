# frozen_string_literal: true

# The one answer to "does this team still hold money?": its payments that are paid or have a refund queued
# (CompletedRequirement.payment_status_sql decides, nothing here re-derives it). Reopened payments were
# refunded first, so they never count. Team#unrefunded_payments is the single-team form.
module Teams
  class UnrefundedPayments
    STATUSES = %w[paid refunding].freeze

    # { team_id => [CompletedRequirement] } for the teams that have any, in one query per status plus one
    # for the requirements. Each row carries `payment_status` and its `requirement`. Each query selects its
    # status as a literal, so no SQL is built from a string here.
    def self.for(team_ids)
      rows = [
        status_rows(team_ids, :paid).select("completed_requirements.*", "'paid' AS payment_status").to_a,
        status_rows(team_ids, :refunding).select("completed_requirements.*", "'refunding' AS payment_status").to_a
      ].flatten
      ActiveRecord::Associations::Preloader.new(records: rows, associations: :requirement).call
      rows.sort_by(&:id).group_by(&:team_id)
    end

    def self.status_rows(team_ids, status)
      CompletedRequirement.joins(:requirement).with_payment_status(status).where(team_id: team_ids)
    end
    private_class_method :status_rows

    # What a payment took, in cents: the column, else the legacy metadata amount (0 when neither is there).
    def self.amount_cents(payment)
      (payment.amount_cents || (payment.metadata.is_a?(Hash) ? payment.metadata["amount"] : nil)).to_i
    end
  end
end
