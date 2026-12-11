# frozen_string_literal: true

# One row per pass a staff member granted a user for a race. It lets the holder register one team fully
# even when the race is full or registration has closed (until final_edits_close).
#
# available -> reserved (held for one team) -> used (consumed at finalize) or back to available; or revoked.
class SuperBonusPass < ApplicationRecord
  belongs_to :user
  belongs_to :race
  belongs_to :granted_by, class_name: "User", optional: true
  belongs_to :revoked_by, class_name: "User", optional: true
  belongs_to :team, optional: true

  NOTE_MAX_LENGTH = 500
  validates :note, length: { maximum: NOTE_MAX_LENGTH }

  scope :live, -> { where(used_at: nil, revoked_at: nil) }
  scope :available, -> { live.where(team_id: nil) }
  scope :reserved, -> { live.where.not(team_id: nil) }
  scope :used, -> { where.not(used_at: nil) }

  def self.available_count(user:, race:)
    available.where(user_id: user.id, race_id: race.id).count
  end

  def state
    if revoked_at then "revoked"
    elsif used_at then "used"
    elsif team_id then "reserved"
    else "available"
    end
  end

  # Returns :ok, :already_final (used or revoked) or :pass_in_use_by_paid_team (the reserved team has
  # paid, so revoking would leave it stuck).
  def revoke!(by:)
    # Locks only this pass row, never the race: finalize takes the race lock first and then pass rows.
    with_lock do
      next :already_final if used_at || revoked_at
      next :pass_in_use_by_paid_team if team&.completed_requirements&.exists?

      update!(revoked_at: Time.zone.now, revoked_by: by)
      :ok
    end
  end
end
