# frozen_string_literal: true

require "spec_helper"

describe Teams::UnrefundedPayments do
  let(:race) { FactoryBot.create(:race) }
  let(:team) { FactoryBot.create(:team, race: race) }

  # A team completes each requirement once, so every payment gets its own fee.
  def payment(for_team = team, **attrs)
    requirement = FactoryBot.create(:payment_requirement_with_tier, race: race)
    attrs = { charge_id: "ch_#{SecureRandom.hex(6)}" }.merge(attrs)
    FactoryBot.create(:completed_requirement, requirement: requirement, team: for_team, **attrs)
  end

  def query_count(&)
    count = 0
    callback = lambda do |*, payload|
      count += 1 unless payload[:cached] || %w[SCHEMA TRANSACTION].include?(payload[:name])
    end
    ActiveSupport::Notifications.subscribed(callback, "sql.active_record", &)
    count
  end

  describe ".for" do
    it "returns a paid payment with its status and requirement" do
      paid = payment
      rows = described_class.for([team.id])

      expect(rows.keys).to eq([team.id])
      expect(rows[team.id]).to eq([paid])
      expect(rows[team.id].first.payment_status).to eq("paid")
      expect(rows[team.id].first.association(:requirement)).to be_loaded
    end

    it "leaves out refunded, reopened and not refundable payments" do
      payment(refunded_at: Time.current)
      payment(refunded_at: Time.current, reopened_at: Time.current)
      payment(charge_id: nil)

      expect(described_class.for([team.id])).to eq({})
    end

    it "returns a payment with a queued refund as refunding" do
      cr = payment
      FactoryBot.create(:refund_batch_item, completed_requirement: cr)

      rows = described_class.for([team.id])
      expect(rows[team.id]).to eq([cr])
      expect(rows[team.id].first.payment_status).to eq("refunding")
    end

    it "keys several teams in a fixed number of queries" do
      other = FactoryBot.create(:team, race: race)
      a = payment
      b = payment(other)

      result = nil
      expect(query_count { result = described_class.for([team.id, other.id]) }).to be <= 3
      expect(result).to eq(team.id => [a], other.id => [b])
    end
  end

  describe "CompletedRequirement.unrefunded" do
    it "matches paid and refunding rows only" do
      paid = payment
      refunding = payment
      FactoryBot.create(:refund_batch_item, completed_requirement: refunding)
      payment(refunded_at: Time.current)

      expect(CompletedRequirement.unrefunded).to contain_exactly(paid, refunding)
    end
  end

  describe "Team#unrefunded_payments" do
    it "lists the team's unrefunded payments, or none" do
      expect(team.unrefunded_payments).to eq([])
      paid = payment
      payment(refunded_at: Time.current)

      expect(team.unrefunded_payments).to eq([paid])
    end
  end
end
