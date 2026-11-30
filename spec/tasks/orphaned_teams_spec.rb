require "spec_helper"
require "rake"

describe "db:orphaned_teams" do
  before(:all) do
    Rails.application.load_tasks unless Rake::Task.task_defined?("db:orphaned_teams")
  end

  def run_task
    Rake::Task["db:orphaned_teams"].reenable
    Rake::Task["db:orphaned_teams"].invoke
  end

  it "lists only teams whose account is gone, and changes nothing" do
    race = FactoryBot.create(:race, name: "Race Orphans")
    orphan = FactoryBot.create(:team, race: race, name: "Left Behind")
    owner_id = orphan.user_id
    kept = FactoryBot.create(:team, race: race, name: "Still Owned")
    delete_users_leaving_orphaned_teams(orphan.user)

    expect { run_task }.to output(
      a_string_including("1 orphaned team ", "#{orphan.id}\tLeft Behind\tRace Orphans\tuser_id #{owner_id}\tnot finalized")
    ).to_stdout
    expect { run_task }.not_to output(/Still Owned/).to_stdout
    expect(Team.find(orphan.id).user_id).to eq(owner_id)
    expect(Team.find(kept.id).user).to be_present
  end

  it "says when there are none" do
    FactoryBot.create(:team)
    expect { run_task }.to output("0 orphaned teams (user_id set, no such user)\n").to_stdout
  end
end
