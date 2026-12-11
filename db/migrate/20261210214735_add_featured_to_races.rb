# frozen_string_literal: true

class AddFeaturedToRaces < ActiveRecord::Migration[8.0]
  def change
    # Nullable on purpose: the partial unique index below only looks at true rows, and booleans stay
    # nullable unless a feature needs otherwise.
    add_column :races, :featured, :boolean # rubocop:disable Rails/ThreeStateBooleanColumn
    # At most one race is the headliner. The index only covers featured rows, so any number of
    # races can be false or null.
    add_index :races, :featured, unique: true, where: "featured", name: "index_races_on_featured_headliner"
  end
end
