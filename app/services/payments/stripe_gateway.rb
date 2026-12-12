# frozen_string_literal: true

# The one place the payment code calls Stripe: customers (Customer), charges (Payments::ChargeTeam) and
# refunds (Payments::RefundCharge). Each method is a thin call into the stripe gem that returns its objects
# unchanged and lets its errors (Stripe::CardError, Stripe::InvalidRequestError, ...) through, so callers keep
# their own rescue rules. Service specs pass a stand-in instead of stubbing Stripe's classes, and a gem upgrade
# changes only this file.
module Payments
  class StripeGateway
    def retrieve_customer(id) = Stripe::Customer.retrieve(id)

    def create_customer(source:, email:, metadata:)
      Stripe::Customer.create(source: source, email: email, metadata: metadata)
    end

    # Makes +source+ (a card token) the customer's default card and updates the email. Returns the saved customer.
    def update_customer(customer, source:, email:)
      customer.source = source
      customer.email = email
      customer.save
    end

    # The key makes a repeat of the same request (a retry, or the next payment replaying a lost answer) return the
    # first charge instead of charging again.
    def create_charge(params, idempotency_key:)
      Stripe::Charge.create(params, idempotency_key: idempotency_key)
    end

    # The charge with its refunds. Stripe stopped including `refunds` on a charge by default in API version
    # 2022-11-15, so they are expanded explicitly.
    def retrieve_charge(id) = Stripe::Charge.retrieve(id: id, expand: ["refunds"])

    # Every charge of +customer+ created at or after +created_gte+ (a Unix time), newest first, fetching further
    # pages only as the caller iterates.
    def charges_since(customer:, created_gte:)
      Stripe::Charge.list(customer: customer, created: { gte: created_gte }, limit: 100).auto_paging_each
    end

    # The key goes in the request options (the Idempotency-Key header), not the params.
    def create_refund(charge:, idempotency_key:)
      Stripe::Refund.create({ charge: charge }, { idempotency_key: idempotency_key })
    end
  end
end
