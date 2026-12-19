# frozen_string_literal: true

class CreateCartographerTables < ActiveRecord::Migration[8.0]
  def change
    create_table :cartographer_locations do |t|
      t.text :name, null: false
      t.integer :max_capacity, null: false
      t.integer :ideal_capacity, null: false
      t.text :street_address
      t.text :city
      t.text :state
      t.text :zip
      t.text :country
      t.float :lat
      t.float :lng
      t.timestamps
    end
    add_index :cartographer_locations, :name, unique: true

    create_table :cartographer_legs do |t|
      t.float :distance, null: false
      t.references :start, null: false, index: false,
                           foreign_key: { to_table: :cartographer_locations, on_delete: :restrict }
      t.references :finish, null: false, foreign_key: { to_table: :cartographer_locations, on_delete: :restrict }
      t.timestamps
    end
    add_index :cartographer_legs, %i[start_id finish_id], unique: true
    add_check_constraint :cartographer_legs, "start_id <> finish_id",
                         name: "check_cartographer_legs_distinct_endpoints"
    add_check_constraint :cartographer_legs, "distance >= 0",
                         name: "check_cartographer_legs_non_negative_distance"

    create_table :cartographer_route_plans do |t|
      t.references :race, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.text :name, null: false
      t.boolean :active, default: false, null: false
      t.integer :num_stops, null: false
      t.float :min_total_distance, null: false
      t.float :max_total_distance, null: false
      t.float :min_leg_distance, null: false
      t.float :max_leg_distance, null: false
      t.references :start, null: false, foreign_key: { to_table: :cartographer_locations, on_delete: :restrict }
      t.references :finish, null: false, foreign_key: { to_table: :cartographer_locations, on_delete: :restrict }
      t.integer :distance_unit, default: 0, null: false
      t.integer :extra_timecards, default: 0, null: false
      t.text :checkin_card_content
      t.integer :blank_checkin_cards, default: 0, null: false
      t.timestamps
    end
    add_index :cartographer_route_plans, %i[race_id name], unique: true
    add_index :cartographer_route_plans, :race_id,
              unique: true,
              where: "active",
              name: "index_cartographer_route_plans_one_active_per_race"

    create_table :cartographer_locations_route_plans do |t| # rubocop:disable Rails/CreateTableWithTimestamps
      t.references :location, null: false, foreign_key: { to_table: :cartographer_locations, on_delete: :restrict }
      t.references :route_plan, null: false, index: false,
                                foreign_key: { to_table: :cartographer_route_plans, on_delete: :cascade }
    end
    add_index :cartographer_locations_route_plans, %i[route_plan_id location_id],
              unique: true,
              name: "index_cartographer_loc_plans_on_plan_and_loc"

    create_table :cartographer_route_plan_logos do |t|
      t.references :route_plan, null: false,
                                index: { unique: true },
                                foreign_key: { to_table: :cartographer_route_plans, on_delete: :cascade }
      t.text :filename, null: false
      t.text :content_type, null: false
      t.integer :byte_size, null: false
      t.binary :data, null: false
      t.timestamps
    end

    create_table :cartographer_routes do |t|
      t.references :route_plan, null: false, foreign_key: { to_table: :cartographer_route_plans, on_delete: :cascade }
      t.text :name
      t.boolean :leg_threshold_crossed, default: false, null: false
      t.boolean :complete, default: false, null: false
      t.boolean :selected, default: false, null: false
      t.boolean :custom, default: false, null: false
      t.decimal :rarity_score, precision: 5, scale: 1
      t.text :notes
      t.text :leg_sequence_fingerprint
      t.timestamps
    end
    add_index :cartographer_routes, %i[route_plan_id leg_sequence_fingerprint],
              unique: true,
              where: "leg_sequence_fingerprint IS NOT NULL",
              name: "index_cartographer_routes_on_plan_and_fingerprint"
    add_index :cartographer_routes, %i[route_plan_id selected],
              where: "selected",
              name: "index_cartographer_routes_on_plan_selected"

    create_table :cartographer_route_maps do |t|
      t.references :route, null: false,
                           index: { unique: true },
                           foreign_key: { to_table: :cartographer_routes, on_delete: :cascade }
      t.text :content_type, null: false
      t.integer :byte_size, null: false
      t.text :digest, null: false
      t.binary :data, null: false
      t.datetime :fetched_at, null: false
      t.timestamps
    end

    create_table :cartographer_legs_routes do |t| # rubocop:disable Rails/CreateTableWithTimestamps
      t.references :leg, null: false, foreign_key: { to_table: :cartographer_legs, on_delete: :restrict }
      t.references :route, null: false, index: false,
                           foreign_key: { to_table: :cartographer_routes, on_delete: :cascade }
      t.integer :position, null: false
    end
    add_index :cartographer_legs_routes, %i[route_id position], unique: true

    create_table :cartographer_team_assignments do |t|
      t.references :route_plan, null: false, index: false,
                                foreign_key: { to_table: :cartographer_route_plans, on_delete: :cascade }
      t.references :team, null: false, foreign_key: { on_delete: :cascade }
      t.references :route, null: false, foreign_key: { to_table: :cartographer_routes, on_delete: :cascade }
      t.timestamps
    end
    add_index :cartographer_team_assignments, %i[route_plan_id team_id], unique: true

    create_table :cartographer_jobs do |t|
      t.references :route_plan, index: false, foreign_key: { to_table: :cartographer_route_plans, on_delete: :cascade }
      t.references :user, foreign_key: { on_delete: :nullify }
      t.text :job_type, null: false
      t.text :status, default: "pending", null: false
      t.text :jid
      t.integer :progress, default: 0, null: false
      t.integer :total, default: 0, null: false
      t.text :message
      t.jsonb :metadata, default: {}, null: false
      t.datetime :started_at
      t.datetime :finished_at
      t.timestamps
    end
    add_index :cartographer_jobs, %i[route_plan_id job_type status],
              name: "index_cartographer_jobs_on_plan_type_status"

    create_table :cartographer_exports do |t|
      t.references :route_plan, null: false, index: false,
                                foreign_key: { to_table: :cartographer_route_plans, on_delete: :cascade }
      t.references :job, foreign_key: { to_table: :cartographer_jobs, on_delete: :nullify }
      t.references :user, foreign_key: { on_delete: :nullify }
      t.text :export_type, null: false
      t.text :filename, null: false
      t.text :content_type, null: false
      t.integer :byte_size, null: false
      t.binary :data, null: false
      t.datetime :expires_at, null: false
      t.timestamps
    end
    add_index :cartographer_exports, :expires_at
    add_index :cartographer_exports, %i[route_plan_id export_type created_at],
              name: "index_cartographer_exports_on_plan_type_created"
  end
end
