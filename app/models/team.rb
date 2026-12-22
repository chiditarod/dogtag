# Copyright (C) 2013 Devin Breen
# This file is part of dogtag <https://github.com/chiditarod/dogtag>.
#
# dogtag is free software: you can redistribute it and/or modify
# it under the terms of the GNU General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# dogtag is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with dogtag.  If not, see <http://www.gnu.org/licenses/>.
class Team < ApplicationRecord
  OTHER_BUDDIES_MAX_LENGTH = 1000
  CAPTAIN_KEYS = %w(first_name last_name email phone).freeze

  validates :name, :description, presence: true
  validates :name, length: { :maximum => 1000, :message => "of your team is a bit long, eh? Keep it to 1000 characters or less." }
  validates :name, uniqueness: { :scope => [:race], :message => 'should be unique per race' }
  validates :experience, presence: true
  validates :experience, :numericality => { :only_integer => true, :greater_than_or_equal_to => 0 }
  validates :other_buddies, length: { maximum: OTHER_BUDDIES_MAX_LENGTH }
  validates :bib_number, numericality: { only_integer: true, greater_than: 0 }, allow_nil: true
  validates_with TeamValidator

  include Wisper.model

  belongs_to :user
  belongs_to :race
  validates :user, :race, presence: true

  # The racer organizers contact directly. Not the same as `user`, the account that created the team.
  belongs_to :captain, class_name: "Person", optional: true
  validate :captain_must_be_on_team, if: :will_save_change_to_captain_id?
  validate :new_team_setting_must_be_known

  # A team has a certain number of people, per the settings for the race.
  has_many :people, dependent: :destroy

  # A team must track which race requirements have been fulfilled.
  # Only payments that still count; a reopened payment stays in all_completed_requirements as history.
  has_many :completed_requirements, -> { active }
  has_many :all_completed_requirements, class_name: "CompletedRequirement", dependent: nil
  has_many :requirements, :through => :completed_requirements

  # Teams this team asked to start near, and the picks other teams made of this one.
  has_many :team_buddies, dependent: :destroy
  has_many :buddy_teams, through: :team_buddies
  has_many :named_by_buddies, class_name: "TeamBuddy", foreign_key: :buddy_team_id, dependent: :destroy

  # The Super Bonus Pass held for this team, if any. The foreign key nulls team_id when the team is
  # deleted; the hooks below also clear reserved_at on exactly the passes that were reserved for it.
  has_one :reserved_bonus_pass, -> { live }, class_name: "SuperBonusPass", dependent: nil
  has_many :cartographer_team_assignments, class_name: "Cartographer::TeamAssignment", dependent: :delete_all

  before_validation :normalize_other_buddies
  before_destroy :remember_reserved_bonus_pass_ids, prepend: true
  after_destroy :release_reserved_bonus_passes

  scope :all_finalized,   -> { where('teams.finalized = ?', true) }
  scope :all_unfinalized, -> { where('teams.finalized IS NULL') }
  scope :belonging_to, ->(user_id) { where("user_id = ?", user_id) }

  # Library filing order, so "The Secret Gentlemen" sorts under S: "Secret Gentlemen, The".
  def library_name
    name.to_s.sub(/\A[[:space:]]*(?<the>the)[[:space:]]+(?<rest>[^[:space:]].*?)[[:space:]]*\z/i) { "#{$~[:rest]}, #{$~[:the]}" }
  end

  # Preferred display number for race-day boards and cards: explicit bib override, else assigned team number.
  def display_number
    bib_number || assigned_team_number
  end

  # A team that never finished registering: nothing paid (not even a refunded or reopened payment, which
  # stays as history) and not finalized. Only these can be deleted by their captain or by operators.
  def deletable?
    !finalized && all_completed_requirements.none?
  end

  # Payments still holding money (paid or refunding), each with its payment_status and requirement loaded.
  def unrefunded_payments
    Teams::UnrefundedPayments.for([id]).fetch(id, [])
  end

  def unfinalized
    ! finalized
  end

  # Sets the finalization bits and triggers follow-up actions. Auditors call this after every team,
  # racer and answer write, so a team that is not a candidate returns before taking any lock. A
  # candidate locks the race row first, so two teams finalizing at once cannot read the same free
  # team number, and is re-checked under the lock so a concurrent finalize is noticed. The lock is
  # FOR NO KEY UPDATE so it does not block the key-share lock that inserting a team takes on the
  # race. Returns true when it finalized, nil if the team is not a candidate; raises if the save
  # fails.
  def finalize
    reload
    return nil if finalized || !ready_to_finalize?

    finalized_now = false

    Team.transaction do
      race.lock!("FOR NO KEY UPDATE")
      reload
      next if finalized || !ready_to_finalize?

      self.notified_at = Time.zone.now
      # has_attribute?: a dyno booted before the migration lacks the column.
      self.finalized_at = notified_at if has_attribute?(:finalized_at)
      self.assigned_team_number ||= next_available_team_num
      self.finalized = true
      finalize_hooks_under_lock

      unless save
        msg = "Failed to finalize team: #{name}"
        Rails.logger.error(msg)
        raise StandardError, msg
      end
      finalized_now = true
    end

    after_finalize_commit if finalized_now
    finalized_now || nil
  end

  # this removes the finalization bits from the team
  # return nil if the team is not a candidate for unfinalization
  def unfinalize(force=false)
    if ! force
      return nil unless finalized
      return nil if meets_finalization_requirements?
    end

    self.notified_at = nil
    # has_attribute?: a dyno booted before the migration lacks the column.
    self.finalized_at = nil if has_attribute?(:finalized_at)
    self.finalized = nil
    self.save
  end

  # Total years racing across the roster. A blank experience counts as 0.
  def person_experience
    people.sum { |person| person.experience.to_i }
  end

  # A team is new when its racers' years racing add up to 0 (a blank counts as 0).
  # nil until the team has racers. An admin override is left alone; it is checked in
  # SQL so a stale copy of the team cannot overwrite it. The row is written only when the
  # flag changes: a second write to an orphaned team's row in one transaction re-checks
  # the NOT VALID teams.user_id key and fails (Known Quirks 13).
  def refresh_new_team
    value = computed_new_team
    Team.where(id: id, new_team_overridden: [nil, false])
        .where("new_team IS DISTINCT FROM ?", value)
        .update_all(new_team: value)
  end

  # The flag the roster gives, ignoring any override.
  def computed_new_team
    return nil unless persisted? && people.exists?
    people.sum("COALESCE(experience, 0)").zero?
  end

  def new_team_setting
    return "auto" unless new_team_overridden
    new_team ? "yes" : "no"
  end

  # Anything but auto, yes or no leaves the flag alone and fails validation, so a bad value is reported, not dropped.
  def new_team_setting=(value)
    @unknown_new_team_setting = false
    case value.to_s
    when "yes", "no"
      self.new_team_overridden = true
      self.new_team = value.to_s == "yes"
    when "auto"
      self.new_team_overridden = nil
      self.new_team = computed_new_team
    else
      @unknown_new_team_setting = true
    end
  end

  # A rejected new_team_setting belongs to the unsaved change that a reload discards.
  def reload(*)
    @unknown_new_team_setting = false
    super
  end

  def percent_complete
    total = race.requirements.select(&:enabled?).size + race.people_per_team
    total += 1 if race.jsonform.present?

    var = people.size + requirements.size
    var += 1 if jsonform.present?
    (var * 100) / total
  end

  def needs_people?
    (race.people_per_team - people.count) > 0
  end

  def is_full?
    ! needs_people?
  end

  # Net of refunds: a refunded payment counts as 0 (CompletedRequirement#net_paid_cents).
  def money_paid_in_cents
    completed_requirements.sum(&:net_paid_cents)
  end

  def completed_questions?
    jsonform.present? || race.jsonform.blank?
  end

  def jsonform_value(key)
    return nil if jsonform.nil?
    @jsonform_hash ||= JSON.parse(jsonform)
    @jsonform_hash[key]
  end

  def completed_all_requirements?
    return true if race.requirements.blank?
    race.requirements.select(&:enabled?).map(&:id).sort == requirements.map(&:id).sort
  end

  def meets_finalization_requirements?
    completed_questions? && is_full? && completed_all_requirements?
  end

  # Finalization also needs a captain. It is kept out of meets_finalization_requirements? on
  # purpose: unfinalize checks that, so adding it would un-finalize every finalized team that
  # has no captain on its next edit.
  def ready_to_finalize?
    meets_finalization_requirements? && captain_id.present?
  end

  # todo spec
  def has_saved_answers?
    jsonform.present?
  end

  def classy_fundraising_url
    return if classy_id.blank?

    "https://www.classy.org/team/#{classy_id}?campaignId=#{race.classy_campaign_id}"
  end

  # Names of the teams this team picked (as stored, alphabetical like the picker),
  # then the free-text other_buddies when present.
  def racing_with_names
    picked = buddy_teams.sort_by { |t| [t.name.to_s.downcase, t.id] }.map(&:name)
    picked << other_buddies if other_buddies.present?
    picked
  end

  # True when an admin or operator took a payment for this team (two queries).
  def let_in_by_staff?
    completed_requirements.includes(:user).any? { |cr| cr.user && Payments::ChargeTeam.staff_payer?(cr.user) }
  end

  # True when a Super Bonus Pass was used up to let this team in.
  def let_in_by_pass? = SuperBonusPass.used.exists?(team_id: id)

  private

  def captain_must_be_on_team
    errors.add(:captain, :not_on_team) if captain_id.present? && captain&.team_id != id
  end

  def new_team_setting_must_be_known
    errors.add(:new_team_setting, :inclusion) if @unknown_new_team_setting
  end

  def normalize_other_buddies
    self.other_buddies = other_buddies.to_s.strip.presence
  end

  # Runs inside the race lock, before the save (lock order: race row, then pass row). A reserved
  # pass is used only if it is still needed now: the race is full without this team, or
  # registration has closed. Otherwise (say staff raised max_teams, or staff paid for the team) it
  # goes back to the holder.
  def finalize_hooks_under_lock
    pass = SuperBonusPass.live.where(team_id: id).lock.first
    return unless pass

    if pass_needed_to_finalize?
      pass.update!(used_at: Time.zone.now)
    else
      pass.update!(team_id: nil, reserved_at: nil)
    end
  end

  # Staff payment lets a team in on its own, so a team any staff member paid for never uses a pass,
  # even if the holder paid another fee through it.
  def pass_needed_to_finalize?
    return false if let_in_by_staff?

    race.registration_over? || race.finalized_teams.where.not(id: id).count >= race.max_teams
  end

  def after_finalize_commit
    Workers::TeamFinalizer.perform_async({ "team_id" => id })
    Rails.logger.info "Finalized Team: #{name} (id: #{id})"
    warn_if_over_limit
  end

  # Runs after the commit, so a failure here must not turn the caller's saved write into an error.
  def warn_if_over_limit
    over = Race.find(race_id).over_limit_by
    return unless over.positive? && !let_in_by_staff? && !let_in_by_pass?

    Rollbar.warning("Race #{race_id} is over its team limit by #{over} after team #{id} finalized")
  rescue StandardError => e
    Rails.logger.error("Over-limit check failed for team #{id}: #{e.class}: #{e.message}")
  end

  def next_available_team_num
    columns = has_attribute?(:bib_number) ? %i[assigned_team_number bib_number] : %i[assigned_team_number]
    used_numbers = Team.where(race_id: race.id)
                       .pluck(*columns)
                       .flatten.compact.to_set

    (1..Race::MAX_TEAMS_PER_RACE).detect do |n|
      !used_numbers.include?(n)
    end
  end


  class << self
    def export(race_id, options = {})
      race = Race.find(race_id)
      person_keys = %w(first_name last_name email phone instagram experience tiktok)
      user_keys = %w(first_name last_name email phone stripe_customer_id)

      table = []
      table << make_header(race, person_keys, user_keys)
      table.concat(make_body(race, options, person_keys, user_keys))
    end

    # Spreadsheet apps evaluate cells that start with formula characters as formulas.
    def spreadsheet_safe(value)
      SpreadsheetSafe.call(value)
    end

    private

    def racing_with_cell(team)
      team.racing_with_names.map { |name| spreadsheet_safe(name) }.join("; ")
    end

    def make_body(race, options, person_keys, user_keys)
      teams = options[:finalized] ? race.finalized_teams : race.teams
      teams = teams.preload(:buddy_teams, :captain)
      route_names_by_team_id = active_route_names_by_team_id(race)
      teams.inject([]) do |memo, team|
        row = []
        row << team.finalized.to_s
        row << team.assigned_team_number.to_s

        cols = [].concat(Team.attribute_names.select do |n|
          %w(name experience description).include?(n)
        end)

        # team basics (the name uses library rules so "The" teams don't all file under T)
        row.concat(cols.map { |n|
          case n
          when "experience" then race.experience_label(team[n])
          when "name" then spreadsheet_safe(team.library_name)
          else team[n]
          end
        })

        # race-specific details
        row.concat race.question_fields.map{ |n| team.jsonform_value(n) }

        # user info
        row.concat user_keys.map{ |k| team.user[k] }

        # captain (the racer organizers contact); inferred means we guessed during the backfill
        row.concat CAPTAIN_KEYS.map { |k| team.captain ? spreadsheet_safe(team.captain[k].to_s) : "" }
        row << (team.captain_inferred ? "yes" : "")

        # racers
        race.people_per_team.times do |i|
          person = team.people[i]
          row.concat person_keys.map { |k|
            person.blank? ? "" : person[k]
          }
        end

        # Newer columns go after the racers so the older columns keep their
        # positions. `collaborating` sits just before `racing_with`, which
        # moved `racing_with` one column to the right (#332).
        row << { true => "yes", false => "no" }.fetch(team.new_team, "")

        row << { true => "Yes", false => "No" }.fetch(team.collaborating, "")
        row << racing_with_cell(team)
        row << team.bib_number.to_s
        row << spreadsheet_safe(route_names_by_team_id[team.id])

        memo << row
      end
    end

    def active_route_names_by_team_id(race)
      active_plan = race.cartographer_route_plans.active.first
      return {} unless active_plan

      Cartographer::TeamAssignment
        .where(route_plan_id: active_plan.id)
        .joins(:route)
        .pluck(:team_id, "cartographer_routes.name")
        .to_h
    end

    def make_header(race, person_keys, user_keys)
      header = []
      header << 'finalized'
      header << 'number'

      # team basics
      header.concat(Team.attribute_names.select do |n|
        %w(name experience description).include?(n)
      end)

      # race-specific details
      header.concat race.question_fields.map{ |n| n.humanize }

      # user info
      header.concat user_keys.map{ |k| "user_#{k}" }

      # captain
      header.concat CAPTAIN_KEYS.map { |k| "captain_#{k}" }
      header << 'captain_inferred'

      # racers
      race.people_per_team.times do |i|
        header.concat person_keys.map{ |k| "dawg_#{i}_#{k}" }
      end

      header << 'new_team'
      header << 'collaborating'
      header << 'racing_with'
      header << 'bib_number'
      header << 'route_name'
    end
  end

  def remember_reserved_bonus_pass_ids
    @released_bonus_pass_ids = SuperBonusPass.live.where(team_id: id).pluck(:id)
  end

  def release_reserved_bonus_passes
    SuperBonusPass.where(id: @released_bonus_pass_ids).update_all(reserved_at: nil) if @released_bonus_pass_ids.present?
  end
end
