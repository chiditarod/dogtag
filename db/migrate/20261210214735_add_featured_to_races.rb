class AddFeaturedToRaces < ActiveRecord::Migration[8.0]
  def change
    add_column :races, :featured, :boolean
    # At most one race is the headliner. The index only covers featured rows, so any number of
    # races can be false or null.
    add_index :races, :featured, unique: true, where: "featured", name: "index_races_on_featured_headliner"
  end
end
