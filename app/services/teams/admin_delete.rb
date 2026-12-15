# frozen_string_literal: true

# Permanently deletes an admin's selection of teams in one race, all or nothing. The caller authorizes
# :force_destroy on Team first (admins only). A team still holding money (Teams::UnrefundedPayments: paid,
# or a refund queued) is refused, and so is a team whose payment history changed since the admin reviewed
# it. Every refusal names the team and says what to do next.
#
# Deleting a team takes all of its payment rows (history included, and their refund batch items), its
# sent-email rows, racers and buddy picks; a Super Bonus Pass reserved for it is released by Team's own
# destroy hooks. Nothing here calls Team#finalize/unfinalize or enqueues a job: the auditors only run on
# instances that subscribe to them, and these do not. A payment still in flight at Stripe when the lock is
# taken is an accepted gap, as for revoking a pass. A lock conflict with another request (Postgres aborts one
# side of a deadlock, e.g. a racer saving buddy picks that name a team being deleted) rolls everything back
# and is refused as try_again. The log line keeps every deleted payment's charge, amount and refund ids and
# each team's Classy id, since the rows themselves are gone.
module Teams
  class AdminDelete
    Result = Data.define(:ok, :code, :message, :errors, :blocked_teams, :deleted)

    LIMIT = 50
    CONFIRMATION_ECHO_LIMIT = 60

    # Raised inside the transaction when a team's payment rows changed after the locked check, so the
    # whole batch rolls back.
    class Changed < StandardError; end

    # `reviewed` is { "<team_id>" => payment row count the admin saw } (all_completed_requirements.size).
    def self.call(user:, race:, team_ids:, reviewed:, confirmation:)
      ids = normalize_ids(team_ids)
      return failure(:bad_request, t(:bad_request)) if ids.nil?

      counts = normalize_reviewed(reviewed)
      return failure(:bad_request, t(:bad_reviewed)) if counts.nil?
      return failure(:bad_request, t(:bad_confirmation)) unless confirmation.is_a?(String)

      return failure(:empty_selection, t(:empty_selection)) if ids.empty?
      return failure(:batch_too_large, t(:batch_too_large, count: ids.size, limit: LIMIT)) if ids.size > LIMIT

      unknown = unknown_lines(race, ids, race.teams.where(id: ids).pluck(:id))
      return failure(:unknown_teams, unknown) if unknown.any?

      expected = confirmation_phrase(ids.size)
      unless normalize_confirmation(confirmation) == expected
        typed = confirmation.squish.truncate(CONFIRMATION_ECHO_LIMIT)
        return failure(:confirmation_mismatch, t(:confirmation_mismatch, expected: expected, typed: typed))
      end

      delete_teams(user, race, ids, counts)
    end

    # What the admin types to confirm; case and spacing are ignored.
    def self.confirmation_phrase(count) = count == 1 ? "DELETE 1 TEAM" : "DELETE #{count} TEAMS"

    # Every status, so a payment whose refund is running (which the Paid filter leaves out) is listed too.
    def self.payments_path(race, team_id) = "/staff/payments?race_id=#{race.id}&team_id=#{team_id}&status=all"

    # The payment and review checks run only under the row locks, so a payment or refund that lands
    # between the admin's click and the delete is seen. A payment commits under an advisory lock, not
    # the team row, so one can still land after the check: destroy_team then finds more rows than were
    # counted and the whole batch rolls back.
    def self.delete_teams(user, race, ids, counts)
      audit = []
      result = Team.transaction do
        teams = Team.where(id: ids, race_id: race.id).order(:id).lock.to_a
        refusal = locked_refusal(race, ids, teams, counts)
        next refusal if refusal

        teams.each { |team| audit << destroy_team(team, counts.fetch(team.id, 0)) }
        refuse_late_payments(teams, counts)
        success(teams)
      end
      log(user, race, audit) if result.ok
      result
    rescue Changed => e
      failure(:selection_changed, [e.message])
    rescue ActiveRecord::Deadlocked, ActiveRecord::LockWaitTimeout
      failure(:try_again, t(:try_again))
    end
    private_class_method :delete_teams

    def self.locked_refusal(race, ids, teams, counts)
      unknown = unknown_lines(race, ids, teams.map(&:id))
      return failure(:unknown_teams, unknown) if unknown.any?

      blocked = Teams::UnrefundedPayments.for(ids)
      if blocked.any?
        lines = teams.flat_map { |team| Array(blocked[team.id]).map { |payment| payment_line(race, team, payment) } }
        paths = teams.select { |team| blocked.key?(team.id) }
                     .map { |team| { id: team.id, payments_path: payments_path(race, team.id) } }
        return failure(:teams_have_unrefunded_payments, lines, blocked_teams: paths)
      end

      current = CompletedRequirement.where(team_id: ids).group(:team_id).count
      changed = teams.filter_map do |team|
        was = counts.fetch(team.id, 0)
        now = current.fetch(team.id, 0)
        next if was == now

        changed_line(team, was, now)
      end
      failure(:selection_changed, changed) if changed.any?
    end
    private_class_method :locked_refusal

    def self.changed_line(team, was, now)
      t(:selection_changed, team: label(team), reviewed: t(:payments, count: was), current: now)
    end
    private_class_method :changed_line

    # Payment rows first so their refund batch items go with them (dependent: :destroy); destroy! then
    # takes the racers and buddy picks and releases a reserved pass. `expected` is the row count checked
    # under the lock; any other number means a payment landed since, so nothing may be deleted. Returns
    # what the log line keeps about the team.
    def self.destroy_team(team, expected)
      payments = team.all_completed_requirements.destroy_all
      raise Changed, changed_line(team, expected, payments.size) if payments.size != expected

      SentEmail.where(team_id: team.id).delete_all
      team.destroy!
      audit_entry(team, payments)
    end
    private_class_method :destroy_team

    # A payment that lands for a team after its rows were destroyed (completed_requirements has no foreign
    # key to teams, so nothing else stops it) would be left without its team. Checked last, inside the
    # transaction, so the whole batch rolls back. This narrows the window to the commit itself.
    def self.refuse_late_payments(teams, counts)
      late = CompletedRequirement.where(team_id: teams.map(&:id)).group(:team_id).count
      team = teams.find { |candidate| late.key?(candidate.id) }
      return unless team

      expected = counts.fetch(team.id, 0)
      raise Changed, changed_line(team, expected, expected + late[team.id])
    end
    private_class_method :refuse_late_payments

    def self.payment_line(race, team, payment)
      args = { team: label(team, numbered: true), amount: dollars(Teams::UnrefundedPayments.amount_cents(payment)), fee: payment.requirement.name }
      return t(:refunding_payment, **args) if payment.payment_status == "refunding"

      t(:unrefunded_payment, **args, date: paid_on(race, payment.created_at))
    end
    private_class_method :payment_line

    # "Dec 8" this year (in the race's zone), "Dec 8, 2025" any other year.
    def self.paid_on(race, time)
      paid = race.local(time)
      paid.strftime(paid.year == race.local(Time.current).year ? "%b %-d" : "%b %-d, %Y")
    end
    private_class_method :paid_on

    def self.audit_entry(team, payments)
      { id: team.id, name: team.name, classy_id: team.classy_id, payments: payments.map { |row| audit_payment(row) } }
    end
    private_class_method :audit_entry

    # The column, else the charge id a pre-migration dyno left only in the metadata.
    def self.audit_payment(payment)
      metadata = payment.metadata.is_a?(Hash) ? payment.metadata : {}
      { id: payment.id, requirement_id: payment.requirement_id,
        charge_id: payment.charge_id.presence || metadata["charge_id"],
        amount_cents: Teams::UnrefundedPayments.amount_cents(payment), refunded_at: payment.refunded_at&.utc&.iso8601,
        stripe_refund_id: payment.stripe_refund_id, reopened_at: payment.reopened_at&.utc&.iso8601 }
    end
    private_class_method :audit_payment

    def self.label(team, numbered: false)
      if numbered && team.assigned_team_number
        t(:team_numbered, id: team.id, name: team.name, number: team.assigned_team_number)
      else
        t(:team, id: team.id, name: team.name)
      end
    end
    private_class_method :label

    def self.dollars(cents)
      precision = (cents % 100).zero? ? 0 : 2
      ActiveSupport::NumberHelper.number_to_currency(cents / 100.0, precision: precision)
    end
    private_class_method :dollars

    def self.unknown_lines(race, ids, found_ids)
      (ids - found_ids).map { |id| t(:unknown_team, id: id, race: race.name) }
    end
    private_class_method :unknown_lines

    # Whole ids from Integers or digit Strings (JSON params), with no duplicates; nil for anything else.
    def self.normalize_ids(team_ids)
      return nil unless team_ids.is_a?(Array)

      ids = team_ids.map { |id| whole(id) }
      ids.any?(&:nil?) || ids.uniq.size != ids.size ? nil : ids
    end
    private_class_method :normalize_ids

    # { team_id => count }, or nil when `reviewed` is not an object of whole ids to whole counts.
    def self.normalize_reviewed(reviewed)
      reviewed = reviewed.to_unsafe_h if reviewed.respond_to?(:to_unsafe_h)
      return nil unless reviewed.is_a?(Hash)

      pairs = reviewed.map { |id, count| [whole(id), whole(count)] }
      pairs.flatten.any?(&:nil?) ? nil : pairs.to_h
    end
    private_class_method :normalize_reviewed

    def self.whole(value)
      return value if value.is_a?(Integer)

      Integer(value, 10, exception: false) if value.is_a?(String) || value.is_a?(Symbol)
    end
    private_class_method :whole

    def self.normalize_confirmation(text) = text.to_s.squish.upcase
    private_class_method :normalize_confirmation

    # One line per deleted team, its payments as JSON, so Stripe charges and Classy teams can be matched later.
    def self.log(user, race, audit)
      audit.each do |team|
        Rails.logger.info("admin_delete_teams user=#{user.id} race=#{race.id} team=#{team[:id]} " \
                          "name=#{team[:name].to_s.squish.inspect} classy_id=#{team[:classy_id].inspect} " \
                          "payments=#{team[:payments].to_json}")
      end
    end
    private_class_method :log

    def self.t(key, **) = I18n.t("admin_delete_teams.#{key}", **)
    private_class_method :t

    def self.success(teams)
      deleted = teams.map { |team| { id: team.id, name: team.name } }
      Result.new(ok: true, code: nil, message: nil, errors: {}, blocked_teams: [], deleted: deleted)
    end
    private_class_method :success

    # `lines` is one message or one per team; a list is also returned in errors["team_ids"].
    def self.failure(code, lines, blocked_teams: [])
      errors = lines.is_a?(Array) ? { "team_ids" => lines } : {}
      message = Array(lines).join(" ")
      Result.new(ok: false, code: code, message: message, errors: errors, blocked_teams: blocked_teams, deleted: [])
    end
    private_class_method :failure
  end
end
