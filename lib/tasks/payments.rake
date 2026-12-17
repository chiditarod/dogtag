# frozen_string_literal: true

namespace :payments do
  desc "Record refunds made at Stripe but missing here. APPLY=1 writes (default: dry run); RACE_ID=n for one race; " \
       "STRIPE_READ_ONLY_KEY (rk_...) is the key used"
  task reconcile_stripe_refunds: :environment do
    race = Race.find(ENV["RACE_ID"]) if ENV["RACE_ID"].present?
    apply = ENV["APPLY"] == "1"
    begin
      Stripe.api_key = Payments::ReconcileStripeRefunds.stripe_key(apply: apply)
    rescue Payments::ReconcileStripeRefunds::UnsafeKey => e
      abort e.message
    end
    key_source = ENV["STRIPE_READ_ONLY_KEY"].present? ? "STRIPE_READ_ONLY_KEY" : "the app key"
    puts "Stripe key: #{Stripe.api_key[0, 8]}... (#{key_source})"
    progress = ->(done, total) { warn "  checked #{done} of #{total}" if (done % 100).zero? || done == total }
    result = Payments::ReconcileStripeRefunds.call(race: race, apply: apply, progress: progress)

    mode = apply ? "APPLIED" : "DRY RUN (nothing written; APPLY=1 to record)"
    puts "#{mode}: checked #{result.checked} unrefunded payments#{" in #{race.name}" if race}."
    refunded = result.findings.select { |item| %i[refunded recorded].include?(item.code) }
    refunded.group_by(&:race_id).sort.each do |race_id, findings|
      line = format("refunded: %3d payments, $%.2f", findings.size, findings.sum(&:amount_cents) / 100.0)
      puts "  race #{race_id.to_s.ljust(4)} #{Race.find(race_id).name.ljust(30)} #{line}"
    end
    refunded.each do |item|
      puts "  payment #{item.completed_requirement_id} race #{item.race_id} #{item.charge_id}: #{item.detail}"
    end
    Payments::ReconcileStripeRefunds::CODES.excluding(:refunded, :recorded).each do |code|
      list = result.findings_for(code)
      next if list.empty?

      puts "#{code} (#{list.size}, left alone):"
      list.each do |item|
        puts "  payment #{item.completed_requirement_id} race #{item.race_id} #{item.charge_id}: #{item.detail}"
      end
    end
  end
end
