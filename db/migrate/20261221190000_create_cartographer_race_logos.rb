# frozen_string_literal: true

class CreateCartographerRaceLogos < ActiveRecord::Migration[8.0]
  def change
    create_table :cartographer_race_logos do |t|
      t.references :race, null: false, index: { unique: true }, foreign_key: { on_delete: :cascade }
      t.text :filename, null: false
      t.text :content_type, null: false
      t.integer :byte_size, null: false
      t.binary :data, null: false
      t.timestamps
    end
  end
end
