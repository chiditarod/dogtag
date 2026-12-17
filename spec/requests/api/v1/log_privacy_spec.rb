# frozen_string_literal: true

require "spec_helper"

# #465: racers' personal details must not reach the logs, which are shipped to Better Stack.
describe "API v1 request logs", type: :request do
  let(:operator) { FactoryBot.create(:operator_user) }

  def expect_hidden(log, *details)
    expect(log).to include("Parameters:")
    details.each { |detail| expect(log).not_to include(detail) }
  end

  it "hides a sign-up's name, email, phone and password" do
    log = capture_log do
      post "/api/v1/users", as: :json, params: { user: {
        first_name: "Wilhelmina", last_name: "Quimby", email: "wilhelmina@example.com", phone: "555-123-4567",
        password: "hunter2hunter2", password_confirmation: "hunter2hunter2"
      } }
    end

    expect_hidden(log, "Wilhelmina", "Quimby", "wilhelmina@example.com", "555-123-4567", "hunter2hunter2")
  end

  it "hides an account update's details and current password" do
    user = FactoryBot.create(:user)
    api_login(user)

    log = capture_log do
      patch "/api/v1/me", as: :json, params: { current_password: "12345678", user: {
        first_name: "Gwendolyn", last_name: "Pemberton", email: "gwendolyn@example.com", phone: "555-987-6543"
      } }
    end

    expect_hidden(log, "Gwendolyn", "Pemberton", "gwendolyn@example.com", "555-987-6543", "12345678")
  end

  describe "staff searches" do
    before { api_login(operator) }

    it "hides the payments search text, in the path and the parameters" do
      log = capture_log { get "/api/v1/staff/payments", params: { race_id: "all", q: "olive@fake.com" } }

      expect_hidden(log, "olive@fake.com")
    end

    it "hides the users search text" do
      log = capture_log { get "/api/v1/staff/users", params: { q: "Prunella Fitzgibbon" } }

      expect_hidden(log, "Prunella", "Fitzgibbon")
    end

    it "hides the sent emails recipient" do
      log = capture_log { get "/api/v1/staff/sent_emails", params: { recipient: "olive@fake.com" } }

      expect_hidden(log, "olive@fake.com")
    end

    it "hides a bonus pass note, which may name a racer" do
      holder = FactoryBot.create(:user)
      race = FactoryBot.create(:race)

      grant = { bonus_pass: { race_id: race.id, count: 1, note: "Cornelius lost his card" } }

      log = capture_log { post "/api/v1/staff/users/#{holder.id}/bonus_passes", as: :json, params: grant }

      expect_hidden(log, "Cornelius")
    end
  end

  it "hides feedback text, which may name people" do
    team = FactoryBot.create(:team)
    api_login(team.user)

    feedback = { message: "Bartholomew could not pay", context: { team_id: team.id } }

    log = capture_log { post "/api/v1/feedback", as: :json, params: feedback }

    expect_hidden(log, "Bartholomew")
  end
end
