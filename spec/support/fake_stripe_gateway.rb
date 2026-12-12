# frozen_string_literal: true

# An in-memory Stripe standing in for Payments::StripeGateway in service specs (pass it as `gateway:`). It has
# the gateway's public methods with the same parameters (checked in spec/services/payments/stripe_gateway_spec.rb)
# and returns stripe gem objects, so the code under test reads them as it reads Stripe's.
#
# It keeps what the payment code relies on: customers, charges with metadata, a charge's refunds (always
# included, as the gateway expands them), the list of a customer's charges, and Stripe's idempotency: a request
# with a key already used returns the first request's answer, a decline included, without running again.
class FakeStripeGateway
  def initialize
    @customers = {}
    @charges = {}
    @answers = {}
    @declines = []
    @lost_answers = []
    @sequence = 0
  end

  # Ids of the charges made, oldest first.
  def charge_ids = @charges.keys

  # The next new charge is declined. Like Stripe, the decline is saved as the answer for the request's key.
  def decline_next_charge(message = "The card was declined")
    json = { error: { type: "card_error", code: "card_declined", message: message } }
    @declines << Stripe::CardError.new(message, nil, "card_declined", 402, nil, json)
  end

  # The next create_charge calls run at Stripe (or replay a saved answer) and then raise these errors instead of
  # answering, like a read timeout or a web worker killed mid-request.
  def lose_next_answers(*errors) = @lost_answers.concat(errors)

  # A refund made outside the app, e.g. in the Stripe dashboard.
  def refund_outside(charge_id, amount: nil, created: Time.current)
    add_refund(find_charge(charge_id), amount, created)
  end

  def retrieve_customer(id)
    @customers.fetch(id) { raise Stripe::InvalidRequestError.new("No such customer: #{id}", "id", 404) }
  end

  def create_customer(source:, email:, metadata:)
    customer = { id: next_id("cus"), object: "customer", email: email, default_source: source, metadata: metadata }
    @customers[customer[:id]] = Stripe::Customer.construct_from(customer)
  end

  def update_customer(customer, source:, email:)
    updated = retrieve_customer(customer.id).to_hash.merge(email: email, default_source: source)
    @customers[customer.id] = Stripe::Customer.construct_from(updated)
  end

  def create_charge(params, idempotency_key:)
    answer = (@answers[[:charge, idempotency_key]] ||= run_charge(params))
    raise @lost_answers.shift if @lost_answers.any?
    raise answer.last if answer.first == :error

    answer.last
  end

  def retrieve_charge(id) = charge_object(find_charge(id))

  def charges_since(customer:, created_gte:)
    found = @charges.values.reverse.select { |charge| charge[:customer] == customer && charge[:created] >= created_gte }
    found.map { |charge| charge_object(charge) }.each
  end

  def create_refund(charge:, idempotency_key:)
    answer = (@answers[[:refund, idempotency_key]] ||= run_refund(charge))
    raise answer.last if answer.first == :error

    answer.last
  end

  private

  def next_id(prefix) = "#{prefix}_fake_#{@sequence += 1}"

  # Stripe stores metadata as strings.
  def run_charge(params)
    return [:error, @declines.shift] if @declines.any?

    metadata = (params[:metadata] || {}).to_h { |key, value| [key.to_s, value.to_s] }
    charge = params.slice(:amount, :currency, :customer, :description).merge(
      id: next_id("ch"), object: "charge", metadata: metadata, paid: true, refunded: false, amount_refunded: 0,
      created: Time.current.to_i, refunds: []
    )
    @charges[charge[:id]] = charge
    [:ok, charge_object(charge)]
  end

  def run_refund(charge_id)
    charge = find_charge(charge_id)
    if charge[:refunded]
      return [:error, Stripe::InvalidRequestError.new("Charge #{charge_id} has already been refunded.", "charge", 400)]
    end

    [:ok, Stripe::Refund.construct_from(add_refund(charge, nil, Time.current))]
  rescue Stripe::InvalidRequestError => e
    [:error, e]
  end

  def add_refund(charge, amount, created)
    amount ||= charge[:amount] - charge[:amount_refunded]
    refund = { id: next_id("re"), object: "refund", amount: amount, charge: charge[:id], created: created.to_i }
    charge[:refunds].unshift(refund) # Stripe lists newest first
    charge[:amount_refunded] += amount
    charge[:refunded] = charge[:amount_refunded] >= charge[:amount]
    refund
  end

  def find_charge(id)
    @charges.fetch(id) { raise Stripe::InvalidRequestError.new("No such charge: #{id}", "id", 404) }
  end

  def charge_object(charge)
    Stripe::Charge.construct_from(charge.merge(refunds: { object: "list", data: charge[:refunds], has_more: false }))
  end
end
