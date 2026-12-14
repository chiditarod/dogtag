# frozen_string_literal: true

require "spec_helper"

# Runs Payments::ChargeTeam over the real stripe 1.58 and rest-client HTTP stack (WebMock, no stripe-ruby-mock),
# with the timeouts and retries from config/initializers/stripe.rb, to show what Stripe receives on the wire.
describe Payments::ChargeTeam, "over HTTP" do
  let(:requirement) { FactoryBot.create(:payment_requirement_with_tier) }
  let(:team) { FactoryBot.create(:team, :with_enough_people, race: requirement.race) }
  let(:user) { team.user }
  let(:charges_url) { "https://api.stripe.com/v1/charges" }
  let(:charge_keys) { [] }
  let(:charge_json) { { id: "ch_wire", object: "charge", amount: 5000, paid: true, refunded: false }.to_json }

  around do |example|
    api_key = Stripe.api_key
    Stripe.api_key = "sk_test_wire"
    example.run
  ensure
    Stripe.api_key = api_key
  end

  before do
    allow(Stripe).to receive(:sleep_time).and_return(0)
    allow(Rails.logger).to receive(:error)
    stub_request(:post, "https://api.stripe.com/v1/customers")
      .to_return(body: { id: "cus_wire", object: "customer" }.to_json)
  end

  def stub_charges
    stub_request(:post, charges_url).with { |request| charge_keys << request.headers["Idempotency-Key"] }
  end

  def call
    described_class.call(user: user, team: team, requirement: requirement, stripe_token: "tok_visa",
                         stripe_email: user.email)
  end

  it "retries a timed-out charge once with the same idempotency key, and records the charge" do
    stub_charges.to_timeout.then.to_return(body: charge_json)

    result = call

    expect(result.ok).to be(true)
    expect(result.completed_requirement.charge_id).to eq("ch_wire")
    expect(charge_keys.size).to eq(2)
    expect(charge_keys.uniq.size).to eq(1)
    expect(charge_keys.first).to start_with("charge-")
  end

  it "keeps the key when both tries time out, and the next payment sends it again instead of a new charge" do
    stub_charges.to_timeout.times(2).then.to_return(body: charge_json)
    reread = stub_request(:get, "#{charges_url}/ch_wire").with(query: { "expand" => ["refunds"] })
                                                         .to_return(body: charge_json)

    first = call
    expect(first.error_code).to eq(:stripe_error)
    key = ChargeAttempt.find_by!(team: team, requirement: requirement).idempotency_key

    second = call

    expect(second.ok).to be(true)
    expect(second.completed_requirement.charge_id).to eq("ch_wire")
    expect(charge_keys).to eq([key, key, key])
    expect(reread).to have_been_requested.once # the saved answer is read again, in case staff refunded the charge since
    expect(ChargeAttempt.count).to eq(0)
  end
end
