# frozen_string_literal: true

require "spec_helper"

# #465: Rollbar's Sidekiq reports scrub job arguments with scrub_fields, not the Rails parameter filter.
describe "Rollbar scrub_fields" do
  let(:job) { { "user_id" => 7, "old_email" => "before@example.com", "first_name" => "Ada" } }

  def scrubbed(params)
    Rollbar::Scrubbers::Params.call(params: params, config: Rollbar.configuration.scrub_fields)
  end

  it "hides the personal fields in a job's arguments" do
    result = scrubbed(job)

    expect(result["old_email"]).not_to include("before@example.com")
    expect(result["first_name"]).not_to eq("Ada")
    expect(result["user_id"]).to eq(7)
  end

  it "still hides what Rollbar hides by default" do
    expect(scrubbed("password" => "hunter2hunter2")["password"]).not_to eq("hunter2hunter2")
  end
end
