# frozen_string_literal: true

require "spec_helper"

describe Teams::AdminDelete do
  let(:admin) { FactoryBot.create(:admin_user) }
  let(:race) { FactoryBot.create(:race, name: "Race Cleanup", time_zone: "America/Chicago") }
  let(:chicago) { ActiveSupport::TimeZone["America/Chicago"] }

  def team(**attrs) = FactoryBot.create(:team, race: race, **attrs)

  # A team completes each requirement once, so every payment gets its own fee.
  def payment(for_team, fee: "Race Registration", **attrs)
    requirement = FactoryBot.create(:payment_requirement_with_tier, race: race, name: fee)
    attrs = { charge_id: "ch_#{SecureRandom.hex(6)}", amount_cents: 7500 }.merge(attrs)
    FactoryBot.create(:completed_requirement, requirement: requirement, team: for_team, **attrs)
  end

  def reviewed_for(*teams) = teams.to_h { |t| [t.id.to_s, t.all_completed_requirements.count] }

  def call(teams: [], team_ids: teams.map(&:id), reviewed: reviewed_for(*teams),
           confirmation: "DELETE #{Array(team_ids).size} TEAMS")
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
      expect_refusal(:bad_request, msg) { call(team_ids: [a.id], reviewed: "1") }
      expect_refusal(:bad_request, msg) { call(team_ids: [a.id], reviewed: { a.id.to_s => "many" }) }
    end

    it "checks bad_request before an empty selection" do
      expect_refusal(:bad_request, "team_ids must be a list of team ids.") { call(team_ids: [], reviewed: nil) }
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
        "Team #{elsewhere.id} isn't in Race Cleanup. Team #{missing} isn't in Race Cleanup."
      ) { call(team_ids: [mine.id, elsewhere.id, missing], reviewed: {}, confirmation: "DELETE 2 TEAMS") }

      expect(result.errors).to eq(
        "team_ids" => ["Team #{elsewhere.id} isn't in Race Cleanup.", "Team #{missing} isn't in Race Cleanup."]
      )
    end

    it "refuses a confirmation for the wrong count, naming what was typed" do
      teams = [team, team, team]
      expect_refusal(:confirmation_mismatch, "Type DELETE 3 TEAMS to confirm. You typed 'DELETE 2 TEAMS'.") do
        call(teams: teams, confirmation: "DELETE 2 TEAMS")
      end
    end

    it "ignores case and spacing in the confirmation" do
      a = team
      result = call(teams: [a], confirmation: "  delete   1 teams ")
      expect(result.ok).to be(true)
    end

    it "refuses the whole batch when a team holds an unrefunded payment, one line per payment" do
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
        { id: numbered.id, payments_path: "/staff/payments?race_id=#{race.id}&team_id=#{numbered.id}&status=paid" },
        { id: unnumbered.id, payments_path: "/staff/payments?race_id=#{race.id}&team_id=#{unnumbered.id}&status=paid" }
      ])
      expect(Team.exists?(good.id)).to be(true)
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

      expect_refusal(:confirmation_mismatch, "Type DELETE 1 TEAMS to confirm. You typed 'DELETE 2 TEAMS'.") do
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

    it "logs who deleted which teams" do
      a = team(name: "Alpha")
      allow(Rails.logger).to receive(:info).and_call_original

      call(teams: [a])

      expect(Rails.logger).to have_received(:info)
        .with("admin_delete_teams user=#{admin.id} race=#{race.id} deleted=#{a.id}:Alpha")
    end

    it "takes the team ids as strings, as JSON params arrive" do
      a = team
      result = call(team_ids: [a.id.to_s], reviewed: { a.id.to_s => "0" }, confirmation: "DELETE 1 TEAMS")
      expect(result.ok).to be(true)
    end
  end
end
