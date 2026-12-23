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

ActiveRecord::Schema[8.0].define(version: 2026_12_23_030000) do
  # These are extensions that must be enabled in order to support this database
  enable_extension "pg_catalog.plpgsql"

  create_table "cartographer_exports", force: :cascade do |t|
    t.bigint "route_plan_id", null: false
    t.bigint "job_id"
    t.bigint "user_id"
    t.text "export_type", null: false
    t.text "filename", null: false
    t.text "content_type", null: false
    t.integer "byte_size", null: false
    t.binary "data", null: false
    t.datetime "expires_at", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["expires_at"], name: "index_cartographer_exports_on_expires_at"
    t.index ["job_id"], name: "index_cartographer_exports_on_job_id"
    t.index ["route_plan_id", "export_type", "created_at"], name: "index_cartographer_exports_on_plan_type_created"
    t.index ["user_id"], name: "index_cartographer_exports_on_user_id"
  end

  create_table "cartographer_jobs", force: :cascade do |t|
    t.bigint "route_plan_id"
    t.bigint "user_id"
    t.text "job_type", null: false
    t.text "status", default: "pending", null: false
    t.text "jid"
    t.integer "progress", default: 0, null: false
    t.integer "total", default: 0, null: false
    t.text "message"
    t.jsonb "metadata", default: {}, null: false
    t.datetime "started_at"
    t.datetime "finished_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["route_plan_id", "job_type", "status"], name: "index_cartographer_jobs_on_plan_type_status"
    t.index ["user_id"], name: "index_cartographer_jobs_on_user_id"
  end

  create_table "cartographer_legs", force: :cascade do |t|
    t.float "distance", null: false
    t.bigint "start_id", null: false
    t.bigint "finish_id", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["finish_id"], name: "index_cartographer_legs_on_finish_id"
    t.index ["start_id", "finish_id"], name: "index_cartographer_legs_on_start_id_and_finish_id", unique: true
    t.check_constraint "distance >= 0::double precision", name: "check_cartographer_legs_non_negative_distance"
    t.check_constraint "start_id <> finish_id", name: "check_cartographer_legs_distinct_endpoints"
  end

  create_table "cartographer_legs_routes", force: :cascade do |t|
    t.bigint "leg_id", null: false
    t.bigint "route_id", null: false
    t.integer "position", null: false
    t.index ["leg_id"], name: "index_cartographer_legs_routes_on_leg_id"
    t.index ["route_id", "position"], name: "index_cartographer_legs_routes_on_route_id_and_position", unique: true
  end

  create_table "cartographer_location_images", force: :cascade do |t|
    t.bigint "location_id", null: false
    t.text "kind", null: false
    t.text "status", default: "available", null: false
    t.text "digest", null: false
    t.text "content_type"
    t.integer "byte_size", default: 0, null: false
    t.binary "data"
    t.datetime "fetched_at", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["fetched_at", "id"], name: "index_cartographer_location_images_on_fetched_at_and_id"
    t.index ["location_id", "kind"], name: "index_cartographer_location_images_on_location_id_and_kind", unique: true
    t.check_constraint "kind = ANY (ARRAY['map'::text, 'street_view'::text])", name: "check_cartographer_location_images_kind"
    t.check_constraint "status = ANY (ARRAY['available'::text, 'unavailable'::text])", name: "check_cartographer_location_images_status"
  end

  create_table "cartographer_locations", force: :cascade do |t|
    t.text "name", null: false
    t.integer "max_capacity", null: false
    t.integer "ideal_capacity", null: false
    t.text "street_address"
    t.text "city"
    t.text "state"
    t.text "zip"
    t.text "country"
    t.float "lat"
    t.float "lng"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["name"], name: "index_cartographer_locations_on_name", unique: true
  end

  create_table "cartographer_locations_route_plans", force: :cascade do |t|
    t.bigint "location_id", null: false
    t.bigint "route_plan_id", null: false
    t.index ["location_id"], name: "index_cartographer_locations_route_plans_on_location_id"
    t.index ["route_plan_id", "location_id"], name: "index_cartographer_loc_plans_on_plan_and_loc", unique: true
  end

  create_table "cartographer_race_logos", force: :cascade do |t|
    t.bigint "race_id", null: false
    t.text "filename", null: false
    t.text "content_type", null: false
    t.integer "byte_size", null: false
    t.binary "data", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["race_id"], name: "index_cartographer_race_logos_on_race_id", unique: true
  end

  create_table "cartographer_route_maps", force: :cascade do |t|
    t.bigint "route_id", null: false
    t.text "content_type", null: false
    t.integer "byte_size", null: false
    t.text "digest", null: false
    t.binary "data", null: false
    t.datetime "fetched_at", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["route_id"], name: "index_cartographer_route_maps_on_route_id", unique: true
  end

  create_table "cartographer_route_plan_logos", force: :cascade do |t|
    t.bigint "route_plan_id", null: false
    t.text "filename", null: false
    t.text "content_type", null: false
    t.integer "byte_size", null: false
    t.binary "data", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["route_plan_id"], name: "index_cartographer_route_plan_logos_on_route_plan_id", unique: true
  end

  create_table "cartographer_route_plans", force: :cascade do |t|
    t.bigint "race_id", null: false
    t.text "name", null: false
    t.boolean "active", default: false, null: false
    t.integer "num_stops", null: false
    t.float "min_total_distance", null: false
    t.float "max_total_distance", null: false
    t.float "min_leg_distance", null: false
    t.float "max_leg_distance", null: false
    t.bigint "start_id", null: false
    t.bigint "finish_id", null: false
    t.integer "distance_unit", default: 0, null: false
    t.integer "extra_timecards", default: 0, null: false
    t.text "checkin_card_content"
    t.integer "blank_checkin_cards", default: 0, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["finish_id"], name: "index_cartographer_route_plans_on_finish_id"
    t.index ["race_id", "name"], name: "index_cartographer_route_plans_on_race_id_and_name", unique: true
    t.index ["race_id"], name: "index_cartographer_route_plans_one_active_per_race", unique: true, where: "active"
    t.index ["start_id"], name: "index_cartographer_route_plans_on_start_id"
  end

  create_table "cartographer_routes", force: :cascade do |t|
    t.bigint "route_plan_id", null: false
    t.text "name"
    t.boolean "leg_threshold_crossed", default: false, null: false
    t.boolean "complete", default: false, null: false
    t.boolean "selected", default: false, null: false
    t.boolean "custom", default: false, null: false
    t.decimal "rarity_score", precision: 5, scale: 1
    t.text "notes"
    t.text "leg_sequence_fingerprint"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["route_plan_id", "leg_sequence_fingerprint"], name: "index_cartographer_routes_on_plan_and_fingerprint", unique: true, where: "(leg_sequence_fingerprint IS NOT NULL)"
    t.index ["route_plan_id", "selected"], name: "index_cartographer_routes_on_plan_selected", where: "selected"
    t.index ["route_plan_id"], name: "index_cartographer_routes_on_route_plan_id"
  end

  create_table "cartographer_team_assignments", force: :cascade do |t|
    t.bigint "route_plan_id", null: false
    t.bigint "team_id", null: false
    t.bigint "route_id", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["route_id"], name: "index_cartographer_team_assignments_on_route_id"
    t.index ["route_plan_id", "team_id"], name: "idx_on_route_plan_id_team_id_3c8e529493", unique: true
    t.index ["team_id"], name: "index_cartographer_team_assignments_on_team_id"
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
    t.bigint "captain_id"
    t.boolean "captain_inferred"
    t.boolean "collaborating"
    t.datetime "finalized_at"
    t.integer "bib_number"
    t.index ["captain_id"], name: "index_teams_on_captain_id"
    t.index ["race_id", "assigned_team_number"], name: "index_teams_on_race_and_team_number", unique: true, where: "(assigned_team_number IS NOT NULL)"
    t.index ["race_id", "bib_number"], name: "index_teams_on_race_id_and_bib_number", unique: true, where: "(bib_number IS NOT NULL)"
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

  add_foreign_key "cartographer_exports", "cartographer_jobs", column: "job_id", on_delete: :nullify
  add_foreign_key "cartographer_exports", "cartographer_route_plans", column: "route_plan_id", on_delete: :cascade
  add_foreign_key "cartographer_exports", "users", on_delete: :nullify
  add_foreign_key "cartographer_jobs", "cartographer_route_plans", column: "route_plan_id", on_delete: :cascade
  add_foreign_key "cartographer_jobs", "users", on_delete: :nullify
  add_foreign_key "cartographer_legs", "cartographer_locations", column: "finish_id", on_delete: :restrict
  add_foreign_key "cartographer_legs", "cartographer_locations", column: "start_id", on_delete: :restrict
  add_foreign_key "cartographer_legs_routes", "cartographer_legs", column: "leg_id", on_delete: :restrict
  add_foreign_key "cartographer_legs_routes", "cartographer_routes", column: "route_id", on_delete: :cascade
  add_foreign_key "cartographer_location_images", "cartographer_locations", column: "location_id", on_delete: :cascade
  add_foreign_key "cartographer_locations_route_plans", "cartographer_locations", column: "location_id", on_delete: :restrict
  add_foreign_key "cartographer_locations_route_plans", "cartographer_route_plans", column: "route_plan_id", on_delete: :cascade
  add_foreign_key "cartographer_race_logos", "races", on_delete: :cascade
  add_foreign_key "cartographer_route_maps", "cartographer_routes", column: "route_id", on_delete: :cascade
  add_foreign_key "cartographer_route_plan_logos", "cartographer_route_plans", column: "route_plan_id", on_delete: :cascade
  add_foreign_key "cartographer_route_plans", "cartographer_locations", column: "finish_id", on_delete: :restrict
  add_foreign_key "cartographer_route_plans", "cartographer_locations", column: "start_id", on_delete: :restrict
  add_foreign_key "cartographer_route_plans", "races", on_delete: :cascade
  add_foreign_key "cartographer_routes", "cartographer_route_plans", column: "route_plan_id", on_delete: :cascade
  add_foreign_key "cartographer_team_assignments", "cartographer_route_plans", column: "route_plan_id", on_delete: :cascade
  add_foreign_key "cartographer_team_assignments", "cartographer_routes", column: "route_id", on_delete: :cascade
  add_foreign_key "cartographer_team_assignments", "teams", on_delete: :cascade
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
