# frozen_string_literal: true

# rubocop:disable Rails/SkipsModelValidations -- the specs set columns directly to build old rows

require "spec_helper"
require Rails.root.join("db/migrate/20261215033118_add_finalized_at_to_teams")

describe AddFinalizedAtToTeams do
  let(:t1) { Time.utc(2026, 12, 1, 15, 0, 0) }
  let(:t2) { Time.utc(2026, 12, 2, 16, 0, 0) }

  def backfill
    migration = described_class.new
    migration.suppress_messages { migration.backfill_finalized_at }
    Team.reset_column_information
  end

  it "copies notified_at into finalized_at for finalized teams" do
    team = FactoryBot.create(:finalized_team)
    team.update_columns(notified_at: t1, finalized_at: nil)

    backfill

    expect(team.reload.finalized_at).to eq(t1)
  end

  it "leaves unfinalized teams and teams without notified_at alone" do
    unfinalized = FactoryBot.create(:team)
    unfinalized.update_columns(notified_at: t1, finalized_at: nil)
    no_notice = FactoryBot.create(:finalized_team)
    no_notice.update_columns(notified_at: nil, finalized_at: nil)

    backfill

    expect(unfinalized.reload.finalized_at).to be_nil
    expect(no_notice.reload.finalized_at).to be_nil
  end

  it "does not overwrite an existing finalized_at" do
    team = FactoryBot.create(:finalized_team)
    team.update_columns(notified_at: t2, finalized_at: t1)

    backfill

    expect(team.reload.finalized_at).to eq(t1)
  end
end

# rubocop:enable Rails/SkipsModelValidations
