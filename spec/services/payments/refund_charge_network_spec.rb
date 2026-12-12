# frozen_string_literal: true

require "spec_helper"

# Runs Payments::RefundCharge over the real stripe 1.58 HTTP stack (WebMock, no stripe-ruby-mock), answering like
# an account on API version 2022-11-15 or later, where a charge carries its refunds only when they are expanded.
describe Payments::RefundCharge, "over HTTP" do
  let(:requirement) { FactoryBot.create(:payment_requirement_with_tier) }
  let(:team) { FactoryBot.create(:team, :with_enough_people, race: requirement.race) }
  let(:refunder) { FactoryBot.create(:refunder_user) }
  let(:cr) { requirement.complete(team.id, team.user, "charge_id" => "ch_wire", "amount" => 5000) }
  let(:charge_url) { "https://api.stripe.com/v1/charges/ch_wire" }
  let(:refunds_url) { "https://api.stripe.com/v1/refunds" }

  around do |example|
    api_key = Stripe.api_key
    Stripe.api_key = "sk_test_wire"
    example.run
  ensure
    Stripe.api_key = api_key
  end

  # The charge as Stripe sends it: `refunds` only when the request expands them.
  def stub_charge(refunded:, refunds: [])
    charge = { id: "ch_wire", object: "charge", amount: 5000, amount_refunded: refunded ? 5000 : 0, refunded: refunded }
    expanded = charge.merge(refunds: { object: "list", data: refunds, has_more: false })
    stub_request(:get, charge_url).to_return(body: charge.to_json)
    stub_request(:get, charge_url).with(query: { "expand" => ["refunds"] }).to_return(body: expanded.to_json)
  end

  def call = described_class.call(user: refunder, completed_requirement: cr)

  it "records a refund made in the Stripe dashboard with its id and time" do
    stub_charge(refunded: true, refunds: [
      { id: "re_dash", object: "refund", amount: 5000, created: Time.utc(2026, 11, 20).to_i }
    ])

    expect(call.code).to eq(:already_refunded)

    cr.reload
    expect(cr.stripe_refund_id).to eq("re_dash")
    expect(cr.refunded_at).to eq(Time.utc(2026, 11, 20))
    expect(cr.refunded_by).to be_nil
    expect(a_request(:post, refunds_url)).not_to have_been_made
  end

  it "refunds an unrefunded charge with the refund-<charge id> idempotency key" do
    stub_charge(refunded: false)
    refund = stub_request(:post, refunds_url).with do |request|
      request.headers["Idempotency-Key"] == "refund-ch_wire" && request.body == "charge=ch_wire"
    end
    refund.to_return(body: { id: "re_new", object: "refund", charge: "ch_wire", amount: 5000 }.to_json)

    expect(call.code).to eq(:refunded)

    expect(refund).to have_been_requested.once
    expect(cr.reload.stripe_refund_id).to eq("re_new")
    expect(cr.refunded_by).to eq(refunder)
  end
end
