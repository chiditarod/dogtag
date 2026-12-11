# frozen_string_literal: true

# The one place that answers "may this user do X on this race right now?" for registration.
# It answers only the time and capacity question; ownership checks stay in the Ability.
# Admins and operators ("staff") keep today's reach: any time, except people edits, which
# PersonValidator closes after final_edits_close for everyone.
#
# A Super Bonus Pass opens what a full or closed race refuses a racer, from registration_open until
# final_edits_close, for one unfinalized team. Callers ask via_pass? before acting and call
# reserve_pass! before the side effect (create, write, charge), refusing if it returns nil.
class RegistrationAccess
  ACTIONS = %i[create_team edit_team edit_people pay delete_team].freeze

  def initialize(user:, race:, team: nil)
    @user = user
    @race = race
    @team = team
  end

  def allowed?(action)
    without_pass?(action) || via_pass?(action)
  end

  def staff? = user.present? && user.is_any_of?(:admin, :operator)

  # True when the action is allowed only because of a Super Bonus Pass. Staff never need one, and
  # deleting a team never goes through one.
  def via_pass?(action)
    return false if without_pass?(action) || staff? || action == :delete_team

    pass_opens?
  end

  # Holds the user's oldest available pass for the team, under the race row lock (FOR NO KEY UPDATE,
  # as in Team#finalize) so two requests cannot take one pass (lock order: race row, then pass rows).
  # Returns the team's live pass (a no-op if it already holds one), or nil when none is available any
  # more (revoked, used or taken meanwhile). Joins an open transaction, so team create can reserve
  # with the new team.
  def reserve_pass!(team)
    remove_instance_variable(:@available_pass) if defined?(@available_pass)
    remove_instance_variable(:@team_reservation) if defined?(@team_reservation)
    SuperBonusPass.transaction do
      race.lock!("FOR NO KEY UPDATE")
      held = SuperBonusPass.live.where(team_id: team.id).lock.first
      next held if held

      pass = SuperBonusPass.available.where(user_id: user.id, race_id: race.id).order(:created_at, :id).lock.first
      pass&.update!(team_id: team.id, reserved_at: Time.zone.now)
      pass
    end
  end

  # Why a refused payment was refused: a full race that is still open says so, otherwise
  # registration is closed. Shared by the card and mock payment endpoints.
  def pay_refusal
    race.open_for_registration? && race.full? ? :race_full : :registration_closed
  end

  def to_h
    {
      edit_team: allowed?(:edit_team),
      add_racers: allowed?(:edit_people) && allowed?(:edit_team),
      edit_racers: allowed?(:edit_people),
      set_captain: allowed?(:edit_team),
      edit_questions: allowed?(:edit_team) && race.jsonform.present?,
      pay: allowed?(:pay),
      delete_team: allowed?(:delete_team)
    }
  end

  private

  attr_reader :user, :race, :team

  def without_pass?(action)
    raise ArgumentError, "unknown registration action: #{action.inspect}" unless ACTIONS.include?(action)

    send(:"#{action}?")
  end

  # A pass is needed only when the race is full or registration has closed, and works only from
  # registration_open to final_edits_close (both inclusive). For a team it must be unfinalized and
  # hold a live reservation, or have none while the user has an available pass. A pass opens only
  # its holder's own teams: anyone else viewing the team (staff aside) gets nothing through it.
  def pass_opens?
    return false unless user && pass_window? && (race.full? || race.registration_over?)
    return available_pass? if team.nil?
    return false if team.finalized || team.user_id != user.id

    team_reservation.present? || available_pass?
  end

  def pass_window?
    now = Time.zone.now
    race.registration_open <= now && now <= race.final_edits_close
  end

  def available_pass?
    return @available_pass if defined?(@available_pass)

    @available_pass = SuperBonusPass.available.exists?(user_id: user.id, race_id: race.id)
  end

  def team_reservation
    return @team_reservation if defined?(@team_reservation)

    @team_reservation = team.new_record? ? nil : SuperBonusPass.live.find_by(team_id: team.id)
  end

  # A racer may start a team while places remain; staff any time.
  def create_team? = staff? || race.accepting_racers?

  # A full race is still editable, so only the dates matter.
  def edit_team? = staff? || race.open_for_registration?

  # Open, or the final-edits window (the same rule as PersonValidator), for everyone.
  def edit_people? = race.open_for_registration? || race.in_final_edits_window?

  # Payment finishes registration, so a full race is closed to racers even for a team that already paid a fee.
  def pay? = staff? || race.accepting_racers?

  def delete_team? = staff? || race.open_for_registration?
end
