require "spec_helper"

# Stripe is FakeStripeGateway (spec/support); what reaches Stripe on the wire is in stripe_gateway_spec.rb and
# refund_charge_network_spec.rb.
describe Payments::RefundCharge do
  let(:gateway) { FakeStripeGateway.new }
  let(:requirement) { FactoryBot.create(:payment_requirement_with_tier) }
  let(:team) { FactoryBot.create(:team, :with_enough_people, race: requirement.race) }
  let(:refunder) { FactoryBot.create(:refunder_user) }
  let(:charge) { gateway.create_charge({ customer: "cus_1", amount: 5000, currency: "usd" }, idempotency_key: "charge-spec") }
  let(:cr) { complete_with(charge.id) }

  before { cr }

  def complete_with(charge_id, req = requirement)
    req.complete(team.id, team.user, "charge_id" => charge_id, "customer_id" => "cus_1", "amount" => 5000)
  end

  def call(completed_requirement = cr)
    described_class.call(user: refunder, completed_requirement: completed_requirement, gateway: gateway)
  end

  def email_jobs = Workers::PaymentRefundedEmail.jobs

  it "refunds through Payments::StripeGateway unless given another gateway" do
    expect(described_class.new(user: refunder, completed_requirement: cr).send(:gateway)).to be_a(Payments::StripeGateway)
  end

  it "refunds the charge and records who and when" do
    expect(gateway).to receive(:create_refund).with(charge: charge.id, idempotency_key: "refund-#{cr.charge_id}").and_call_original

    result = Timecop.freeze(Time.utc(2026, 11, 24, 15, 0, 0)) { call }

    expect(result.ok).to be(true)
    expect(result.code).to eq(:refunded)
    cr.reload
    expect(cr.refunded_by).to eq(refunder)
    expect(cr.refunded_at).to eq(Time.utc(2026, 11, 24, 15, 0, 0))
    stripe_charge = gateway.retrieve_charge(charge.id)
    expect(cr.stripe_refund_id).to eq(stripe_charge.refunds.data.sole.id)
    expect(cr.metadata).to include("refunded" => true, "charge_id" => charge.id)
    expect(cr.payment_status).to eq("refunded")
    expect(stripe_charge.refunded).to be(true)
    expect(email_jobs.size).to eq(1)
    expect(email_jobs.first["args"].first).to include(
      "user_id" => team.user.id, "team_id" => team.id, "completed_requirement_id" => cr.id, "charge_id" => cr.charge_id,
      "requirement_name" => requirement.name, "amount_cents" => 5000, "race_name" => team.race.name
    )
  end

  it "records a charge already refunded at Stripe as already_refunded and emails once" do
    gateway.refund_outside(charge.id, created: Time.utc(2026, 11, 20, 9))
    expect(gateway).not_to receive(:create_refund)

    result = call

    expect(result.ok).to be(true)
    expect(result.code).to eq(:already_refunded)
    cr.reload
    stripe_refund = gateway.retrieve_charge(charge.id).refunds.data.sole
    expect(cr.refunded_at).to eq(Time.utc(2026, 11, 20, 9))
    expect(cr.refunded_by).to be_nil
    expect(cr.stripe_refund_id).to eq(stripe_refund.id)
    expect(email_jobs.size).to eq(1)
  end

  describe "a charge refunded outside the app in several refunds" do
    def refunded_charge(refunds)
      Stripe::Charge.construct_from(id: charge.id, refunded: true, amount: 5000, amount_refunded: 5000, refunds: { data: refunds })
    end

    it "records the refund that covers the whole charge, whatever order Stripe lists them in" do
      full = { id: "re_full", amount: 5000, created: Time.utc(2026, 11, 2).to_i }
      allow(gateway).to receive(:retrieve_charge).and_return(refunded_charge([{ id: "re_x", amount: 100, created: Time.utc(2026, 11, 9).to_i }, full]))

      call

      cr.reload
      expect(cr.stripe_refund_id).to eq("re_full")
      expect(cr.refunded_at).to eq(Time.utc(2026, 11, 2))
      expect(cr.refunded_by).to be_nil
    end

    it "records the most recent refund when none covers the charge alone (the one that completed it)" do
      newest = { id: "re_new", amount: 2000, created: Time.utc(2026, 11, 9).to_i }
      oldest = { id: "re_old", amount: 3000, created: Time.utc(2026, 11, 2).to_i }
      allow(gateway).to receive(:retrieve_charge).and_return(refunded_charge([newest, oldest]))

      call

      expect(cr.reload.stripe_refund_id).to eq("re_new")
      expect(cr.refunded_at).to eq(Time.utc(2026, 11, 9))
    end

    it "falls back to now when Stripe lists no refund" do
      allow(gateway).to receive(:retrieve_charge).and_return(refunded_charge([]))

      Timecop.freeze(Time.utc(2026, 11, 24, 15)) { call }

      expect(cr.reload.refunded_at).to eq(Time.utc(2026, 11, 24, 15))
      expect(cr.stripe_refund_id).to be_nil
    end
  end

  it "returns already_refunded without calling Stripe when refunded_at is set" do
    cr.update!(refunded_at: 1.day.ago)
    expect(gateway).not_to receive(:retrieve_charge)
    expect(gateway).not_to receive(:create_refund)

    result = call

    expect(result.ok).to be(true)
    expect(result.code).to eq(:already_refunded)
    expect(email_jobs).to be_empty
  end

  it "records the refund even when the payer's account was deleted" do
    delete_users_leaving_orphaned_teams(cr.user)

    result = call(CompletedRequirement.find(cr.id))

    expect(result.code).to eq(:refunded)
    cr.reload
    expect(cr.refunded_at).to be_present
    expect(cr.refunded_by).to eq(refunder)
    expect(cr.stripe_refund_id).to eq(gateway.retrieve_charge(charge.id).refunds.data.sole.id)
    expect(email_jobs.size).to eq(1)
  end

  it "a second call after a refund does nothing" do
    expect(call.code).to eq(:refunded)

    expect(gateway).not_to receive(:create_refund)
    expect(call.code).to eq(:already_refunded)
    expect(email_jobs.size).to eq(1)
  end

  it "returns partially_refunded and changes nothing" do
    gateway.refund_outside(charge.id, amount: 1000)
    expect(gateway).not_to receive(:create_refund)

    result = call

    expect(result.ok).to be(false)
    expect(result.code).to eq(:partially_refunded)
    expect(result.message).to include("$10.00")
    expect(cr.reload.refunded_at).to be_nil
    expect(email_jobs).to be_empty
  end

  it "refuses with amount_mismatch when the charge is not the recorded amount, and does not call Stripe" do
    cr.update_columns(amount_cents: 4000)
    expect(gateway).not_to receive(:create_refund)

    result = call

    expect(result.ok).to be(false)
    expect(result.code).to eq(:amount_mismatch)
    expect(result.message).to include("$50.00", "$40.00")
    expect(cr.reload.refunded_at).to be_nil
    expect(email_jobs).to be_empty
  end

  it "refuses with amount_mismatch when the recorded amount is unknown" do
    cr.update_columns(amount_cents: nil)
    expect(gateway).not_to receive(:create_refund)

    expect(call.code).to eq(:amount_mismatch)
    expect(cr.reload.refunded_at).to be_nil
  end

  it "returns stripe_error with Stripe's reason for an unknown charge" do
    fake = FactoryBot.create(:completed_requirement, requirement: requirement, team: FactoryBot.create(:team, race: requirement.race), charge_id: "ch_seed_1")

    result = call(fake)

    expect(result.ok).to be(false)
    expect(result.code).to eq(:stripe_error)
    expect(result.message).to include("ch_seed_1")
    expect(fake.reload.refunded_at).to be_nil
    expect(email_jobs).to be_empty
  end

  it "returns stripe_error and alerts when Refund.create raises a connection error" do
    allow(gateway).to receive(:create_refund).and_raise(Stripe::APIConnectionError.new("timeout"))
    expect(Payments::AdvisoryLock).to receive(:alert).with(/Refund outcome unknown.*#{charge.id}.*team #{team.id}.*requirement #{requirement.id}/)

    result = call

    expect(result.ok).to be(false)
    expect(result.code).to eq(:stripe_error)
    expect(cr.reload.refunded_at).to be_nil
    expect(email_jobs).to be_empty
  end

  it "heals after an unknown outcome: the retry sees the refund at Stripe and records it" do
    # the refund happened at Stripe, but the first attempt died before recording it
    gateway.create_refund(charge: charge.id, idempotency_key: "refund-#{charge.id}")

    expect(call.code).to eq(:already_refunded)
    expect(cr.reload.refunded_at).to be_present
    expect(email_jobs.size).to eq(1)
  end

  it "alerts and returns unexpected when saving fails after Stripe refunded" do
    allow_any_instance_of(CompletedRequirement).to receive(:update_columns).and_raise(ActiveRecord::StatementInvalid, "boom")
    expect(Payments::AdvisoryLock).to receive(:alert).with(/Refunded at Stripe but not recorded.*re_.*#{charge.id}/)

    result = call

    expect(result.ok).to be(false)
    expect(result.code).to eq(:unexpected)
    expect(email_jobs).to be_empty
  end

  it "still records the refund when queuing the email fails" do
    allow(Workers::PaymentRefundedEmail).to receive(:perform_async).and_raise(StandardError, "down")
    expect(Payments::AdvisoryLock).to receive(:alert).with(/refund email/i)

    result = call

    expect(result.code).to eq(:refunded)
    expect(cr.reload.refunded_at).to be_present
  end

  it "returns in_progress while the payment lock is held" do
    # a raw connection: pooled connections are shared with the example's transaction
    other = PG.connect(ActiveRecord::Base.connection.raw_connection.conninfo_hash.compact)
    begin
      expect(other.exec("SELECT pg_try_advisory_lock(#{team.id}, #{requirement.id})").getvalue(0, 0)).to eq("t")
      expect(gateway).not_to receive(:retrieve_charge)

      result = call

      expect(result.ok).to be(false)
      expect(result.code).to eq(:in_progress)
      expect(cr.reload.refunded_at).to be_nil
    ensure
      other.close
    end
  end

  it "returns not_refundable for a payment without a charge id" do
    cr.update_columns(charge_id: nil)

    expect(call.code).to eq(:not_refundable)
    expect(email_jobs).to be_empty
  end

  describe "a mock payment" do
    let(:mock_requirement) { MockPaymentRequirement.create!(name: "Mock fee", race: requirement.race) }
    let(:mock_cr) { complete_with("mock_ch_abc", mock_requirement) }

    it "refunds without Stripe outside production" do
      expect(gateway).not_to receive(:retrieve_charge)
      expect(gateway).not_to receive(:create_refund)

      result = call(mock_cr)

      expect(result.code).to eq(:refunded)
      mock_cr.reload
      expect(mock_cr.refunded_by).to eq(refunder)
      expect(mock_cr.refunded_at).to be_present
      expect(mock_cr.stripe_refund_id).to be_nil
      expect(email_jobs.size).to eq(1)
    end

    it "is never refunded without Stripe in production, even if the status check were bypassed" do
      mock_cr
      allow(Rails.env).to receive(:production?).and_return(true)
      allow(mock_cr).to receive(:payment_status).and_return("paid")
      expect(gateway).not_to receive(:retrieve_charge)

      result = call(mock_cr)

      expect(result.code).to eq(:not_refundable)
      expect(mock_cr.reload.refunded_at).to be_nil
      expect(email_jobs).to be_empty
    end

    it "is not_refundable in production" do
      mock_cr
      allow(Rails.env).to receive(:production?).and_return(true)
      expect(gateway).not_to receive(:retrieve_charge)

      result = call(mock_cr)

      expect(result.code).to eq(:not_refundable)
      expect(mock_cr.reload.refunded_at).to be_nil
    end

    describe "the fail-once test hook (mock_fail_once_ charge ids)" do
      let(:hooked) { complete_with("mock_fail_once_abc", mock_requirement) }

      it "fails the first attempt with a retryable error, then refunds, with one email" do
        first = call(hooked)

        expect(first.ok).to be(false)
        expect(first.code).to eq(:stripe_error)
        expect(hooked.reload.refunded_at).to be_nil
        expect(email_jobs).to be_empty

        second = call(hooked)

        expect(second.code).to eq(:refunded)
        expect(hooked.reload.refunded_by).to eq(refunder)
        expect(email_jobs.size).to eq(1)

        expect(call(hooked).code).to eq(:already_refunded)
        expect(email_jobs.size).to eq(1)
      end

      it "does nothing in production: the payment is not refundable and nothing is recorded" do
        hooked
        allow(Rails.env).to receive(:production?).and_return(true)

        expect(call(hooked).code).to eq(:not_refundable)
        # Even if the status check were bypassed, the mock path itself refuses in production.
        allow(hooked).to receive(:payment_status).and_return("paid")
        expect(call(hooked).code).to eq(:not_refundable)

        hooked.reload
        expect(hooked.refunded_at).to be_nil
        expect(hooked.metadata).not_to include("fail_once_tripped")
      end

      it "is not a way to fail a real Stripe payment: only mock payments reach the hook" do
        real = cr
        real.update_columns(charge_id: "mock_fail_once_real")

        # Stripe has no charge with that id, so the real Stripe path answers "No such charge".
        expect(call(real).code).to eq(:stripe_error)
        expect(real.reload.metadata).not_to include("fail_once_tripped")
      end
    end
  end
end
