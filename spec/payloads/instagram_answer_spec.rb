# frozen_string_literal: true

require "spec_helper"

# The 2027 JSONForm payload (tests/e2e/fixtures/jsonform.json): the team
# Instagram question must take real handles, periods included.
RSpec.describe "2027 JSONForm instagram answer" do
  let(:schema) { JSON.parse(Rails.root.join("tests/e2e/fixtures/jsonform.json").read).fetch("schema") }

  def errors_for(handle)
    JSON::Validator.fully_validate(schema, { "instagram" => handle })
  end

  it "accepts handles with periods, underscores and hashtags" do
    ["@6.packattack", "@sam.okafor", "@a.b.c", "@_cart_", "@cart_pusher9", "#chiditarod",
     "@#{"a" * 30}"].each do |handle|
      expect(errors_for(handle)).to eq([]), "#{handle} was rejected"
    end
  end

  it "rejects leading, trailing and doubled periods, and anything else Instagram refuses" do
    [".sam", "@.sam", "@sam.", "@sam..o", "@sam o", "@sam-o", "sam", "@#{"a" * 31}",
     "https://instagram.com/sam"].each do |handle|
      expect(errors_for(handle)).not_to eq([]), "#{handle} was accepted"
    end
  end
end
