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
require 'spec_helper'

describe Team do

  describe 'scopes' do
    describe 'all_finalized' do
      let!(:team) { FactoryBot.create :finalized_team }

      it 'returns only finalized teams' do
        FactoryBot.create :team
        expect(Team.all_finalized).to eq([team])
      end
    end

    describe 'all_unfinalized' do
      let!(:team) { FactoryBot.create :finalized_team }

      it 'returns only unfinalized teams' do
        unfinalized = FactoryBot.create :team
        expect(Team.all_unfinalized).to eq([unfinalized])
      end
    end

    describe 'belonging_to' do
      let!(:team) { FactoryBot.create :team }

      it 'returns teams created by a specific user' do
        expect(Team.belonging_to(team.user_id)).to eq([team])
      end

      it 'returns empty if not a match' do
        expect(Team.belonging_to(team.user_id + 1)).to be_empty
      end
    end
  end

  describe 'validation' do
    let(:race) { FactoryBot.create :race }
    let(:team) { FactoryBot.create :team }

    context 'succeeds' do
      it 'when all required parameters are present' do
        expect(team).to be_valid
      end

      it 'when a race is open' do
        expect(FactoryBot.build :team, race: race).to be_valid
      end
    end

    context 'fails' do
      it 'when the same team name registers for a race more than once' do
        expect(FactoryBot.create :team, name: 'mushfaces', race: race).to be_valid
        expect(FactoryBot.build :team, name: 'mushfaces', race: race).to be_invalid
      end
    end

    it 'a team can be named the same in different races' do
      race2 = FactoryBot.create :race
      expect(FactoryBot.create :team, name: 'mushfaces', race: race).to be_valid
      expect(FactoryBot.build :team, name: 'mushfaces', race: race2).to be_valid
    end
  end

  describe "buddies" do
    it "is invalid when other_buddies is over 1000 characters" do
      team = FactoryBot.build :team, other_buddies: "a" * (Team::OTHER_BUDDIES_MAX_LENGTH + 1)

      expect(team).not_to be_valid
      expect(team.errors[:other_buddies]).to be_present
      expect(FactoryBot.build(:team, other_buddies: "a" * Team::OTHER_BUDDIES_MAX_LENGTH)).to be_valid
    end

    it "stores blank other_buddies as nil" do
      team = FactoryBot.create :team, other_buddies: "   "

      expect(team.reload.other_buddies).to be_nil
    end

    it "destroying a team removes picks it made and picks that name it" do
      made = FactoryBot.create :team_buddy
      named = FactoryBot.create :team_buddy, team: FactoryBot.create(:team, race: made.team.race), buddy_team: made.team
      other = named.team

      made.team.destroy

      expect(TeamBuddy.where(id: [made.id, named.id])).to be_empty
      expect(Team.exists?(other.id)).to be true
    end
  end

  describe '.finalize' do

    context 'called on a finalized team' do
      let(:team) { FactoryBot.create :finalized_team }

      it 'returns nil' do
        expect(team.finalize).to be_nil
      end
    end

    context 'called on an unfinalized team that does not meet requirements' do
      let(:team) { FactoryBot.create :team, :with_people }

      it 'returns nil' do
        expect(team.finalize).to be_nil
      end
    end

    context 'not yet finalized and meets all requirements' do

      let(:team) { FactoryBot.create :team, :with_enough_people }

      it 'sets finalized boolean and notified_at in the db' do
        team.finalize
        record = Team.find(team.id)
        expect(record.notified_at).to_not be_nil
        expect(record.finalized).to be true
      end

      it 'records finalized_at with notified_at when it finalizes' do
        Timecop.freeze do
          team.finalize
          expect(team.reload.finalized_at).to eq(team.notified_at)
          expect(team.finalized_at).to be_within(1.second).of(Time.current)
        end
      end

      context 'team number assignments' do
        it 'assigns the next available team number' do
          team.finalize
          team.reload
          expect(team.assigned_team_number).to eq(1)
        end

        context 'if the team already has an assigned team number' do
          it 'uses the same number' do
            team.finalize
            team.unfinalize(true)
            team.finalize
            team.reload
            expect(team.assigned_team_number).to eq(1)
          end
        end

        context 'when there are teams that used to be finalized and now are not' do
          it 'skips over the formerly assigned team number to a new one' do
            t = FactoryBot.create :finalized_team, race: team.race
            t.unfinalize(true)
            t.reload
            expect(t.finalized).to be_falsey

            team.finalize
            team.reload
            expect(team.assigned_team_number).to eq(2)
          end
        end
      end

      it 'Queues up an email to the user and logs status' do
        expect(Rails.logger).to receive(:info).with("Finalized Team: #{team.name} (id: #{team.id})")
        expect(Workers::TeamFinalizer).to receive(:perform_async).with({'team_id' => team.id})
        team.finalize
      end
    end
  end

  describe '.unfinalize' do

    context 'when passed force=true with a finalized team' do
      let(:team) { FactoryBot.create :finalized_team }
      it 'unfinalizes the team' do
        team.unfinalize(true)
        record = Team.find(team.id)
        expect(record.notified_at).to be_nil
        expect(record.finalized).to be_nil
      end

      it 'clears finalized_at and notified_at after a real finalize' do
        ready = FactoryBot.create :team, :with_enough_people
        ready.finalize
        expect(ready.reload.finalized_at).to_not be_nil

        ready.unfinalize(true)
        ready.reload
        expect(ready.finalized_at).to be_nil
        expect(ready.notified_at).to be_nil
      end
    end

    context 'called on a unfinalized team' do
      let(:team) { FactoryBot.create :team, :with_enough_people }
      it 'returns nil' do
        expect(team.unfinalize).to be_nil
      end
    end

    context 'called on a finalized team that meets requirements' do
      let(:team) { FactoryBot.create :finalized_team }
      it 'returns nil' do
        expect(team.unfinalize).to be_nil
      end
    end

    context 'called on a finalized team that no longer meets requirements' do
      let(:team) do
        _t = FactoryBot.create :finalized_team
        Person.delete(_t.people.first.id)
        _t
      end

      it 'unsets finalized and notified_at in the db' do
        team.unfinalize
        record = Team.find(team.id)
        expect(record.notified_at).to be_nil
        expect(record.finalized).to be_nil
      end

      it "leaves the 'assigned_team_number' field alone (immutable)" do
        num = team.assigned_team_number
        team.unfinalize
        team.reload
        expect(team.assigned_team_number).to eq(num)
      end
    end
  end

  describe "captain" do
    let(:team) { FactoryBot.create :team, :with_enough_people }
    let(:racer) { team.people.last }

    it "is not valid when the captain races on another team" do
      stranger = FactoryBot.create(:person, team: FactoryBot.create(:team))
      team.captain = stranger
      expect(team).not_to be_valid
      expect(team.errors[:captain]).to be_present
    end

    it "accepts one of its own racers" do
      team.captain = racer
      expect(team).to be_valid
    end

    it "is cleared when the captain is deleted" do
      team.update!(captain: racer)
      racer.destroy
      expect(team.reload.captain_id).to be_nil
    end

    describe "#ready_to_finalize?" do
      it "needs a captain on top of the finalization requirements" do
        team.update_column(:captain_id, nil)
        expect(team.meets_finalization_requirements?).to be true
        expect(team.ready_to_finalize?).to be false

        team.update_column(:captain_id, racer.id)
        expect(team.ready_to_finalize?).to be true
      end

      it "is false without the finalization requirements even with a captain" do
        incomplete = FactoryBot.create :team, :with_people, people_count: 1
        incomplete.update_column(:captain_id, incomplete.people.first.id)
        expect(incomplete.ready_to_finalize?).to be false
      end
    end

    it "does not finalize without a captain" do
      team.update_column(:captain_id, nil)
      expect(team.finalize).to be_nil
      expect(team.reload.finalized).to be_nil
    end

    context "a finalized team without a captain (finalized before captains existed)" do
      let(:legacy) { FactoryBot.create :finalized_team }

      before { legacy.update_column(:captain_id, nil) }

      it "stays finalized when the team is updated" do
        legacy.subscribe(TeamAuditor.new)
        legacy.update!(description: "still here")
        expect(legacy.reload.finalized).to be true
      end

      it "stays finalized when a racer is added or removed" do
        legacy.race.update_column(:people_per_team, legacy.race.people_per_team + 1)
        person = FactoryBot.build(:person, team: legacy)
        person.subscribe(PersonAuditor.new)
        person.save!
        expect(legacy.reload.finalized).to be true
      end
    end
  end

  describe '.unfinalized' do
    it 'returns true when team is unfinalized 'do
      team = FactoryBot.create :team
      expect(team.unfinalized).to be_truthy
    end

    it 'returns false when team is finalized 'do
      team = FactoryBot.create :finalized_team
      expect(team.unfinalized).to be_falsey
    end
  end

  describe '.finalized' do
    it 'returns true when team is finalized 'do
      team = FactoryBot.create :finalized_team
      expect(team.finalized).to be_truthy
    end

    it 'returns false when team is unfinalized 'do
      team = FactoryBot.create :team
      expect(team.finalized).to be_falsey
    end
  end

  describe '.person_experience' do

    context "when there are no people on the team" do
      let(:team) { FactoryBot.create :team }
      it "returns 0" do
        expect(team.person_experience).to eq(0)
      end
    end

    context "when there are people on the team" do
      let(:team) { FactoryBot.create :team, :with_enough_people }
      it "sums their total experience" do
        expect(team.person_experience).to eq(6)
      end

      it "counts a blank experience as 0" do
        team.people.first.update_columns(experience: nil)
        expect(team.reload.person_experience).to eq(3)
      end
    end
  end

  describe "new team flag" do
    let(:team) { FactoryBot.create :team }

    it "is nil until the team has racers" do
      expect(team.reload.new_team).to be_nil
    end

    it "is true when no racer has raced before" do
      FactoryBot.create_list :person, 2, team: team, experience: 0
      expect(team.reload.new_team).to be(true)
    end

    it "is false when any racer has raced before" do
      FactoryBot.create :person, team: team, experience: 0
      FactoryBot.create :person, team: team, experience: 1
      expect(team.reload.new_team).to be(false)
    end

    it "follows racer edits and removals" do
      FactoryBot.create :person, team: team, experience: 0
      veteran = FactoryBot.create :person, team: team, experience: 2
      expect(team.reload.new_team).to be(false)

      veteran.update!(experience: 0)
      expect(team.reload.new_team).to be(true)

      veteran.update!(experience: 4)
      expect(team.reload.new_team).to be(false)

      veteran.destroy!
      expect(team.reload.new_team).to be(true)
    end

    it "refreshes both teams when a racer moves between them" do
      race = FactoryBot.create :race, people_per_team: 3
      from = FactoryBot.create :team, race: race
      to = FactoryBot.create :team, race: race
      FactoryBot.create :person, team: from, experience: 0
      veteran = FactoryBot.create :person, team: from, experience: 2
      FactoryBot.create :person, team: to, experience: 0
      expect([from.reload.new_team, to.reload.new_team]).to eq([false, true])

      veteran.update!(team: to)
      expect([from.reload.new_team, to.reload.new_team]).to eq([true, false])
    end

    it "counts a blank experience as 0" do
      person = FactoryBot.create :person, team: team, experience: 2
      person.update_columns(experience: nil)
      team.reload.refresh_new_team
      expect(team.reload.new_team).to be(true)
    end

    describe "#new_team_setting" do
      before { FactoryBot.create :person, team: team, experience: 0 }

      it "is auto by default" do
        expect(team.reload.new_team_setting).to eq("auto")
      end

      it "lets an admin override the flag, and keeps the override when racers change" do
        team.reload.update!(new_team_setting: "no")
        expect(team.reload).to have_attributes(new_team: false, new_team_overridden: true, new_team_setting: "no")

        racer = FactoryBot.create :person, team: team, experience: 0
        expect(team.reload.new_team).to be(false)

        team.update!(new_team_setting: "yes")
        racer.update!(experience: 5)
        expect(team.reload).to have_attributes(new_team: true, new_team_setting: "yes")
      end

      it "goes back to the computed value when set to auto" do
        team.reload.update!(new_team_setting: "no")
        team.update!(new_team_setting: "auto")
        expect(team.reload).to have_attributes(new_team: true, new_team_overridden: nil, new_team_setting: "auto")
      end

      it "is not valid with an unknown value, and leaves the flag alone" do
        team.reload.update!(new_team_setting: "no")
        expect(team.update(new_team_setting: "maybe")).to be(false)
        expect(team.errors[:new_team_setting]).to be_present
        expect(team.reload).to have_attributes(new_team: false, new_team_setting: "no")
        expect(team).to be_valid

        team.new_team_setting = "maybe"
        team.new_team_setting = "yes"
        expect(team).to be_valid
      end
    end
  end

  describe '.jsonform_value' do
    let(:key) { "racer-type" }

    context 'when team has no jsonform data' do
      let(:team) { FactoryBot.create :team }
      it 'returns nil' do
        expect(team.jsonform_value(key)).to be_nil
      end
    end

    context "when team's jsonform has the value" do
      let(:team) { FactoryBot.create :team_with_jsonform }
      it 'returns the value' do
        expect(team.jsonform_value(key)).to eq("Racer")
      end
    end

    context 'when team does not have jsonform data for a certain key' do
      let(:team) { FactoryBot.create :team_with_jsonform }
      it 'returns nil' do
        expect(team.jsonform_value("foo")).to be_nil
      end
    end
  end

  describe '#completed_questions?' do

    context 'race has no jsonform' do
      let(:race) { FactoryBot.create :race }
      let(:team) { FactoryBot.create :team, race: race }
      it "returns true" do
        expect(team.completed_questions?).to be true
      end
    end

    context 'race has a jsonform' do

      context 'team has jsonform data' do
        let(:team) { FactoryBot.create :team_with_jsonform }

        it "returns true" do
          expect(team.completed_questions?).to be true
        end
      end

      context 'team has no jsonform data' do
        let(:race) { FactoryBot.create :race_with_jsonform }
        let(:team) { FactoryBot.create :team, race: race }

        it "returns false" do
          expect(team.completed_questions?).to be false
        end
      end
    end
  end

  describe ".money_paid_in_cents" do
    let(:team) { FactoryBot.create :team }

    it "returns 0 when no completed requirements" do
      expect(team.money_paid_in_cents).to eq(0)
    end

    it "reports the amount of money a team has paid according to its completed requirements" do
      FactoryBot.create :completed_requirement, :with_metadata, team: team, hash: { 'amount' => '5000' }
      FactoryBot.create :completed_requirement, :with_metadata, team: team, hash: { 'amount' => '2500' }
      expect(team.money_paid_in_cents).to eq(7500)
    end

    it "leaves out refunded payments" do
      FactoryBot.create :completed_requirement, :with_metadata, team: team, hash: { "amount" => "5000" }
      FactoryBot.create :completed_requirement, :with_metadata, team: team, hash: { "amount" => "2500" }, refunded_at: Time.current

      expect(team.money_paid_in_cents).to eq(5000)
    end
  end

  describe '#library_name' do
    def library_name(name)
      FactoryBot.build(:team, name: name).library_name
    end

    it "moves a leading The to the end" do
      expect(library_name("The Secret Gentlemen")).to eq("Secret Gentlemen, The")
    end

    it "returns an empty string for a nil or empty name" do
      expect(library_name(nil)).to eq("")
      expect(library_name("")).to eq("")
    end

    it "leaves a lone The alone" do
      expect(library_name("The")).to eq("The")
    end

    it "only moves The when it is a whole word" do
      expect(library_name("Theodore's Team")).to eq("Theodore's Team")
      expect(library_name("There Be Dragons")).to eq("There Be Dragons")
    end

    it "leaves names that do not start with The alone" do
      expect(library_name("Cart Pushers")).to eq("Cart Pushers")
      expect(library_name("Bring The Noise")).to eq("Bring The Noise")
    end

    it "only moves the first The" do
      expect(library_name("The The")).to eq("The, The")
    end

    it "collapses surrounding and repeated whitespace around The" do
      expect(library_name("the  lonely carts")).to eq("lonely carts, the")
      expect(library_name("  The Bold Ones  ")).to eq("Bold Ones, The")
    end

    it "keeps the case of The as typed" do
      expect(library_name("the lonely carts")).to eq("lonely carts, the")
      expect(library_name("THE Bold Ones")).to eq("Bold Ones, THE")
    end

    it "handles a non-breaking space after The and non-ASCII names" do
      expect(library_name("The\u00A0Caf\u00E9 Crew")).to eq("Caf\u00E9 Crew, The")
      expect(library_name("The \u00C9toiles")).to eq("\u00C9toiles, The")
    end

    it "keeps back-reference text in a name literally" do
      expect(library_name("The \\1 Crew")).to eq("\\1 Crew, The")
    end
  end

  describe '#export' do
    let(:race) { FactoryBot.create :race }
    let!(:team) { FactoryBot.create :team, :with_enough_people, race: race }

    it 'sets the correct columns' do
      result = Team.export(race.id)
      header = result.first

      # Basic columns
      expect(header).to include('finalized', 'number', 'name', 'experience', 'description')

      # User columns
      expect(header).to include('user_first_name', 'user_last_name', 'user_email', 'user_phone', 'user_stripe_customer_id')

      # Captain columns, right after the user columns
      expect(header.each_cons(6).to_a).to include(%w(captain_first_name captain_last_name captain_email captain_phone captain_inferred).unshift('user_stripe_customer_id'))

      # People columns (dawg_0_*, dawg_1_*, etc. based on people_per_team)
      race.people_per_team.times do |i|
        expect(header).to include("dawg_#{i}_first_name", "dawg_#{i}_last_name", "dawg_#{i}_email", "dawg_#{i}_phone", "dawg_#{i}_instagram", "dawg_#{i}_experience", "dawg_#{i}_tiktok")
      end
    end

    it "writes the team name in library order to the name column" do
      team.update_column(:name, "The Secret Gentlemen")
      header, row = Team.export(race.id)
      expect(row[header.index("name")]).to eq("Secret Gentlemen, The")
    end

    it "leaves the stored team name unchanged" do
      team.update_column(:name, "The Secret Gentlemen")
      Team.export(race.id)
      expect(team.reload.name).to eq("The Secret Gentlemen")
    end

    it "keeps spreadsheets from evaluating names that start with a formula character" do
      {
        "=SUM(A1)" => "'=SUM(A1)",
        "+1 Cart" => "'+1 Cart",
        "-Dash" => "'-Dash",
        "@home" => "'@home",
        "Plain Team" => "Plain Team"
      }.each do |name, written|
        team.update_column(:name, name)
        header, row = Team.export(race.id)
        expect(row[header.index("name")]).to eq(written)
        expect(team.reload.name).to eq(name)
      end
    end

    it "guards a formula name that is filed after a leading The" do
      team.update_column(:name, "The =Cmd")
      header, row = Team.export(race.id)
      expect(row[header.index("name")]).to eq("'=Cmd, The")
    end

    it 'appends the tiktok column after experience so existing column positions hold' do
      header = Team.export(race.id).first
      expect(header.index("dawg_0_tiktok")).to eq(header.index("dawg_0_experience") + 1)
    end

    it 'returns a multi-dimensional array of teams' do
      result = Team.export(race.id)

      expect(result).to be_an(Array)
      expect(result.size).to eq(2) # header + 1 team

      team_row = result.last
      expect(team_row).to include(team.name)
      expect(team_row).to include(team.description)
    end

    it "emits the team experience as a label and each racer's years as a plain number" do
      race.update!(experience_labels: %w[Zero One Two Three Four Five Six])
      result = Team.export(race.id)
      header, team_row = result
      expect(team_row[header.index("experience")]).to eq(race.experience_label(team.experience))
      expect(team_row[header.index("dawg_0_experience")]).to eq(team.people.first.experience)
    end

    it "includes the new team flag" do
      new_team = FactoryBot.create :team, race: race
      FactoryBot.create :person, team: new_team, experience: 0
      empty_team = FactoryBot.create :team, race: race

      header, *rows = Team.export(race.id)
      flags = rows.to_h { |row| [row[header.index("name")], row[header.index("new_team")]] }
      expect(flags).to eq(team.name => "no", new_team.name => "yes", empty_team.name => "")
    end

    it "puts the new team flag last so older columns keep their positions" do
      header, team_row = Team.export(race.id)
      expect(header.first(3)).to eq(%w[finalized number name])
      expect(header.last(5)).to eq(%w[new_team collaborating racing_with bib_number route_name])
      expect(team_row.length).to eq(header.length)
    end

    it "appends bib_number and active route_plan route_name with formula escaping" do
      active_plan = FactoryBot.create(:cartographer_route_plan, race: race, active: true)
      inactive_plan = FactoryBot.create(:cartographer_route_plan, race: race, active: false)
      active_route = FactoryBot.create(:cartographer_route, route_plan: active_plan, name: "=Route1")
      inactive_route = FactoryBot.create(:cartographer_route, route_plan: inactive_plan, name: "Draft")
      other_team = FactoryBot.create(:team, race: race)

      team.update_column(:bib_number, 17)
      FactoryBot.create(:cartographer_team_assignment, route_plan: active_plan, team: team, route: active_route)
      FactoryBot.create(:cartographer_team_assignment, route_plan: inactive_plan, team: other_team, route: inactive_route)

      header, *rows = Team.export(race.id)
      by_name = rows.to_h { |r| [r[header.index("name")], [r[header.index("bib_number")], r[header.index("route_name")]]] }
      expect(by_name[team.name]).to eq(["17", "'=Route1"])
      expect(by_name[other_team.name]).to eq(["", ""])
    end

    it "writes the same-route answer as Yes, No or blank" do
      yes_team = FactoryBot.create :team, race: race, collaborating: true
      no_team = FactoryBot.create :team, race: race, collaborating: false

      header, *rows = Team.export(race.id)
      answers = rows.to_h { |row| [row[header.index("name")], row[header.index("collaborating")]] }
      expect(answers).to eq(team.name => "", yes_team.name => "Yes", no_team.name => "No")
    end

    context "captain columns" do
      def captain_cells(team_row, header)
        %w[first_name last_name email phone].map { |k| team_row[header.index("captain_#{k}")] } + [team_row[header.index("captain_inferred")]]
      end

      it "writes the captain's details and leaves the flag blank for a chosen captain" do
        captain = team.people.first
        team.update!(captain: captain)

        header, row = Team.export(race.id)

        expect(captain_cells(row, header)).to eq([captain.first_name, captain.last_name, captain.email, captain.phone, ""])
      end

      it "writes yes in captain_inferred for a guessed captain" do
        team.update!(captain: team.people.first, captain_inferred: true)
        header, row = Team.export(race.id)
        expect(row[header.index("captain_inferred")]).to eq("yes")
      end

      it "leaves the captain columns blank without a captain" do
        team.update_column(:captain_id, nil)
        header, row = Team.export(race.id)
        expect(captain_cells(row, header)).to eq(["", "", "", "", ""])
      end

      it "keeps spreadsheets from evaluating a captain name that starts with a formula character" do
        captain = team.people.first
        captain.update_column(:first_name, "=HYPERLINK(1)")
        team.update!(captain: captain)

        header, row = Team.export(race.id)

        expect(row[header.index("captain_first_name")]).to eq("'=HYPERLINK(1)")
      end
    end

    context "with racing_with picks" do
      let(:cherry) { FactoryBot.create :team, race: race, name: "Cherry" }
      let(:apple) { FactoryBot.create :team, race: race, name: "apple" }

      def racing_with_of(team)
        header, *rows = Team.export(race.id)
        rows.find { |row| row[header.index("name")] == team.library_name }[header.index("racing_with")]
      end

      it "includes picked names then other, in the picker's order and without library names" do
        team.update!(buddy_teams: [cherry, apple], other_buddies: "The Other Crew")
        expect(racing_with_of(team)).to eq("apple; Cherry; The Other Crew")

        cherry.update_column(:name, "The Cherry Bombs")
        expect(racing_with_of(team)).to eq("apple; The Cherry Bombs; The Other Crew")
      end

      it "prefixes a formula-looking other_buddies with an apostrophe" do
        team.update!(buddy_teams: [apple], other_buddies: "=HYPERLINK(\"x\")")
        expect(racing_with_of(team)).to eq("apple; '=HYPERLINK(\"x\")")
      end

      it "prefixes a formula-looking picked team name" do
        apple.update_column(:name, "=cmd")
        team.update!(buddy_teams: [apple, cherry])
        expect(racing_with_of(team)).to eq("'=cmd; Cherry")
      end

      it "leaves racing_with empty when nothing is picked" do
        expect(racing_with_of(team)).to eq("")
      end

      it "does not query picks once per team" do
        3.times { |i| team.team_buddies.create!(buddy_team: FactoryBot.create(:team, race: race)) }
        FactoryBot.create_list(:team, 3, race: race).each do |t|
          t.team_buddies.create!(buddy_team: team)
        end

        queries = []
        counter = ->(*, payload) { queries << payload[:sql] if payload[:sql].match?(/team_buddies/) }
        ActiveSupport::Notifications.subscribed(counter, "sql.active_record") { Team.export(race.id) }
        expect(queries.size).to be <= 1
      end
    end

    context 'with finalized option' do
      let!(:unfinalized_team) { FactoryBot.create :team, race: race }
      let!(:finalized_team) { FactoryBot.create :finalized_team, race: race }

      it 'returns only finalized teams when finalized: true' do
        result = Team.export(race.id, finalized: true)
        expect(result.size).to eq(2) # header + 1 finalized team
        expect(result.last).to include(finalized_team.name)
      end
    end
  end

  describe '#percent_complete' do

    let(:answer) do
      possible = team.race.people_per_team + team.race.requirements.size
      ((team.people.size + team.completed_requirements.size) * 100 ) / possible
    end
    shared_examples "returns correct percentage" do
      it "returns correct percentage" do
        expect(team.percent_complete).to eq(answer)
      end
    end

    context "when no people have been added and payment requirements are not satisfied" do
      let(:req)  { FactoryBot.create :payment_requirement }
      let(:team) { FactoryBot.create :team, race: req.race}

      include_examples "returns correct percentage"
    end

    context "when no people have been added and payment requirements are satisfied" do
      let(:req)  { FactoryBot.create :payment_requirement_with_tier }
      let(:team) { FactoryBot.create :team, race: req.race }
      let!(:cr)  { FactoryBot.create :completed_requirement, requirement: req, team: team }

      include_examples "returns correct percentage"
    end

    context "when some people have been added and payment requirements are not satisfied" do
      let(:req)  { FactoryBot.create :payment_requirement_with_tier }
      let(:team) { FactoryBot.create :team, :with_people, race: req.race }

      include_examples "returns correct percentage"
    end

    context "when some people have been added and payment requirements are satisfied" do
      let(:team) { FactoryBot.create :team, :with_people }
      let(:req)  { FactoryBot.create :payment_requirement_with_tier, race: team.race }
      let!(:cr)  { FactoryBot.create :completed_requirement, requirement: req, team: team }

      include_examples "returns correct percentage"
    end

    context "when all people have been added and payment requirements are satisfied" do
      let(:team) { FactoryBot.create :team, :with_enough_people }
      let(:req)  { FactoryBot.create :payment_requirement_with_tier, race: team.race }
      let!(:cr)  { FactoryBot.create :completed_requirement, requirement: req, team: team }

      include_examples "returns correct percentage"
    end

    context 'when race has some jsonschema' do
      context 'and team does not' do
        let(:race) { FactoryBot.create :race_with_jsonform }
        let(:team) { FactoryBot.create :team, :with_people, race: race }

        it "includes jsonform in total but not in completed" do
          # total = people_per_team (2) + requirements (0) + jsonform (1) = 3
          # var = people (1) + requirements (0) + no team jsonform (0) = 1
          # percent = (1 * 100) / 3 = 33
          expect(team.percent_complete).to eq(33)
        end
      end

      context 'and team does also' do
        let(:team) { FactoryBot.create :team_with_jsonform, :with_people }

        it "includes jsonform in both total and completed" do
          # total = people_per_team (2) + requirements (0) + jsonform (1) = 3
          # var = people (1) + requirements (0) + team jsonform (1) = 2
          # percent = (2 * 100) / 3 = 66
          expect(team.percent_complete).to eq(66)
        end
      end
    end
  end

  describe '#needs_people?' do
    let(:race) { FactoryBot.create :race }
    let(:reg)  { FactoryBot.create :team, :with_people, :race => race }

    it 'returns true if there are less than race.people_per_team people' do
      expect(reg.needs_people?).to be true
    end

    it 'returns false if there are race.people_per_team people' do
      reg.people << FactoryBot.create(:person)
      expect(reg.needs_people?).to be false
    end
  end

  describe '#is_full?' do
    it 'should be the opposite of #needs_people?' do
      reg = FactoryBot.create :team
      allow(reg).to receive(:needs_people?).and_return false
      expect(reg.is_full?).to eq(true)
    end
  end

  describe '#meets_finalization_requirements?' do
    before do
      @reg = FactoryBot.create :team
    end

    it "returns true if it doesn't need people, and all requirements are met" do
      allow(@reg).to receive(:completed_all_requirements?).and_return true
      allow(@reg).to receive(:is_full?).and_return true
      expect(@reg.meets_finalization_requirements?).to be_truthy
    end

    it "returns false if it needs people, and all requirements are met" do
      allow(@reg).to receive(:completed_all_requirements?).and_return true
      allow(@reg).to receive(:is_full?).and_return false
      expect(@reg.meets_finalization_requirements?).to be_falsey
    end

    it "returns false if it doesn't need people, and all requirements are NOT met" do
      allow(@reg).to receive(:completed_all_requirements?).and_return false
      allow(@reg).to receive(:is_full?).and_return true
      expect(@reg.meets_finalization_requirements?).to be_falsey
    end

    it "returns false if it needs people, and all requirements are NOT met" do
      allow(@reg).to receive(:completed_all_requirements?).and_return false
      allow(@reg).to receive(:is_full?).and_return false
      expect(@reg.meets_finalization_requirements?).to be_falsey
    end
  end

  describe '#completed_all_requirements?' do
    before do
      @reg = FactoryBot.create :team
      @race = @reg.race
      req = FactoryBot.create :enabled_payment_requirement, :race => @race
      FactoryBot.create :completed_requirement, :requirement => req, :team => @reg
    end

    it 'returns true when a race has no requirements' do
      reg = FactoryBot.create :team
      expect(reg.completed_all_requirements?).to eq(true)
    end

    it 'returns true when all enabled requirements are completed' do
      expect(@reg.completed_all_requirements?).to eq(true)
    end

    it 'return false if any enabled requirements are not completed' do
      FactoryBot.create :enabled_payment_requirement, :race => @race
      expect(@reg.completed_all_requirements?).to eq(false)
    end

    it "does not depend on the order requirements were completed in" do
      other = FactoryBot.create :enabled_payment_requirement, :race => @race
      FactoryBot.create :completed_requirement, :requirement => other, :team => @reg
      @reg.reload
      allow(@reg).to receive(:requirements).and_return(@reg.requirements.to_a.reverse)
      expect(@reg.completed_all_requirements?).to eq(true)
    end

    it "ignores a race's requirement when requirement.enabled? == false" do
      FactoryBot.create :payment_requirement, :race => @race
      expect(@reg.completed_all_requirements?).to eq(true)
    end
  end

  describe 'user foreign key' do
    let(:missing_user_id) { User.unscoped.maximum(:id).to_i + 1000 }

    it 'refuses a team for a user that does not exist' do
      team = FactoryBot.build(:team, user_id: missing_user_id)
      expect { team.save!(validate: false) }.to raise_error(ActiveRecord::InvalidForeignKey)
    end

    it 'refuses moving a team to a user that does not exist' do
      team = FactoryBot.create(:team)
      expect { team.update_column(:user_id, missing_user_id) }.to raise_error(ActiveRecord::InvalidForeignKey)
    end

    it 'refuses deleting a user who owns a team, keeping both' do
      team = FactoryBot.create(:team)
      expect { team.user.destroy }.to raise_error(ActiveRecord::InvalidForeignKey)
      expect(team.reload.user).to be_present
    end

    # Orphaned teams in committed rows are covered by spec/models/orphaned_team_spec.rb.
    it 'leaves the key NOT VALID, so teams orphaned before it are allowed to exist' do
      team = FactoryBot.create(:team)
      delete_users_leaving_orphaned_teams(team.user)
      expect(Team.find(team.id).user).to be_nil
    end
  end

  describe "#deletable?" do
    let(:team) { FactoryBot.create(:team) }

    it "is true for an unfinalized team with no payments" do
      expect(team).to be_deletable
    end

    it "is false once anything was paid, even if the payment was refunded and reopened" do
      FactoryBot.create(:completed_requirement, team: team, charge_id: "ch_1", amount_cents: 5000, refunded_at: 2.days.ago, reopened_at: 1.day.ago)

      expect(team.reload.completed_requirements).to be_empty
      expect(team).not_to be_deletable
    end
  end

  describe "#display_number and .spreadsheet_safe" do
    it "prefers bib_number over assigned_team_number" do
      team = FactoryBot.build(:team, assigned_team_number: 12, bib_number: nil)
      expect(team.display_number).to eq(12)

      team.bib_number = 99
      expect(team.display_number).to eq(99)
    end

    it "handles nil and neutralizes formula prefixes in Team.spreadsheet_safe" do
      expect(described_class.spreadsheet_safe(nil)).to eq("")
      expect(described_class.spreadsheet_safe("Plain")).to eq("Plain")
      expect(described_class.spreadsheet_safe("=SUM(A1)")).to eq("'=SUM(A1)")
      expect(described_class.spreadsheet_safe("+1")).to eq("'+1")
      expect(described_class.spreadsheet_safe("-1")).to eq("'-1")
      expect(described_class.spreadsheet_safe("@cmd")).to eq("'@cmd")
    end
  end
end
