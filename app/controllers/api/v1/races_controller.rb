class Api::V1::RacesController < Api::V1::BaseController
  # Cached for a few seconds (RaceListCache), so the body must be the same for every viewer.
  def index
    body = RaceListCache.fetch do
      races = load_races
      [render_to_string(:index, formats: :json), races]
    end
    render json: body
  end

  def show
    @race = Race.find(params[:id])
  end

  private

  def load_races
    races = Race.current.includes(:requirements).to_a
    Race.preload_registration_data(races)
    # After the preload: registration_status reads the preloaded finalized-team count.
    @races = races.sort_by(&:registration_sort_key)
  end
end
