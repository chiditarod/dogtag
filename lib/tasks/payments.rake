# frozen_string_literal: true

namespace :payments do
  desc "Record refunds made at Stripe but missing here. Dry run unless APPLY=1; RACE_ID=n limits it to one race"
  task reconcile_stripe_refunds: :environment do
    race = Race.find(ENV["RACE_ID"]) if ENV["RACE_ID"].present?
    apply = ENV["APPLY"] == "1"
    result = Payments::ReconcileStripeRefunds.call(race: race, apply: apply)

    mode = apply ? "APPLIED" : "DRY RUN (nothing written; APPLY=1 to record)"
    puts "#{mode}: checked #{result.checked} unrefunded payments#{" in #{race.name}" if race}."
    result.findings.group_by(&:race_id).sort.each do |race_id, findings|
      refunded = findings.select { |item| %i[refunded recorded].include?(item.code) }
      line = format("refunded: %3d payments, $%.2f", refunded.size, refunded.sum(&:amount_cents) / 100.0)
      puts "  race #{race_id.to_s.ljust(4)} #{Race.find(race_id).name.ljust(30)} #{line}"
    end
    Payments::ReconcileStripeRefunds::CODES.excluding(:refunded, :recorded).each do |code|
      list = result.with(code)
      next if list.empty?

      puts "#{code} (#{list.size}, left alone):"
      list.each do |item|
        puts "  payment #{item.completed_requirement_id} race #{item.race_id} #{item.charge_id}: #{item.detail}"
      end
    end
  end
end
