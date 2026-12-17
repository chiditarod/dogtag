# frozen_string_literal: true

require "spec_helper"
require "stripe_mock"

describe Payments::ReconcileStripeRefunds do
  let(:stripe_helper) { StripeMock.create_test_helper }
  let(:requirement) { FactoryBot.create(:payment_requirement_with_tier) }
  let(:team) { FactoryBot.create(:team, :with_enough_people, race: requirement.race) }

  before do
    StripeMock.start
    allow(Stripe::Charge).to receive(:retrieve).and_call_original
  end
  after { StripeMock.stop }

  def new_charge = Stripe::Charge.create(amount: 5000, currency: "usd", source: stripe_helper.generate_card_token)

  def pay(charge, for_team: team, req: requirement)
    req.complete(for_team.id, for_team.user, "charge_id" => charge.id, "customer_id" => "cus_1", "amount" => 5000)
  end

  def reconcile(**) = described_class.call(**)

  def stub_charge(payment, **attrs)
    charge = Stripe::Charge.construct_from({ id: payment.charge_id }.merge(attrs))
    allow(Stripe::Charge).to receive(:retrieve).with(payment.charge_id).and_return(charge)
  end

  # Writes columns directly, as the app does when it records a refund.
  def set_columns(payment, **columns) = payment.update_columns(**columns) # rubocop:disable Rails/SkipsModelValidations

  let!(:refunded_cr) do
    charge = new_charge
    pay(charge).tap { Stripe::Refund.create(charge: charge.id) }
  end

  def another_team = FactoryBot.create(:team, :with_enough_people, race: requirement.race)

  it "reports a refund made at Stripe, with the refund it would record, without writing anything on a dry run" do
    stripe_refund = Stripe::Charge.retrieve(refunded_cr.charge_id).refunds.data.first

    result = reconcile

    expect(result.apply).to be(false)
    expect(result.findings_for(:refunded).map(&:completed_requirement_id)).to eq([refunded_cr.id])
    expect(result.findings_for(:refunded).first.detail)
      .to eq("would record #{stripe_refund.id} at #{Time.at(stripe_refund.created).utc.iso8601}")
    expect(refunded_cr.reload.refunded_at).to be_nil
    expect(refunded_cr.payment_status).to eq("paid")
  end

  it "records it as done at Stripe, with no racer email and updated_at untouched" do
    stripe_refund = Stripe::Charge.retrieve(refunded_cr.charge_id).refunds.data.first
    before_update = refunded_cr.reload.updated_at

    result = reconcile(apply: true)

    expect(result.findings_for(:recorded).map(&:completed_requirement_id)).to eq([refunded_cr.id])
    refunded_cr.reload
    expect(refunded_cr.refunded_by).to be_nil
    expect(refunded_cr.refunded_at).to eq(Time.at(stripe_refund.created).utc)
    expect(refunded_cr.stripe_refund_id).to eq(stripe_refund.id)
    expect(refunded_cr.metadata).to include("refunded" => true, "charge_id" => refunded_cr.charge_id)
    expect(refunded_cr.payment_status).to eq("refunded")
    expect(refunded_cr.updated_at).to eq(before_update)
    expect(Workers::PaymentRefundedEmail.jobs).to be_empty
    expect(requirement.race.money_totals).to include(gross_cents: 5000, refunded_cents: 5000, net_cents: 0)
  end

  it "does nothing the second time" do
    reconcile(apply: true)

    result = reconcile(apply: true)

    expect(result.checked).to eq(0)
    expect(result.findings).to be_empty
  end

  it "never refunds a charge that is not refunded" do
    other_team = FactoryBot.create(:team, :with_enough_people, race: requirement.race)
    live = pay(new_charge, for_team: other_team)
    expect(Stripe::Refund).not_to receive(:create)

    result = reconcile(apply: true)

    expect(result.findings_for(:recorded).size).to eq(1)
    expect(live.reload.refunded_at).to be_nil
  end

  it "leaves a partial refund and an amount mismatch alone" do
    partial_team = FactoryBot.create(:team, :with_enough_people, race: requirement.race)
    mismatch_team = FactoryBot.create(:team, :with_enough_people, race: requirement.race)
    partial = pay(new_charge, for_team: partial_team)
    mismatch = pay(new_charge, for_team: mismatch_team)
    stub_charge(partial, refunded: false, amount: 5000, amount_refunded: 1000)
    stub_charge(mismatch, refunded: true, amount: 7000, amount_refunded: 7000)

    result = reconcile(apply: true)

    expect(result.findings_for(:partially_refunded).map(&:completed_requirement_id)).to eq([partial.id])
    expect(result.findings_for(:amount_mismatch).map(&:completed_requirement_id)).to eq([mismatch.id])
    expect(partial.reload.refunded_at).to be_nil
    expect(mismatch.reload.refunded_at).to be_nil
    expect(refunded_cr.reload.refunded_at).to be_present
  end

  it "reports a charge Stripe cannot find and keeps going" do
    lost = pay(new_charge, for_team: FactoryBot.create(:team, :with_enough_people, race: requirement.race))
    set_columns(lost, charge_id: "ch_does_not_exist")

    result = reconcile(apply: true)

    expect(result.findings_for(:not_found).map(&:completed_requirement_id)).to eq([lost.id])
    expect(result.findings_for(:recorded).size).to eq(1)
  end

  it "limits itself to one race" do
    other_requirement = FactoryBot.create(:payment_requirement_with_tier)
    other_team = FactoryBot.create(:team, :with_enough_people, race: other_requirement.race)
    other_charge = new_charge
    other = pay(other_charge, for_team: other_team, req: other_requirement)
    Stripe::Refund.create(charge: other_charge.id)

    reconcile(race: requirement.race, apply: true)

    expect(refunded_cr.reload.refunded_at).to be_present
    expect(other.reload.refunded_at).to be_nil
  end

  it "asks Stripe for the refunds when the charge leaves them out (API 2022-11-15 on)" do
    stripe_refund = Stripe::Charge.retrieve(refunded_cr.charge_id).refunds.data.first
    stub_charge(refunded_cr, refunded: true, amount: 5000, amount_refunded: 5000)
    other = pay(new_charge, for_team: another_team) # its refund is in the list too and must not be used
    Stripe::Refund.create(charge: other.charge_id)

    reconcile(race: requirement.race, apply: true)

    refunded_cr.reload
    expect(refunded_cr.stripe_refund_id).to eq(stripe_refund.id)
    expect(refunded_cr.refunded_at).to eq(Time.at(stripe_refund.created).utc)
  end

  it "leaves a refunded charge alone when Stripe names no refund for it" do
    stub_charge(refunded_cr, refunded: true, amount: 5000, amount_refunded: 5000, refunds: { data: [] })
    allow(Stripe::Refund).to receive(:list).and_return(Stripe::ListObject.construct_from(data: []))

    result = reconcile(apply: true)

    expect(result.findings_for(:no_refund_details).map(&:completed_requirement_id)).to eq([refunded_cr.id])
    expect(refunded_cr.reload.refunded_at).to be_nil
  end

  it "reports a Stripe error or any other error on one payment and keeps going" do
    timeout = pay(new_charge, for_team: another_team)
    broken = pay(new_charge, for_team: another_team)
    allow(Stripe::Charge).to receive(:retrieve).with(timeout.charge_id).and_raise(Stripe::APIConnectionError,
                                                                                  "timed out")
    allow(Stripe::Charge).to receive(:retrieve).with(broken.charge_id).and_raise(ActiveRecord::StatementInvalid, "boom")
    progress = []

    result = reconcile(apply: true, progress: ->(done, total) { progress << [done, total] })

    expect(result.findings_for(:stripe_error).map(&:completed_requirement_id)).to eq([timeout.id])
    expect(result.findings_for(:stripe_error).first.detail).to eq("Stripe::APIConnectionError: timed out")
    expect(result.findings_for(:error).map(&:completed_requirement_id)).to eq([broken.id])
    expect(result.findings_for(:recorded).map(&:completed_requirement_id)).to eq([refunded_cr.id])
    expect(progress).to eq([[1, 3], [2, 3], [3, 3]])
  end

  it "reports a payment whose lock is held and writes nothing" do
    allow(Payments::AdvisoryLock).to receive(:with_lock).and_return(Payments::AdvisoryLock::HELD)

    result = reconcile(apply: true)

    expect(result.findings_for(:lock_held).map(&:completed_requirement_id)).to eq([refunded_cr.id])
    expect(refunded_cr.reload.refunded_at).to be_nil
  end

  it "lists a payment whose charge id is only in its metadata, and skips one with no charge at all" do
    legacy = pay(new_charge, for_team: another_team)
    legacy_charge = legacy.charge_id
    set_columns(legacy, charge_id: nil)
    no_charge = pay(new_charge, for_team: another_team)
    set_columns(no_charge, charge_id: "", metadata: JSON.generate({}))
    expect(Stripe::Charge).not_to receive(:retrieve).with(legacy_charge)

    result = reconcile(apply: true)

    expect(result.findings_for(:charge_only_in_metadata).map(&:completed_requirement_id)).to eq([legacy.id])
    expect(result.findings_for(:charge_only_in_metadata).first.charge_id).to eq(legacy_charge)
    expect(result.checked).to eq(1)
    expect(result.findings.map(&:completed_requirement_id)).not_to include(no_charge.id)
    expect(legacy.reload.refunded_at).to be_nil
  end

  it "skips payments without a Stripe charge and mock payments" do
    mock_requirement = MockPaymentRequirement.create!(name: "Mock fee", race: requirement.race)
    mock_team = FactoryBot.create(:team, :with_enough_people, race: requirement.race)
    details = { "charge_id" => "mock_1", "customer_id" => "c", "amount" => 5000 }
    mock_cr = mock_requirement.complete(mock_team.id, mock_team.user, details)
    expect(Stripe::Charge).not_to receive(:retrieve).with("mock_1")

    reconcile(apply: true)

    expect(mock_cr.reload.refunded_at).to be_nil
  end

  it "does not overwrite a payment staff recorded while it ran" do
    allow(Payments::AdvisoryLock).to receive(:with_lock).and_wrap_original do |original, **args, &block|
      original.call(**args) do
        staff_row = CompletedRequirement.find(refunded_cr.id)
        set_columns(staff_row, refunded_at: Time.utc(2026, 12, 1), refunded_by_id: team.user_id)
        block.call
      end
    end

    result = reconcile(apply: true)

    expect(result.findings_for(:recorded)).to be_empty
    expect(refunded_cr.reload.refunded_at).to eq(Time.utc(2026, 12, 1))
    expect(refunded_cr.refunded_by_id).to eq(team.user_id)
  end

  describe ".stripe_key" do
    def key(apply:, env: {}, default: nil) = described_class.stripe_key(apply: apply, env: env, default: default)

    it "prefers STRIPE_READ_ONLY_KEY and allows writing with it" do
      expect(key(apply: true, env: { "STRIPE_READ_ONLY_KEY" => "rk_live_abc" },
                 default: "sk_live_full")).to eq("rk_live_abc")
    end

    it "refuses to apply with the app's full live key, but allows a dry run and test keys" do
      expect { key(apply: true, default: "sk_live_full") }.to raise_error(described_class::UnsafeKey, /read-only key/)
      expect(key(apply: false, default: "sk_live_full")).to eq("sk_live_full")
      expect(key(apply: true, default: "sk_test_abc")).to eq("sk_test_abc")
    end

    it "refuses a STRIPE_READ_ONLY_KEY that is not restricted, and no key at all" do
      expect do
        key(apply: false,
            env: { "STRIPE_READ_ONLY_KEY" => "sk_live_full" })
      end.to raise_error(described_class::UnsafeKey, /restricted/)
      expect { key(apply: false) }.to raise_error(described_class::UnsafeKey, /No Stripe key/)
    end
  end
end
