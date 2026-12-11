# frozen_string_literal: true

# The one place that answers "may this user do X on this race right now?" for registration.
# It answers only the time and capacity question; ownership checks stay in the Ability.
# Admins and operators ("staff") keep today's reach: any time, except people edits, which
# PersonValidator closes after final_edits_close for everyone.
class RegistrationAccess
  ACTIONS = %i[create_team edit_team edit_people pay delete_team].freeze

  def initialize(user:, race:, team: nil)
    @user = user
    @race = race
    @team = team
  end

  def allowed?(action)
    raise ArgumentError, "unknown registration action: #{action.inspect}" unless ACTIONS.include?(action)

    send(:"#{action}?")
  end

  def staff? = user.present? && user.is_any_of?(:admin, :operator)

  # Whether an action is allowed only because of a Super Bonus Pass (added in a later PR).
  def via_pass?(_action) = false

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
