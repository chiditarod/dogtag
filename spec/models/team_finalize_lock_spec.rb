require "spec_helper"

# Commits its rows (threads need their own connections), so it removes them by id afterwards.
describe "Team#finalize under a race lock", type: :model do
  self.use_transactional_tests = false

  # Makes two finalizing threads reach the number lookup together, so a missing lock shows up as
  # duplicate numbers. Waits only briefly: with the lock, the second thread cannot arrive until the
  # first has committed.
  module FinalizeBarrier
    class << self
      attr_accessor :active, :arrivals

      def wait_for_peer
        return unless active

        arrivals << true
        deadline = Time.now + 1.5
        sleep(0.01) while arrivals.size < 2 && Time.now < deadline
      end
    end

    def next_available_team_num
      number = super
      FinalizeBarrier.wait_for_peer
      number
    end
    private :next_available_team_num
  end

  # Makes two threads reserving a pass reach the write together. With the race lock the second
  # cannot arrive until the first has committed, so the wait times out and only one gets the pass.
  module ReserveBarrier
    class << self
      attr_accessor :active, :arrivals
    end

    def update!(*)
      if ReserveBarrier.active
        ReserveBarrier.arrivals << true
        deadline = Time.now + 1.5
        sleep(0.01) while ReserveBarrier.arrivals.size < 2 && Time.now < deadline
      end
      super
    end
  end

  let(:race) { FactoryBot.create(:race, name: "Race lock #{SecureRandom.hex(4)}", people_per_team: 2, max_teams: 5) }

  before do
    @race_id = race.id
    @team_ids = []
    @user_ids = []
  end

  after do
    FinalizeBarrier.active = false
    ReserveBarrier.active = false
    SuperBonusPass.where(race_id: @race_id).delete_all
    CompletedRequirement.where(team_id: @team_ids).delete_all
    Person.where(team_id: @team_ids).delete_all
    Team.where(id: @team_ids).delete_all
    Tier.where(requirement_id: Requirement.where(race_id: @race_id).select(:id)).delete_all
    Requirement.where(race_id: @race_id).delete_all
    Race.where(id: @race_id).delete_all
    User.where(id: @user_ids).delete_all
  end

  def ready_team
    FactoryBot.create(:team, :with_enough_people, race: race).tap do |team|
      @team_ids << team.id
      @user_ids << team.user_id
    end
  end

  it "gives two teams finalizing at once different numbers" do
    teams = [ready_team, ready_team]
    Team.prepend(FinalizeBarrier)
    FinalizeBarrier.arrivals = Queue.new
    FinalizeBarrier.active = true

    threads = teams.map do |team|
      Thread.new do
        ActiveRecord::Base.connection_pool.with_connection { Team.find(team.id).finalize }
      end
    end
    threads.each(&:join)
    FinalizeBarrier.active = false

    numbers = Team.where(id: teams.map(&:id)).pluck(:assigned_team_number)
    expect(numbers.compact.uniq.size).to eq(2)
  end

  it "keeps its number when re-finalized" do
    team = ready_team
    expect(team.finalize).to be(true)
    number = team.reload.assigned_team_number
    expect(number).to be_present

    team.unfinalize(true)
    expect(team.reload.finalized).to be_nil
    expect(team.finalize).to be(true)
    expect(team.reload.assigned_team_number).to eq(number)
  end

  it "enqueues the finalizer only after the commit" do
    Sidekiq::Testing.fake! do
      Workers::TeamFinalizer.jobs.clear
      team = ready_team
      expect(team.finalize).to be(true)
      expect(Workers::TeamFinalizer.jobs.size).to eq(1)

      Workers::TeamFinalizer.jobs.clear
      incomplete = FactoryBot.create(:team, race: race)
      @team_ids << incomplete.id
      @user_ids << incomplete.user_id
      expect(incomplete.finalize).to be_nil
      expect(Workers::TeamFinalizer.jobs).to be_empty
    end
  end

  describe "the over-limit alert" do
    before do
      race.update_column(:max_teams, 1)
      allow(Rollbar).to receive(:warning)
    end

    def pay(team, payer)
      requirement = FactoryBot.create(:payment_requirement_with_tier, race: race)
      FactoryBot.create(:completed_requirement, team: team, requirement: requirement, user: payer)
      @user_ids << payer.id
    end

    it "warns once when a racer-paid team takes the race past its limit" do
      first = ready_team
      expect(first.finalize).to be(true)
      second = ready_team
      pay(second, FactoryBot.create(:user))
      expect(second.finalize).to be(true)

      expect(Rollbar).to have_received(:warning).once.with(
        a_string_including("Race #{race.id}", "team #{second.id}", "limit by 1")
      )
    end

    it "stays quiet at the limit" do
      expect(ready_team.finalize).to be(true)
      expect(Rollbar).not_to have_received(:warning)
    end

    it "stays quiet when staff paid for the team" do
      expect(ready_team.finalize).to be(true)
      second = ready_team
      pay(second, FactoryBot.create(:operator_user))
      expect(second.finalize).to be(true)
      expect(second.let_in_by_staff?).to be(true)
      expect(Rollbar).not_to have_received(:warning)
    end
  end

  it "gives one Super Bonus Pass to exactly one of two teams reserving at once" do
    race.update_column(:max_teams, 0)
    holder = FactoryBot.create(:user)
    @user_ids << holder.id
    teams = Array.new(2) do
      FactoryBot.create(:team, user: holder, race: race).tap { |team| @team_ids << team.id }
    end
    pass = FactoryBot.create(:super_bonus_pass, user: holder, race: race)
    @user_ids << pass.granted_by_id

    SuperBonusPass.prepend(ReserveBarrier)
    ReserveBarrier.arrivals = Queue.new
    ReserveBarrier.active = true
    threads = teams.map do |team|
      Thread.new do
        ActiveRecord::Base.connection_pool.with_connection do
          fresh = Team.find(team.id)
          RegistrationAccess.new(user: User.find(holder.id), race: Race.find(race.id), team: fresh).reserve_pass!(fresh)
        end
      end
    end
    results = threads.map(&:value)
    ReserveBarrier.active = false

    expect(results.compact.size).to eq(1)
    expect(pass.reload.team_id).to eq(results.compact.first.team_id)
    expect(SuperBonusPass.live.where(team_id: teams.map(&:id)).count).to eq(1)
  end
end
