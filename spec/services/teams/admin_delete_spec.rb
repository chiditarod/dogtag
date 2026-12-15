# frozen_string_literal: true

require "spec_helper"

describe Teams::AdminDelete do
  let(:admin) { FactoryBot.create(:admin_user) }
  let(:race) { FactoryBot.create(:race, name: "Race Cleanup", time_zone: "America/Chicago") }
  let(:chicago) { ActiveSupport::TimeZone["America/Chicago"] }

  after { Timecop.return }

  def team(**attrs) = FactoryBot.create(:team, race: race, **attrs)

  # A team completes each requirement once, so every payment gets its own fee.
  def payment(for_team, fee: "Race Registration", **attrs)
    requirement = FactoryBot.create(:payment_requirement_with_tier, race: race, name: fee)
    attrs = { charge_id: "ch_#{SecureRandom.hex(6)}", amount_cents: 7500 }.merge(attrs)
    FactoryBot.create(:completed_requirement, requirement: requirement, team: for_team, **attrs)
  end

  def reviewed_for(*teams) = teams.to_h { |t| [t.id.to_s, t.all_completed_requirements.count] }

  def call(teams: [], team_ids: teams.map(&:id), reviewed: reviewed_for(*teams),
           confirmation: described_class.confirmation_phrase(Array(team_ids).size))
    described_class.call(user: admin, race: race, team_ids: team_ids, reviewed: reviewed, confirmation: confirmation)
  end

  def expect_refusal(code, message, &)
    result = nil
    expect { result = yield }.not_to change(Team, :count)
    expect(result.ok).to be(false)
    expect(result.code).to eq(code)
    expect(result.message).to eq(message)
    expect(result.deleted).to eq([])
    result
  end

  describe "refusals, in the order they are checked" do
    it "refuses team_ids that are not a list of whole ids" do
      a = team
      msg = "team_ids must be a list of team ids."

      expect_refusal(:bad_request, msg) { call(team_ids: a.id.to_s) }
      expect_refusal(:bad_request, msg) { call(team_ids: nil) }
      expect_refusal(:bad_request, msg) { call(team_ids: [a.id, a.id]) }
      expect_refusal(:bad_request, msg) { call(team_ids: [a.id, "abc"]) }
      expect_refusal(:bad_request, msg) { call(team_ids: [1.5]) }
      expect_refusal(:bad_request, msg) { call(team_ids: [1.5], reviewed: "1", confirmation: nil) }
    end

    it "refuses reviewed that is not a map of team ids to payment counts" do
      a = team
      msg = "reviewed must map each team id to its payment count."

      expect_refusal(:bad_request, msg) { call(team_ids: [a.id], reviewed: "1") }
      expect_refusal(:bad_request, msg) { call(team_ids: [a.id], reviewed: { a.id.to_s => "many" }) }
      expect_refusal(:bad_request, msg) { call(team_ids: [a.id], reviewed: { "x" => 0 }) }
    end

    it "refuses a confirmation that is not text" do
      a = team
      msg = "confirmation must be text."

      [nil, 1, ["DELETE 1 TEAM"], { "text" => "DELETE 1 TEAM" }].each do |confirmation|
        expect_refusal(:bad_request, msg) { call(teams: [a], confirmation: confirmation) }
      end
    end

    it "checks bad_request before an empty selection" do
      expect_refusal(:bad_request, "reviewed must map each team id to its payment count.") do
        call(team_ids: [], reviewed: nil)
      end
    end

    it "refuses an empty selection" do
      expect_refusal(:empty_selection, "Pick at least one team.") { call(team_ids: []) }
    end

    it "refuses more than 50 teams" do
      ids = (1..51).to_a
      expect_refusal(:batch_too_large, "You picked 51 teams; at most 50 can be deleted at once.") do
        call(team_ids: ids, reviewed: {})
      end
    end

    it "names every team that is not in the race" do
      mine = team
      elsewhere = FactoryBot.create(:team)
      missing = Team.maximum(:id) + 1000

      result = expect_refusal(
        :unknown_teams,
        "Team #{elsewhere.id} isn't in Race Cleanup; it may already have been deleted. " \
        "Team #{missing} isn't in Race Cleanup; it may already have been deleted."
      ) { call(team_ids: [mine.id, elsewhere.id, missing], reviewed: {}, confirmation: "DELETE 2 TEAMS") }

      expect(result.errors).to eq(
        "team_ids" => ["Team #{elsewhere.id} isn't in Race Cleanup; it may already have been deleted.",
                       "Team #{missing} isn't in Race Cleanup; it may already have been deleted."]
      )
    end

    it "refuses a confirmation for the wrong count, naming what was typed" do
      teams = [team, team, team]
      expect_refusal(:confirmation_mismatch, "Type DELETE 3 TEAMS to confirm. You typed 'DELETE 2 TEAMS'.") do
        call(teams: teams, confirmation: "DELETE 2 TEAMS")
      end
    end

    it "echoes the typed confirmation squished and cut to 60 characters" do
      a = team
      typed = "  DELETE\n  #{"x" * 80}  "
      echo = "DELETE #{"x" * 50}..."
      expect(echo.size).to eq(60)

      expect_refusal(:confirmation_mismatch, "Type DELETE 1 TEAM to confirm. You typed '#{echo}'.") do
        call(teams: [a], confirmation: typed)
      end
    end

    it "ignores case and spacing in the confirmation" do
      a = team
      result = call(teams: [a], confirmation: "  delete   1 team ")
      expect(result.ok).to be(true)
    end

    it "asks for the singular phrase for one team" do
      a = team
      expect(described_class.confirmation_phrase(1)).to eq("DELETE 1 TEAM")
      expect(described_class.confirmation_phrase(2)).to eq("DELETE 2 TEAMS")
      expect_refusal(:confirmation_mismatch, "Type DELETE 1 TEAM to confirm. You typed 'DELETE 1 TEAMS'.") do
        call(teams: [a], confirmation: "DELETE 1 TEAMS")
      end
    end

    it "refuses the whole batch when a team holds an unrefunded payment, one line per payment" do
      Timecop.freeze(chicago.local(2026, 12, 14, 12))
      good = team
      numbered = team(name: "Cart Pushers", assigned_team_number: 12)
      payment(numbered, created_at: chicago.local(2026, 12, 8, 23, 30))
      unnumbered = team(name: "No Number")
      refunding = payment(unnumbered, fee: "Cart Deposit", amount_cents: 2050)
      FactoryBot.create(:refund_batch_item, completed_requirement: refunding)

      lines = [
        "Team #{numbered.id} \"Cart Pushers\" (#12) has an unrefunded $75 payment for Race Registration, paid Dec 8. " \
        "Refund it on the Payments page first.",
        "Team #{unnumbered.id} \"No Number\" has a $20.50 payment for Cart Deposit that is being refunded right now. " \
        "Wait for the refund to finish, then try again."
      ]
      result = expect_refusal(:teams_have_unrefunded_payments, lines.join(" ")) do
        call(teams: [good, numbered, unnumbered])
      end

      expect(result.errors).to eq("team_ids" => lines)
      expect(result.blocked_teams).to eq([
        { id: numbered.id, payments_path: "/staff/payments?race_id=#{race.id}&team_id=#{numbered.id}&status=all" },
        { id: unnumbered.id, payments_path: "/staff/payments?race_id=#{race.id}&team_id=#{unnumbered.id}&status=all" }
      ])
      expect(Team.exists?(good.id)).to be(true)
    end

    it "gives one line per unrefunded payment and one blocked entry per team" do
      Timecop.freeze(chicago.local(2026, 12, 14, 12))
      a = team(name: "Two Fees")
      payment(a, fee: "Race Registration", created_at: chicago.local(2026, 12, 8, 12))
      payment(a, fee: "Cart Deposit", amount_cents: 2000, created_at: chicago.local(2026, 12, 9, 12))

      result = call(teams: [a])

      expect(result.code).to eq(:teams_have_unrefunded_payments)
      expect(result.errors["team_ids"]).to eq([
        "Team #{a.id} \"Two Fees\" has an unrefunded $75 payment for Race Registration, paid Dec 8. " \
        "Refund it on the Payments page first.",
        "Team #{a.id} \"Two Fees\" has an unrefunded $20 payment for Cart Deposit, paid Dec 9. " \
        "Refund it on the Payments page first."
      ])
      expect(result.blocked_teams.pluck(:id)).to eq([a.id])
      expect(Team.exists?(a.id)).to be(true)
    end

    it "gives the year of a payment from another year, in the race's zone" do
      Timecop.freeze(chicago.local(2027, 1, 2, 12))
      a = team(name: "Old Fee")
      payment(a, created_at: chicago.local(2026, 12, 31, 23, 30))

      expect(call(teams: [a]).errors["team_ids"]).to eq([
        "Team #{a.id} \"Old Fee\" has an unrefunded $75 payment for Race Registration, paid Dec 31, 2026. " \
        "Refund it on the Payments page first."
      ])
    end

    it "does not block on refunded, reopened or not refundable payments" do
      a = team
      payment(a, refunded_at: Time.current)
      payment(a, refunded_at: Time.current, reopened_at: Time.current)
      payment(a, charge_id: nil)

      expect(call(teams: [a]).ok).to be(true)
    end

    it "checks the confirmation before payments, and payments before the review" do
      a = team
      payment(a)

      expect_refusal(:confirmation_mismatch, "Type DELETE 1 TEAM to confirm. You typed 'DELETE 2 TEAMS'.") do
        call(teams: [a], confirmation: "DELETE 2 TEAMS")
      end
      expect(call(teams: [a], reviewed: {}).code).to eq(:teams_have_unrefunded_payments)
    end

    it "refuses a team whose payment rows changed since review" do
      a = team(name: "Cart Pushers")
      payment(a, refunded_at: Time.current)
      reviewed = reviewed_for(a)
      payment(a, refunded_at: Time.current)

      result = expect_refusal(
        :selection_changed,
        "Team #{a.id} \"Cart Pushers\" changed since you reviewed it (it had 1 payment, now 2). " \
        "Review the selection again."
      ) { call(teams: [a], reviewed: reviewed) }
      expect(result.errors["team_ids"].size).to eq(1)
    end

    it "counts a team missing from reviewed as changed" do
      a = team(name: "Cart Pushers")
      payment(a, refunded_at: Time.current)

      expect_refusal(
        :selection_changed,
        "Team #{a.id} \"Cart Pushers\" changed since you reviewed it (it had 0 payments, now 1). " \
        "Review the selection again."
      ) { call(teams: [a], reviewed: {}) }
    end
  end

  describe "a successful delete" do
    it "removes the teams and everything that belongs to them, and nothing else" do
      a = team(name: "Alpha")
      b = team(name: "Bravo")
      kept = team(name: "Kept")
      people = FactoryBot.create_list(:person, 2, team: a)
      kept_person = FactoryBot.create(:person, team: kept)
      FactoryBot.create(:team_buddy, team: a, buddy_team: kept)
      FactoryBot.create(:team_buddy, team: kept, buddy_team: b)
      refunded = payment(a, refunded_at: Time.current)
      reopened = payment(b, refunded_at: Time.current, reopened_at: Time.current)
      item = FactoryBot.create(:refund_batch_item, completed_requirement: refunded, status: "refunded")
      kept_payment = payment(kept)
      FactoryBot.create(:sent_email, team_id: a.id)
      kept_email = FactoryBot.create(:sent_email, team_id: kept.id)

      result = call(teams: [a, b])

      expect(result.ok).to be(true)
      expect(result.code).to be_nil
      expect(result.errors).to eq({})
      expect(result.deleted).to eq([{ id: a.id, name: "Alpha" }, { id: b.id, name: "Bravo" }])
      expect(Team.where(id: [a.id, b.id])).to be_empty
      expect(Person.where(id: people.map(&:id))).to be_empty
      expect(TeamBuddy.where(team_id: [a.id, b.id]).or(TeamBuddy.where(buddy_team_id: [a.id, b.id]))).to be_empty
      expect(CompletedRequirement.where(id: [refunded.id, reopened.id])).to be_empty
      expect(RefundBatchItem.where(id: item.id)).to be_empty
      expect(SentEmail.where(team_id: [a.id, b.id])).to be_empty

      expect(kept.reload.people).to eq([kept_person])
      expect(kept_payment.reload).to be_present
      expect(kept_email.reload).to be_present
    end

    it "releases a reserved Super Bonus Pass and leaves a used one used" do
      a = team
      b = team
      reserved = FactoryBot.create(:super_bonus_pass, :reserved, race: race, user: a.user, team: a)
      used = FactoryBot.create(:super_bonus_pass, :used, race: race, user: b.user, team: b)
      used_at = used.used_at

      expect(call(teams: [a, b]).ok).to be(true)

      reserved.reload
      expect(reserved.team_id).to be_nil
      expect(reserved.reserved_at).to be_nil
      expect(reserved.state).to eq("available")
      used.reload
      expect(used.state).to eq("used")
      expect(used.used_at).to be_within(1.second).of(used_at)
      expect(used.reserved_at).to be_present
    end

    it "deletes a finalized team without enqueueing any job and lowers the finalized count" do
      a = FactoryBot.create(:team, :with_enough_people, race: race, finalized: true, assigned_team_number: 3)
      payment(a, refunded_at: Time.current)
      Sidekiq::Worker.clear_all

      expect { expect(call(teams: [a]).ok).to be(true) }
        .to change { race.teams.where(finalized: true).count }.from(1).to(0)
      expect(Sidekiq::Worker.jobs).to eq([])
    end

    it "logs each deleted team with its Classy id and every payment's charge, amount and refund" do
      a = team(name: "Alpha  Team", classy_id: 4321)
      b = team(name: "Bravo")
      refunded_at = Time.utc(2026, 12, 10, 18)
      refunded = payment(a, charge_id: "ch_alpha", refunded_at: refunded_at, stripe_refund_id: "re_alpha")
      legacy = payment(a, charge_id: nil, amount_cents: nil, metadata: { "charge_id" => "ch_legacy", "amount" => 2000 },
                          refunded_at: refunded_at)
      allow(Rails.logger).to receive(:info).and_call_original

      expect(call(teams: [a, b]).ok).to be(true)

      payments = [
        { id: refunded.id, requirement_id: refunded.requirement_id, charge_id: "ch_alpha", amount_cents: 7500,
          refunded_at: "2026-12-10T18:00:00Z", stripe_refund_id: "re_alpha", reopened_at: nil },
        { id: legacy.id, requirement_id: legacy.requirement_id, charge_id: "ch_legacy", amount_cents: 2000,
          refunded_at: "2026-12-10T18:00:00Z", stripe_refund_id: nil, reopened_at: nil }
      ]
      expect(Rails.logger).to have_received(:info).with(
        "admin_delete_teams user=#{admin.id} race=#{race.id} team=#{a.id} name=\"Alpha Team\" classy_id=4321 " \
        "payments=#{payments.to_json}"
      )
      expect(Rails.logger).to have_received(:info).with(
        "admin_delete_teams user=#{admin.id} race=#{race.id} team=#{b.id} name=\"Bravo\" classy_id=nil payments=[]"
      )
    end

    it "takes the team ids as strings, as JSON params arrive" do
      a = team
      result = call(team_ids: [a.id.to_s], reviewed: { a.id.to_s => "0" }, confirmation: "DELETE 1 TEAM")
      expect(result.ok).to be(true)
    end
  end

  describe "rolling back" do
    # Stands in for Payments::ChargeTeam committing a payment on another connection after the locked
    # count: the row is inserted right after the grouped count query, before the team's rows are destroyed.
    def insert_payment_after_locked_count(for_team, &)
      inserted = false
      callback = lambda do |*, payload|
        next if inserted || !payload[:sql].match?(/COUNT.*FROM "completed_requirements".*GROUP BY/m)

        inserted = true
        payment(for_team, refunded_at: Time.current)
      end
      ActiveSupport::Notifications.subscribed(callback, "sql.active_record", &)
    end

    it "refuses and deletes nothing when a payment lands after the locked check" do
      first = team
      late = team(name: "Late Payer")
      FactoryBot.create(:person, team: first)
      payment(first, refunded_at: Time.current)
      reviewed = reviewed_for(first, late)

      result = nil
      expect do
        result = insert_payment_after_locked_count(late) { call(teams: [first, late], reviewed: reviewed) }
      end.not_to change(Team, :count)

      expect(result.code).to eq(:selection_changed)
      expect(result.message).to eq(
        "Team #{late.id} \"Late Payer\" changed since you reviewed it (it had 0 payments, now 1). " \
        "Review the selection again."
      )
      expect(result.errors).to eq("team_ids" => [result.message])
      expect(result.deleted).to eq([])
      expect(first.reload.all_completed_requirements.count).to eq(1)
      expect(first.people.count).to eq(1)
    end

    # Stands in for a payment committing for a team whose rows were already destroyed: the row is inserted
    # right after that team's own DELETE, while the next team is still to go.
    def insert_payment_after_team_deleted(for_team, &)
      inserted = false
      callback = lambda do |*, payload|
        next if inserted || !payload[:sql].match?(/DELETE FROM "teams"/)

        inserted = true
        payment(for_team, refunded_at: Time.current)
      end
      ActiveSupport::Notifications.subscribed(callback, "sql.active_record", &)
    end

    it "refuses and deletes nothing when a payment lands for a team that was already deleted" do
      first = team(name: "Early Gone")
      second = team
      FactoryBot.create(:person, team: first)
      reviewed = reviewed_for(first, second)

      result = nil
      expect do
        result = insert_payment_after_team_deleted(first) { call(teams: [first, second], reviewed: reviewed) }
      end.not_to change(Team, :count)

      expect(result.code).to eq(:selection_changed)
      expect(result.message).to eq(
        "Team #{first.id} \"Early Gone\" changed since you reviewed it (it had 0 payments, now 1). " \
        "Review the selection again."
      )
      expect(result.deleted).to eq([])
      expect(first.reload.people.count).to eq(1)
      expect(CompletedRequirement.where(team_id: [first.id, second.id])).to be_empty
    end

    # Postgres aborts one side of a deadlock (say a racer saving buddy picks that name a team being deleted)
    # or a lock wait times out; raised here from the second team's racer delete.
    [ActiveRecord::Deadlocked, ActiveRecord::LockWaitTimeout].each do |error|
      it "refuses as try_again and deletes nothing on #{error.name.demodulize}" do
        first = team
        second = team
        FactoryBot.create(:person, team: first)
        FactoryBot.create(:person, team: second)
        deletes = 0
        callback = lambda do |*, payload|
          next unless payload[:sql].match?(/DELETE FROM "people"/)

          deletes += 1
          raise error, "lock conflict" if deletes == 2
        end

        result = nil
        expect do
          result = ActiveSupport::Notifications.subscribed(callback, "sql.active_record") do
            call(teams: [first, second])
          end
        end.not_to change(Team, :count)

        expect(result.code).to eq(:try_again)
        expect(result.message).to eq(
          "Another change to these teams was being saved at the same moment. Nothing was deleted; try again."
        )
        expect(first.reload.people.count).to eq(1)
      end
    end

    it "leaves the first team intact when destroying the second one raises" do
      first = team
      second = team
      first_person = FactoryBot.create(:person, team: first)
      first_payment = payment(first, refunded_at: Time.current)
      first_email = FactoryBot.create(:sent_email, team_id: first.id)
      allow(SentEmail).to receive(:where).and_wrap_original do |original, *args, **kwargs|
        raise ActiveRecord::StatementInvalid, "boom" if [args.first, kwargs].include?({ team_id: second.id })

        original.call(*args, **kwargs)
      end

      expect { call(teams: [first, second]) }.to raise_error(ActiveRecord::StatementInvalid, "boom")

      expect(Team.where(id: [first.id, second.id]).count).to eq(2)
      expect(first_person.reload).to be_present
      expect(first_payment.reload).to be_present
      expect(first_email.reload).to be_present
    end
  end
end
