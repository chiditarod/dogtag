class Api::V1::TeamsController < Api::V1::BaseController
  before_action :require_api_user!

  def index
    authorize!(:index, Team)
    @teams = Team.where(user: current_user).order(created_at: :desc)
      .includes(:people, :completed_requirements, :all_completed_requirements, :requirements, race: :requirements).to_a
    Race.preload_registration_data(@teams.map(&:race))
  end

  def show
    @team = Team.includes(:people, race: :requirements).find(params[:id])
    authorize!(:show, @team)
  end

  def create
    authorize!(:create, Team)
    @race = Race.find(params[:race_id])
    access = RegistrationAccess.new(user: current_user, race: @race)
    raise CanCan::AccessDenied.new(I18n.t("api.errors.registration_closed")) unless access.allowed?(:create_team)

    @team = Team.new(params.expect(team: [:name, :description, :experience]))
    @team.subscribe(TeamAuditor.new)
    @team.user = current_user
    @team.race = @race

    # A team let in by a Super Bonus Pass reserves it in the same transaction, so it is never
    # created without one.
    via_pass = access.via_pass?(:create_team)
    pass_taken = false
    saved = Team.transaction do
      next false unless @team.save
      next true if !via_pass || access.reserve_pass!(@team)

      pass_taken = true
      raise ActiveRecord::Rollback
    end
    raise CanCan::AccessDenied.new(I18n.t("api.errors.registration_closed")) if pass_taken

    saved ? render(:show, status: :created) : render_errors(@team)
  end

  def update
    @team = Team.find(params[:id])
    authorize!(:show, @team)
    authorize_update!(@team, @team)
    reserve_pass_for_update!(@team)
    @team.subscribe(TeamAuditor.new)

    fields = [:name, :description, :experience]
    fields << :new_team_setting if StaffTeamPermissions.new_team_setter?(current_user)

    if @team.update(params.expect(team: fields))
      render :show
    else
      render_errors(@team)
    end
  end

  def destroy
    team = Team.find(params[:id])
    authorize!(:destroy, team)
    return render_errors(I18n.t("teams.destroy.has_payments"), status: :conflict, code: :has_payments) if team.all_completed_requirements.any?

    team.destroy!
    head :no_content
  end
end
