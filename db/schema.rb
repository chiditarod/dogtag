# This file is auto-generated from the current state of the database. Instead
# of editing this file, please use the migrations feature of Active Record to
# incrementally modify your database, and then regenerate this schema definition.
#
# This file is the source Rails uses to define your schema when running `bin/rails
# db:schema:load`. When creating a new database, `bin/rails db:schema:load` tends to
# be faster and is potentially less error prone than running all of your
# migrations from scratch. Old migrations may fail to apply correctly if those
# migrations use external dependencies or application code.
#
# It's strongly recommended that you check this file into your version control system.

ActiveRecord::Schema[7.0].define(version: 2026_12_11_221431) do
  # These are extensions that must be enabled in order to support this database
  enable_extension "plpgsql"

  create_table "charge_attempts", force: :cascade do |t|
    t.bigint "team_id", null: false
    t.bigint "requirement_id", null: false
    t.bigint "user_id"
    t.text "idempotency_key", null: false
    t.text "stripe_params", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["requirement_id"], name: "index_charge_attempts_on_requirement_id"
    t.index ["team_id", "requirement_id"], name: "index_charge_attempts_on_team_id_and_requirement_id", unique: true
    t.index ["user_id"], name: "index_charge_attempts_on_user_id"
  end

  create_table "classy_cache_org_members", force: :cascade do |t|
    t.integer "classy_org_id"
    t.string "email"
    t.integer "classy_member_id"
    t.datetime "classy_updated_at", precision: nil
    t.index ["email", "classy_member_id", "classy_updated_at"], name: "index_classy_org_members", unique: true
  end

  create_table "completed_requirements", force: :cascade do |t|
    t.bigint "team_id"
    t.bigint "requirement_id"
    t.bigint "user_id"
    t.text "metadata"
    t.datetime "created_at", precision: nil
    t.datetime "updated_at", precision: nil
    t.text "charge_id"
    t.integer "amount_cents"
    t.datetime "refunded_at"
    t.text "stripe_refund_id"
    t.bigint "refunded_by_id"
    t.datetime "reopened_at"
    t.bigint "reopened_by_id"
    t.index ["charge_id"], name: "index_completed_requirements_on_charge_id"
    t.index ["refunded_by_id"], name: "index_completed_requirements_on_refunded_by_id"
    t.index ["reopened_by_id"], name: "index_completed_requirements_on_reopened_by_id"
    t.index ["requirement_id"], name: "index_completed_requirements_on_requirement_id"
    t.index ["team_id", "requirement_id"], name: "index_completed_requirements_on_team_id_and_requirement_id"
    t.index ["team_id", "requirement_id"], name: "index_completed_requirements_one_open_per_team_requirement", unique: true, where: "(reopened_at IS NULL)"
    t.index ["team_id"], name: "index_completed_requirements_on_team_id"
    t.index ["user_id"], name: "index_completed_requirements_on_user_id"
  end

  create_table "people", force: :cascade do |t|
    t.string "first_name"
    t.string "last_name"
    t.string "email"
    t.string "phone"
    t.datetime "created_at", precision: nil
    t.datetime "updated_at", precision: nil
    t.bigint "team_id"
    t.integer "experience"
    t.text "instagram"
    t.text "tiktok"
    t.index ["team_id"], name: "index_people_on_team_id"
  end

  create_table "races", force: :cascade do |t|
    t.string "name"
    t.datetime "race_datetime", precision: nil
    t.datetime "registration_open", precision: nil
    t.datetime "registration_close", precision: nil
    t.integer "max_teams"
    t.integer "people_per_team"
    t.datetime "created_at", precision: nil
    t.datetime "updated_at", precision: nil
    t.text "jsonform"
    t.string "filter_field"
    t.integer "classy_campaign_id"
    t.integer "classy_default_goal"
    t.datetime "final_edits_close", precision: nil, null: false
    t.text "experience_labels", default: [], null: false, array: true
    t.text "time_zone", default: "America/Chicago", null: false
    t.text "confirmation_text"
    t.boolean "featured"
    t.index ["featured"], name: "index_races_on_featured_headliner", unique: true, where: "featured"
  end

  create_table "refund_batch_items", force: :cascade do |t|
    t.bigint "refund_batch_id", null: false
    t.bigint "completed_requirement_id", null: false
    t.text "status", default: "queued", null: false
    t.text "error_code"
    t.text "message"
    t.datetime "finished_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["completed_requirement_id"], name: "index_refund_batch_items_on_completed_requirement_id"
    t.index ["completed_requirement_id"], name: "index_refund_batch_items_one_queued_per_payment", unique: true, where: "(status = 'queued'::text)"
    t.index ["refund_batch_id"], name: "index_refund_batch_items_on_refund_batch_id"
  end

  create_table "refund_batches", force: :cascade do |t|
    t.bigint "user_id", null: false
    t.bigint "retry_of_id"
    t.datetime "finished_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.boolean "reopen"
    t.index ["retry_of_id"], name: "index_refund_batches_on_retry_of_id"
    t.index ["user_id"], name: "index_refund_batches_on_user_id"
  end

  create_table "requirements", force: :cascade do |t|
    t.bigint "race_id"
    t.string "type"
    t.string "name"
    t.datetime "created_at", precision: nil
    t.datetime "updated_at", precision: nil
    t.index ["race_id"], name: "index_requirements_on_race_id"
  end

  create_table "sent_emails", force: :cascade do |t|
    t.text "mailer"
    t.text "action"
    t.text "recipient"
    t.text "subject"
    t.bigint "user_id"
    t.bigint "team_id"
    t.bigint "race_id"
    t.text "kind"
    t.text "dedupe_key"
    t.text "message_id"
    t.text "status", default: "queued"
    t.text "error"
    t.datetime "status_changed_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["message_id"], name: "index_sent_emails_on_message_id"
    t.index ["status"], name: "index_sent_emails_on_status"
    t.index ["team_id", "kind", "dedupe_key"], name: "index_sent_emails_on_team_kind_dedupe_key", unique: true, where: "(dedupe_key IS NOT NULL)"
    t.index ["team_id"], name: "index_sent_emails_on_team_id"
  end

  create_table "super_bonus_passes", force: :cascade do |t|
    t.bigint "user_id", null: false
    t.bigint "race_id", null: false
    t.bigint "granted_by_id"
    t.text "note"
    t.bigint "team_id"
    t.datetime "reserved_at"
    t.datetime "used_at"
    t.datetime "revoked_at"
    t.bigint "revoked_by_id"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["team_id"], name: "index_super_bonus_passes_on_team_id"
    t.index ["team_id"], name: "index_super_bonus_passes_one_live_per_team", unique: true, where: "((used_at IS NULL) AND (revoked_at IS NULL) AND (team_id IS NOT NULL))"
    t.index ["user_id", "race_id"], name: "index_super_bonus_passes_on_user_id_and_race_id"
  end

  create_table "team_buddies", force: :cascade do |t|
    t.bigint "team_id", null: false
    t.bigint "buddy_team_id", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["buddy_team_id"], name: "index_team_buddies_on_buddy_team_id"
    t.index ["team_id", "buddy_team_id"], name: "index_team_buddies_on_team_id_and_buddy_team_id", unique: true
    t.index ["team_id"], name: "index_team_buddies_on_team_id"
  end

  create_table "teams", force: :cascade do |t|
    t.string "name"
    t.bigint "user_id"
    t.datetime "created_at", precision: nil
    t.datetime "updated_at", precision: nil
    t.text "description"
    t.string "twitter"
    t.datetime "notified_at", precision: nil
    t.integer "race_id"
    t.integer "experience"
    t.string "buddies"
    t.string "wildcard"
    t.text "private_comments"
    t.text "jsonform"
    t.boolean "finalized"
    t.integer "assigned_team_number"
    t.integer "classy_id"
    t.integer "classy_fundraiser_page_id"
    t.boolean "new_team"
    t.boolean "new_team_overridden"
    t.datetime "confirmation_seen_at"
    t.text "other_buddies"
    t.boolean "collaborating"
    t.bigint "captain_id"
    t.boolean "captain_inferred"
    t.index ["captain_id"], name: "index_teams_on_captain_id"
    t.index ["race_id", "assigned_team_number"], name: "index_teams_on_race_and_team_number", unique: true, where: "(assigned_team_number IS NOT NULL)"
    t.index ["race_id"], name: "index_teams_on_race_id"
    t.index ["user_id"], name: "index_teams_on_user_id"
  end

  create_table "tiers", force: :cascade do |t|
    t.bigint "requirement_id"
    t.datetime "begin_at", precision: nil
    t.integer "price"
    t.datetime "created_at", precision: nil
    t.datetime "updated_at", precision: nil
    t.index ["requirement_id"], name: "index_tiers_on_requirement_id"
  end

  create_table "users", force: :cascade do |t|
    t.string "first_name"
    t.string "last_name"
    t.string "phone"
    t.datetime "created_at", precision: nil
    t.datetime "updated_at", precision: nil
    t.string "email", default: "", null: false
    t.string "crypted_password", default: "", null: false
    t.string "password_salt", default: "", null: false
    t.string "persistence_token", default: "", null: false
    t.string "single_access_token", default: "", null: false
    t.string "perishable_token", default: "", null: false
    t.integer "login_count", default: 0, null: false
    t.integer "failed_login_count", default: 0, null: false
    t.datetime "last_request_at", precision: nil
    t.datetime "current_login_at", precision: nil
    t.datetime "last_login_at", precision: nil
    t.string "current_login_ip"
    t.string "last_login_ip"
    t.string "stripe_customer_id"
    t.integer "roles_mask"
    t.integer "classy_id"
  end

  add_foreign_key "charge_attempts", "requirements", on_delete: :cascade
  add_foreign_key "charge_attempts", "teams", on_delete: :cascade
  add_foreign_key "charge_attempts", "users", on_delete: :nullify
  add_foreign_key "completed_requirements", "users", column: "refunded_by_id", on_delete: :nullify
  add_foreign_key "completed_requirements", "users", column: "reopened_by_id", on_delete: :nullify
  add_foreign_key "refund_batch_items", "completed_requirements", on_delete: :cascade
  add_foreign_key "refund_batch_items", "refund_batches", on_delete: :cascade
  add_foreign_key "refund_batches", "refund_batches", column: "retry_of_id", on_delete: :nullify
  add_foreign_key "refund_batches", "users"
  add_foreign_key "super_bonus_passes", "races", on_delete: :cascade
  add_foreign_key "super_bonus_passes", "teams", on_delete: :nullify
  add_foreign_key "super_bonus_passes", "users", column: "granted_by_id", on_delete: :nullify
  add_foreign_key "super_bonus_passes", "users", column: "revoked_by_id", on_delete: :nullify
  add_foreign_key "super_bonus_passes", "users", on_delete: :cascade
  add_foreign_key "team_buddies", "teams", column: "buddy_team_id", on_delete: :cascade
  add_foreign_key "team_buddies", "teams", on_delete: :cascade
  add_foreign_key "teams", "people", column: "captain_id", on_delete: :nullify
  add_foreign_key "teams", "users", validate: false
end
