# frozen_string_literal: true

# A card charge sent to Stripe whose outcome the app has not recorded yet (Payments::ChargeTeam). Written
# before Stripe::Charge.create, removed once the outcome is known, so the next attempt for the same team and
# fee replays the same idempotency key and parameters instead of charging the card a second time.
class CreateChargeAttempts < ActiveRecord::Migration[8.0]
  def change
    create_table :charge_attempts do |t|
      t.references :team, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.references :requirement, null: false, foreign_key: { on_delete: :cascade }
      t.references :user, foreign_key: { on_delete: :nullify }
      t.text :idempotency_key, null: false
      t.text :stripe_params, null: false
      t.timestamps
    end

    add_index :charge_attempts, %i[team_id requirement_id], unique: true
  end
end
