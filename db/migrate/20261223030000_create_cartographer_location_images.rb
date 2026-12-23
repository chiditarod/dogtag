# frozen_string_literal: true

class CreateCartographerLocationImages < ActiveRecord::Migration[8.0]
  def change
    create_table :cartographer_location_images do |t|
      t.references :location, null: false, index: false,
                              foreign_key: { to_table: :cartographer_locations, on_delete: :cascade }
      t.text :kind, null: false
      t.text :status, null: false, default: "available"
      t.text :digest, null: false
      t.text :content_type
      t.integer :byte_size, null: false, default: 0
      t.binary :data
      t.datetime :fetched_at, null: false
      t.timestamps
    end

    add_index :cartographer_location_images, %i[location_id kind], unique: true
    add_index :cartographer_location_images, %i[fetched_at id],
              name: "index_cartographer_location_images_on_fetched_at_and_id"
    add_check_constraint :cartographer_location_images, "kind IN ('map', 'street_view')",
                         name: "check_cartographer_location_images_kind"
    add_check_constraint :cartographer_location_images, "status IN ('available', 'unavailable')",
                         name: "check_cartographer_location_images_status"
  end
end
