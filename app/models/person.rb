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
class Person < ApplicationRecord
  before_validation :downcase_email, :normalize_instagram, :normalize_tiktok

  validates :first_name, :last_name, :email, :phone, presence: true
  validates :email, format: { :with => /\A([^@\s]+)@((?:[-a-z0-9]+\.)+[a-z]{2,})\z/i }
  validate :email_must_be_lowercase
  # Once per team. Only checked when the email is new or changed, so older teams that
  # already share an address stay editable. Case-insensitive so a legacy mixed-case
  # row still collides with its lowercase twin.
  validates :email, uniqueness: { scope: :team_id, case_sensitive: false, message: :taken_on_team },
                    if: -> { new_record? || will_save_change_to_email? }
  # Instagram allows letters, numbers, periods and underscores, but no period
  # at either end and never two in a row.
  validates :instagram, allow_nil: true, format: {
    with: /\A@(?!\.)(?!.*\.\.)[a-z0-9._]{1,30}(?<!\.)\z/, message: :invalid_handle
  }
  # TikTok allows letters, numbers, periods and underscores (2-24 characters),
  # but the handle cannot end with a period.
  validates :tiktok, allow_nil: true, format: {
    with: /\A@[a-z0-9._]{2,24}(?<!\.)\z/, message: :invalid_handle
  }
  validates :phone, format: { :with => /\A\d{3}-\d{3}-\d{4}\z/, :message => "should be in the form 555-867-5309" }
  validates :experience, :numericality => { :only_integer => true, :greater_than_or_equal_to => 0, :less_than_or_equal_to => 99 }
  validates_with PersonValidator

  include Wisper.model

  belongs_to :team

  after_create :become_captain_if_account_holder
  after_save :refresh_team_new_flag, if: -> { saved_change_to_experience? || saved_change_to_team_id? }
  # Not while the team itself is being deleted: the flag is moot, and rewriting the team row once per racer
  # in one transaction makes Postgres re-check teams.user_id, which fails for a team whose account is gone.
  after_destroy :refresh_team_new_flag, unless: :destroyed_by_association

  def phone=(val)
    super(PhoneNumber.normalize(val))
  end

  def self.registered_for_race(race_id)
    race = Race.find race_id
    race.finalized_teams.inject([]) do |total, reg|
      total.concat(reg.people.reject{ |person| person.email.downcase =~ /unknown/})
    end
  end

  private

  # The only racer chosen automatically: the account holder who created the team, when the team
  # has no captain yet. Conditional in SQL so a captain chosen in the meantime is never replaced.
  # Runs in after_create, so PersonAuditor (after commit) already sees the captain.
  def become_captain_if_account_holder
    return unless team&.user && email == team.user.email.to_s.downcase

    # Mirror the row only when it changed, so the in-memory team never holds a captain the database lacks.
    team.captain_id = id if Team.where(id: team_id, captain_id: nil).update_all(captain_id: id) == 1
  end

  def refresh_team_new_flag
    Team.find_by(id: team_id_before_last_save)&.refresh_new_team if saved_change_to_team_id? && team_id_before_last_save
    team&.refresh_new_team
  end

  def downcase_email
    self.email = email.downcase if email.present?
  end

  def normalize_instagram
    # [[:space:]] also strips a non-breaking space pasted from a profile page.
    handle = instagram.to_s.gsub(/\A[[:space:]]+|[[:space:]]+\z/, "").downcase.delete_prefix("@")
    self.instagram = handle.empty? ? nil : "@#{handle}"
  end

  def normalize_tiktok
    handle = tiktok.to_s.gsub(/\A[[:space:]]+|[[:space:]]+\z/, "").downcase.delete_prefix("@")
    self.tiktok = handle.empty? ? nil : "@#{handle}"
  end

  def email_must_be_lowercase
    return if email.blank?
    if email != email.downcase
      errors.add(:email, 'must be lowercase')
    end
  end
end
