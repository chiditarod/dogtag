# Rake task to seed test data for integration tests
# Usage:
#   rails test_seeds:admin                     (create admin user only)
#   rails test_seeds:operator                  (create operator user only; the e2e staff login)
#   rails test_seeds:password_reset            (create user for password reset test)
#   rails test_seeds:account                   (racer with a known password, for the SPA account page)
#   rails test_seeds:past_racers               (captain with a 2025 team and an empty current team)
#   rails test_seeds:racer_details             (captain with a racer on the roster and one past racer at 7 years)
#   rails test_seeds:reminder                  (race closing in 23h with an unfinalized team)
#   rails test_seeds:buddy_picker              (captain's team, same-route question unanswered, plus two other teams in a race with questions; a second race with the captain's full, unanswered team)
#   rails test_seeds:show_when                 (captain's team in a race whose form has a showWhen field)
#   rails test_seeds:race_list_order           (open, full, registration-over and not-yet-open races; a captain with teams in two of them)
#   rails test_seeds:headliner                 (a pinned race opening in 75 seconds, a later upcoming race, a race to pin, an open race and an operator)
#   rails test_seeds:homepage_intro            (the soonest open race, 3 racers per team, for the /register intro)
#   rails test_seeds:theme                     (an open race and a racer account, for the light/dark theme menu)
#   rails test_seeds:staff_shell              (a racer and a refunder with a long first name, for the staff shell)
#   rails test_seeds:payments_admin            (a refunder and a race with 7 mock Cart Deposit payments, one refunded, plus 1 Registration payment)
#   rails test_seeds:payments_partial_failure (a refunder and three mock Cart Deposit payments, the second fails its first refund)
#   rails test_seeds:reopen_payment           (an operator, a refunder and four finalized teams with mock Cart Deposit payments, one already refunded)
#   rails test_seeds:team_captain             (captain's team with two racers and no team captain chosen)
#   rails test_seeds:full_race                (a full open race (one finalized team); an owner with an unfinished team that paid one mock fee of two and has two racers; a racer with no team)
#   rails test_seeds:captain_reminder         (an owner with two one-racer teams and no captain, plus an empty team, in an open race)
#   rails test_seeds:new_team_in_progress     (an owner with two unfinished teams in one open race, one in another and none in a third; the new-team page asks about them)
#   rails test_seeds:staff_races              (an operator, an admin and a refunder; a Busy race with a fee, a finalized team with a payment and an unfinalized team; an Empty race)
#   rails test_seeds:staff_requirements       (an operator, an admin and a refunder; an open race with a Registration Fee (two prices, one finalized paying team) and an unpaid Cart Deposit)
#   rails test_seeds:who_registered            (racer, operator and refunder; an open race with 2 finalized and 2 unfinalized teams, and a full race)
#   rails test_seeds:staff_users_emails       (an admin, an operator and a refunder; Ada, who owns Doge Sled with a payment and three team emails, plus a notice to her old address; a lookalike address's email; Zed, a deletable racer; one other team's reminder)
#   rails test_seeds:staff_team_panel         (an operator, a refunder and an owner; a closed race (inside final edits) with a 3-of-5 team, a payment and two emails, a buddy team with its own payment, and an open race with a 2-of-3 team and a $50 fee)
#   rails test_seeds:registration_pace        (an operator; an open race (limit 150) with 8 teams spread over ten days: 1 created in the last hour, 3 in the last day, 6 in the last week; 5 finalized (2 in the last day, 4 in the last week); 2 finalized newbie teams (one by staff override) and an unfinalized one; plus a closed race with 3 teams, 2 finalized)
#   rails test_seeds:legacy_redirects         (an owner with a one-racer team in an open race, a user with a fresh reset token and an admin; old racer and staff URLs)
#   rails test_seeds:bonus_pass               (an operator; a full open race and a closed race (inside final edits), one mock fee each; a latecomer with no team; a racer with an empty team in the closed race)
#   rails test_seeds:admin_delete_teams       (an admin and an operator; a race with an unpaid, a finalized and a paid team, and a race of three deletable teams (unpaid, refunded, refunded and reopened))
#   rails test_seeds:staff_cartographer_access (a cartographer owning an open team, an operator and an admin)
#   rails test_seeds:cleanup                   (clean up all test data)
#
# All tasks abort in production unless ALLOW_TEST_SEEDS_IN_PRODUCTION=true.

namespace :test_seeds do
  # Every task here creates fake data or (cleanup) deletes by name/email pattern,
  # so refuse to run in production unless explicitly allowed.
  desc "Abort when running in production (set ALLOW_TEST_SEEDS_IN_PRODUCTION=true to override)"
  task :guard do
    if Rails.env.production? && ENV["ALLOW_TEST_SEEDS_IN_PRODUCTION"] != "true"
      abort "test_seeds tasks create and delete data by pattern and are disabled in production. " \
            "Set ALLOW_TEST_SEEDS_IN_PRODUCTION=true to run them deliberately."
    end
  end

  desc "Create admin user only (static email)"
  task admin: [:guard, :environment] do
    puts "🌱 Creating admin user..."

    # Only create if doesn't exist
    admin = User.find_by(email: "test+admin@example.com")
    if admin
      puts "  Admin user already exists: #{admin.email}"
    else
      admin = User.create!(
        first_name: "Admin",
        last_name: "User",
        email: "test+admin@example.com",
        phone: "555-111-2222",
        password: "password123",
        password_confirmation: "password123",
        roles_mask: User.mask_for(:admin)
      )
      puts "  ✓ Admin user created: #{admin.email}"
    end
  end

  desc "Create operator user only (static email; the staff login for the registration e2e suite)"
  task operator: [:guard, :environment] do
    puts "🌱 Creating operator user..."

    operator = User.find_by(email: "test+operator@example.com")
    if operator
      puts "  Operator user already exists: #{operator.email}"
    else
      operator = User.create!(
        first_name: "Operator",
        last_name: "User",
        email: "test+operator@example.com",
        phone: "555-111-3333",
        password: "password123",
        password_confirmation: "password123",
        roles_mask: User.mask_for(:operator)
      )
      puts "  ✓ Operator user created: #{operator.email}"
    end
  end

  desc "Create cartographer user only (static email; the staff login for Cartographer live e2e specs)"
  task cartographer: [:guard, :environment] do
    puts "🌱 Creating cartographer user..."

    cartographer = User.find_by(email: "test+cartographer@example.com")
    if cartographer
      puts "  Cartographer user already exists: #{cartographer.email}"
    else
      cartographer = User.create!(
        first_name: "Cartographer",
        last_name: "User",
        email: "test+cartographer@example.com",
        phone: "555-111-4444",
        password: "password123",
        password_confirmation: "password123",
        roles_mask: User.mask_for(:cartographer)
      )
      puts "  ✓ Cartographer user created: #{cartographer.email}"
    end
  end

  desc "Create user for password reset test"
  task password_reset: [:guard, :environment] do
    require 'factory_bot_rails'
    require 'json'
    require 'securerandom'

    puts "🌱 Seeding password reset test..."

    # Generate unique ID for credentials file (must be passed from Playwright for concurrency)
    unique_id = ENV['TEST_UNIQUE_ID'] || SecureRandom.uuid
    credentials_file = Rails.root.join('tmp', "test_credentials_#{unique_id}.json")

    # Create user with known password
    user = FactoryBot.create(:user,
      first_name: "Reset",
      last_name: "TestUser",
      email: "reset-#{unique_id}@example.com",
      password: "oldpassword123",
      password_confirmation: "oldpassword123"
    )

    # Write credentials to unique temp file for Playwright tests
    credentials = {
      user_email: user.email,
      old_password: "oldpassword123",
      new_password: "newpassword456",
      user_id: user.id
    }
    File.write(credentials_file, credentials.to_json)

    puts "✅ Seeded!"
    puts "  User: #{user.email} / oldpassword123"
    puts "  Credentials file: #{credentials_file}"
  end

  desc "Create a racer with a known password for the SPA account page test"
  task account: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    credentials_file = Rails.root.join("tmp", "test_credentials_#{unique_id}.json")

    user = FactoryBot.create(:user,
      first_name: "Account",
      last_name: "TestUser",
      email: "account-#{unique_id}@example.com",
      password: "oldpassword123",
      password_confirmation: "oldpassword123")

    credentials = {
      user_email: user.email,
      password: "oldpassword123",
      new_password: "newpassword456",
      user_id: user.id
    }
    File.write(credentials_file, credentials.to_json)

    puts "Seeded account user #{user.email} / oldpassword123"
  end

  def write_test_credentials(unique_id, credentials)
    file = Rails.root.join("tmp", "test_credentials_#{unique_id}.json")
    File.write(file, credentials.to_json)
    puts "  Credentials file: #{file}"
  end

  desc "Captain with a 2025 team of three racers and an empty team in a current open race"
  task past_racers: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding past racers test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid

    captain = FactoryBot.create(:user,
      first_name: "Captain",
      last_name: "Past",
      email: "past-captain-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123"
    )

    past_race = FactoryBot.create(:race,
      name: "Race Past #{unique_id[0..7]}",
      people_per_team: 3,
      max_teams: 100
    )
    past_team = FactoryBot.create(:team, name: "Test Team Past #{unique_id[0..7]}", race: past_race, user: captain)
    racers = %w[Ada Grace Edsger].map.with_index do |first_name, index|
      FactoryBot.create(:person,
        team: past_team,
        first_name: first_name,
        last_name: "Racer",
        email: "past-racer#{index + 1}-#{unique_id}@example.com",
        phone: "312-555-010#{index}",
        experience: 2
      )
    end
    # Racers can only be added while a race is open, so move it into 2025 afterwards.
    past_race.update_columns(
      registration_open: Time.zone.local(2025, 1, 1),
      registration_close: Time.zone.local(2025, 2, 1),
      final_edits_close: Time.zone.local(2025, 2, 15),
      race_datetime: Time.zone.local(2025, 3, 1)
    )

    race = FactoryBot.create(:race,
      name: "Race #{unique_id[0..7]}",
      people_per_team: 3,
      max_teams: 100
    )
    team = FactoryBot.create(:team, name: "Test Team Current #{unique_id[0..7]}", race: race, user: captain)

    write_test_credentials(unique_id,
      captain_email: captain.email,
      captain_password: "password123",
      race_id: race.id,
      race_name: race.name,
      team_id: team.id,
      team_name: team.name,
      past_racers: racers.map { |r| { first_name: r.first_name, last_name: r.last_name, email: r.email, phone: r.phone } }
    )
    puts "✅ Seeded captain #{captain.email} with #{racers.size} past racers"
  end

  desc "Captain with one racer already on the roster and one past racer who last raced at 7 years"
  task racer_details: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding racer details test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid

    captain = FactoryBot.create(:user,
      first_name: "Captain",
      last_name: "Details",
      email: "details-captain-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123"
    )

    past_race = FactoryBot.create(:race, name: "Race Details Past #{unique_id[0..7]}", people_per_team: 4, max_teams: 100)
    past_team = FactoryBot.create(:team, name: "Test Team Details Past #{unique_id[0..7]}", race: past_race, user: captain)
    veteran = FactoryBot.create(:person,
      team: past_team,
      first_name: "Ada",
      last_name: "Veteran",
      email: "details-veteran-#{unique_id}@example.com",
      phone: "312-555-0100",
      experience: 7
    )
    # Racers can only be added while a race is open, so move it into 2025 afterwards.
    past_race.update_columns(
      registration_open: Time.zone.local(2025, 1, 1),
      registration_close: Time.zone.local(2025, 2, 1),
      final_edits_close: Time.zone.local(2025, 2, 15),
      race_datetime: Time.zone.local(2025, 3, 1)
    )

    race = FactoryBot.create(:race, name: "Race Details #{unique_id[0..7]}", people_per_team: 4, max_teams: 100)
    team = FactoryBot.create(:team, name: "Test Team Details #{unique_id[0..7]}", race: race, user: captain)
    existing = FactoryBot.create(:person,
      team: team,
      first_name: "Bo",
      last_name: "Roster",
      email: "details-roster-#{unique_id}@example.com",
      phone: "312-555-0101",
      experience: 1
    )

    write_test_credentials(unique_id,
      captain_email: captain.email,
      captain_password: "password123",
      team_id: team.id,
      team_name: team.name,
      roster_email: existing.email,
      new_email: "details-new-#{unique_id}@example.com",
      veteran_email: veteran.email
    )
    puts "✅ Seeded captain #{captain.email}"
  end

  desc "Captain's team with answered questions, plus a finalized and an unfinalized team in the same open race"
  task buddy_picker: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding team picker test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    answers = File.read(Rails.root.join("spec", "fixtures", "files", "valid_team_jsonform.json"))

    race = FactoryBot.create(:race_with_jsonform,
      name: "Race Picker #{unique_id[0..7]}",
      people_per_team: 2,
      max_teams: 100
    )

    captain = FactoryBot.create(:user,
      first_name: "Captain",
      last_name: "Picker",
      email: "picker-captain-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123"
    )
    # Answers saved but the same-route question left unanswered, like a team from before it existed.
    team = FactoryBot.create(:team, name: "Test Team Picker #{unique_id[0..7]}", race: race, user: captain,
                             jsonform: answers, collaborating: nil)

    # Names chosen so byte order (uppercase first) differs from case-insensitive order.
    other_teams = [["Banana Crew", true], ["apple cart", false]].map.with_index do |(name, finalized), index|
      owner = FactoryBot.create(:user, email: "picker-owner#{index + 1}-#{unique_id}@example.com")
      other = FactoryBot.create(:team, name: name, race: race, user: owner, jsonform: answers)
      if finalized
        FactoryBot.create_list(:person, race.people_per_team, team: other)
        # Not Team#finalize: that enqueues TeamFinalizer (email, Classy) into the shared Redis.
        other.update_columns(finalized: true, notified_at: Time.zone.now, assigned_team_number: 1)
      end
      other
    end

    # No answers saved, but a full roster and a captain: only the answers stand between it and
    # finalizing, so a same-route autosave that counted as answering would finalize it. Its own
    # race keeps it out of the first team's picker.
    fresh_race = FactoryBot.create(:race_with_jsonform,
      name: "Race Picker New #{unique_id[0..7]}",
      people_per_team: 2,
      max_teams: 100
    )
    fresh = FactoryBot.create(:team, name: "Test Team Picker New #{unique_id[0..7]}", race: fresh_race,
                              user: captain, jsonform: nil, collaborating: nil)
    FactoryBot.create(:person, team: fresh, email: captain.email)
    FactoryBot.create_list(:person, fresh_race.people_per_team - 1, team: fresh)
    abort "fresh team has no captain" unless fresh.reload.captain_id

    write_test_credentials(unique_id,
      captain_email: captain.email,
      captain_password: "password123",
      race_name: race.name,
      team_id: team.id,
      team_name: team.name,
      fresh_team_id: fresh.id,
      fresh_team_name: fresh.name,
      teams: other_teams.map { |t| { name: t.name, finalized: !!t.finalized } }
    )
    puts "✅ Seeded captain #{captain.email} with #{other_teams.size} other teams in #{race.name}"
  end

  desc "Captain's team in a race whose form hides fire-details unless flame-effects is Yes (showWhen)"
  task show_when: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding showWhen test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    answers = JSON.parse(File.read(Rails.root.join("spec", "fixtures", "files", "valid_team_jsonform.json")))
    answers["flame-effects"] = "No"

    # The standard form plus an optional fire-details textarea right after flame-effects.
    jsonform = JSON.parse(File.read(Rails.root.join("spec", "fixtures", "files", "valid_jsonform.json")))
    jsonform["schema"]["properties"]["fire-details"] = { "type" => "string", "title" => "Details about your fire effects" }
    add_fire_details = lambda do |items|
      items.flat_map do |item|
        if item == "flame-effects"
          [item, { "key" => "fire-details", "type" => "textarea", "showWhen" => { "flame-effects" => "Yes" } }]
        elsif item.is_a?(Hash) && item["items"].is_a?(Array)
          [item.merge("items" => add_fire_details.call(item["items"]))]
        else
          [item]
        end
      end
    end
    jsonform["form"] = add_fire_details.call(jsonform["form"])

    race = FactoryBot.create(:race_with_jsonform,
      name: "Race ShowWhen #{unique_id[0..7]}",
      people_per_team: 2,
      max_teams: 100,
      json_data: JSON.generate(jsonform)
    )
    captain = FactoryBot.create(:user,
      first_name: "Captain",
      last_name: "ShowWhen",
      email: "showwhen-captain-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123"
    )
    team = FactoryBot.create(:team, name: "Test Team ShowWhen #{unique_id[0..7]}", race: race, user: captain, jsonform: JSON.generate(answers),
                                collaborating: false)

    write_test_credentials(unique_id,
      captain_email: captain.email,
      captain_password: "password123",
      race_name: race.name,
      team_id: team.id,
      team_name: team.name
    )
    puts "✅ Seeded captain #{captain.email} with #{team.name} in #{race.name}"
  end

  desc "A racer and a refunder with no teams (staff shell)"
  task staff_shell: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding staff shell test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid

    racer = FactoryBot.create(:user,
      first_name: "Racer",
      last_name: "Shell",
      email: "staff-shell-racer-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123"
    )
    # A 16-character first name: the 320px header check needs a long one.
    refunder = FactoryBot.create(:user,
      first_name: "Maximilienne-Ann",
      last_name: "Shell",
      email: "staff-shell-refunder-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123",
      roles: [:refunder]
    )

    write_test_credentials(unique_id,
      racer_email: racer.email,
      refunder_email: refunder.email,
      password: "password123"
    )
    puts "✅ Seeded racer #{racer.email} and refunder #{refunder.email}"
  end

  desc "A refunder and a race with seven mock Cart Deposit payments (one refunded) and one Registration payment (payments admin)"
  task payments_admin: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding payments admin test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    short = unique_id[0..7]

    refunder = FactoryBot.create(:user,
      first_name: "Refunder",
      last_name: "Payments",
      email: "payments-refunder-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123",
      roles: [:refunder]
    )

    # Registration is open and the race is years out, so it is usually the page's default race (the newest
    # open race). Other seeded open races can change that, so the spec still picks it from the Race select.
    race = FactoryBot.create(:race, name: "Race Payments #{short}", race_datetime: 5.years.from_now)
    deposit = MockPaymentRequirement.create!(name: "Cart Deposit", race: race)
    Tier.create!(requirement: deposit, price: 5000, begin_at: 10.days.ago)
    registration = MockPaymentRequirement.create!(name: "Registration", race: race)
    Tier.create!(requirement: registration, price: 2500, begin_at: 10.days.ago)

    owners = (1..7).map do |n|
      owner = FactoryBot.create(:user,
        first_name: "Owner#{n}",
        last_name: "Payments",
        email: "payments-owner-#{n}-#{unique_id}@example.com",
        password: "password123",
        password_confirmation: "password123"
      )
      team = FactoryBot.create(:team, name: "Test Team Payments #{n} #{short}", race: race, user: owner)
      CompletedRequirement.create!(
        team: team, requirement: deposit, user: owner,
        charge_id: "mock_ch_#{short}_#{n}", amount_cents: 5000,
        metadata: { "charge_id" => "mock_ch_#{short}_#{n}", "amount" => 5000 }
      )
      owner
    end

    first_team = Team.find_by!(name: "Test Team Payments 1 #{short}")
    CompletedRequirement.create!(
      team: first_team, requirement: registration, user: owners.first,
      charge_id: "mock_ch_#{short}_reg", amount_cents: 2500,
      metadata: { "charge_id" => "mock_ch_#{short}_reg", "amount" => 2500 }
    )

    refunded_team = Team.find_by!(name: "Test Team Payments 7 #{short}")
    refunded_team.completed_requirements.find_by!(requirement: deposit).update!(
      refunded_at: 3.days.ago, refunded_by: refunder, stripe_refund_id: "re_mock_#{short}"
    )

    write_test_credentials(unique_id,
      refunder_email: refunder.email,
      password: "password123",
      race_id: race.id,
      race_name: race.name,
      owner_emails: owners.map(&:email),
      team_ids: (1..7).map { |n| Team.find_by!(name: "Test Team Payments #{n} #{short}").id }
    )
    puts "✅ Seeded #{race.name} (ID: #{race.id}) with 7 Cart Deposit payments and refunder #{refunder.email}"
  end

  desc "A refunder and three mock Cart Deposit payments; the second fails its first refund attempt and succeeds on retry (non-production hook)"
  task payments_partial_failure: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding payments partial failure test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    short = unique_id[0..7]

    refunder = FactoryBot.create(:user,
      first_name: "Refunder",
      last_name: "Failures",
      email: "payments-failure-refunder-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123",
      roles: [:refunder]
    )

    race = FactoryBot.create(:race, name: "Race Failures #{short}", race_datetime: 5.years.from_now)
    deposit = MockPaymentRequirement.create!(name: "Cart Deposit", race: race)
    Tier.create!(requirement: deposit, price: 5000, begin_at: 10.days.ago)

    owners = (1..3).map do |n|
      owner = FactoryBot.create(:user,
        first_name: "Owner#{n}",
        last_name: "Failures",
        email: "payments-failure-owner-#{n}-#{unique_id}@example.com",
        password: "password123",
        password_confirmation: "password123"
      )
      team = FactoryBot.create(:team, name: "Test Team Failures #{n} #{short}", race: race, user: owner)
      # Payment 2 trips Payments::RefundCharge::FAIL_ONCE_PREFIX: its first refund fails, the retry succeeds.
      charge_id = n == 2 ? "mock_fail_once_#{short}" : "mock_ch_#{short}_#{n}"
      CompletedRequirement.create!(
        team: team, requirement: deposit, user: owner,
        charge_id: charge_id, amount_cents: 5000,
        metadata: { "charge_id" => charge_id, "amount" => 5000 }
      )
      owner
    end

    write_test_credentials(unique_id,
      refunder_email: refunder.email,
      password: "password123",
      race_id: race.id,
      race_name: race.name,
      owner_emails: owners.map(&:email),
      team_ids: (1..3).map { |n| Team.find_by!(name: "Test Team Failures #{n} #{short}").id }
    )
    puts "✅ Seeded #{race.name} (ID: #{race.id}) with 3 Cart Deposit payments (the second fails once)"
  end

  desc "An operator, a refunder and four finalized teams with a paid mock Cart Deposit each; the third is already refunded (reopen payment)"
  task reopen_payment: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding reopen payment test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    short = unique_id[0..7]

    operator = FactoryBot.create(:user,
      first_name: "Opal",
      last_name: "Operator",
      email: "reopen-operator-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123",
      roles: [:operator]
    )
    refunder = FactoryBot.create(:user,
      first_name: "Rae",
      last_name: "Refunder",
      email: "reopen-refunder-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123",
      roles: [:refunder]
    )

    race = FactoryBot.create(:race, name: "Race Reopen #{short}", race_datetime: 5.years.from_now,
                                    people_per_team: 2, max_teams: 100)
    deposit = MockPaymentRequirement.create!(name: "Cart Deposit", race: race)
    Tier.create!(requirement: deposit, price: 5000, begin_at: 10.days.ago)

    owners = (1..4).map do |n|
      owner = FactoryBot.create(:user,
        first_name: "Owner#{n}",
        last_name: "Reopen",
        email: "reopen-owner-#{n}-#{unique_id}@example.com",
        password: "password123",
        password_confirmation: "password123"
      )
      team = FactoryBot.create(:team, :with_enough_people, name: "Test Team Reopen #{n} #{short}", race: race, user: owner)
      # Through Requirement#complete, like a real payment, so a full team is finalized by it.
      charge_id = "mock_ch_#{short}_#{n}"
      deposit.complete(team.id, owner, { "charge_id" => charge_id, "amount" => 5000 }) || raise("payment #{n} not saved")
      owner
    end

    refunded_team = Team.find_by!(name: "Test Team Reopen 3 #{short}")
    refunded_team.completed_requirements.find_by!(requirement: deposit).update!(
      refunded_at: 2.days.ago, refunded_by: refunder, stripe_refund_id: "re_mock_#{short}"
    )

    write_test_credentials(unique_id,
      operator_email: operator.email,
      refunder_email: refunder.email,
      password: "password123",
      race_id: race.id,
      race_name: race.name,
      short: short,
      owner_emails: owners.map(&:email),
      team_ids: (1..4).map { |n| Team.find_by!(name: "Test Team Reopen #{n} #{short}").id }
    )
    puts "✅ Seeded #{race.name} (ID: #{race.id}) with 4 Cart Deposit payments, operator #{operator.email} and refunder #{refunder.email}"
  end

  desc "Four races in each registration state (race dates run opposite to the list order) and a captain with a team in the open and the closed race"
  task race_list_order: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding race list order test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    short = unique_id[0..7]

    captain = FactoryBot.create(:user,
      first_name: "Captain",
      last_name: "RaceList",
      email: "race-list-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123"
    )

    # Race dates run opposite to the expected list order, so date order alone cannot pass.
    open_race = FactoryBot.create(:race, name: "Race #{short} Open", people_per_team: 2, max_teams: 100,
      race_datetime: 8.weeks.from_now)
    open_team = FactoryBot.create(:team, name: "Test Team Open #{short}", race: open_race, user: captain)

    full_race = FactoryBot.create(:race, name: "Race #{short} Full", people_per_team: 2, max_teams: 1,
      race_datetime: 6.weeks.from_now)
    filler = FactoryBot.create(:user, email: "race-list-filler-#{unique_id}@example.com")
    filler_team = FactoryBot.create(:team, name: "Test Team Filler #{short}", race: full_race, user: filler)
    FactoryBot.create_list(:person, full_race.people_per_team, team: filler_team)
    # Not Team#finalize: that enqueues TeamFinalizer (email, Classy) into the shared Redis.
    filler_team.update_columns(finalized: true, notified_at: Time.zone.now, assigned_team_number: 1)

    closed_race = FactoryBot.create(:race, name: "Race #{short} Closed", people_per_team: 2, max_teams: 100,
      race_datetime: 5.weeks.from_now)
    closed_team = FactoryBot.create(:team, name: "Test Team Closed #{short}", race: closed_race, user: captain)
    # Teams can only be created while a race is open, so close registration afterwards.
    closed_race.update_columns(
      registration_open: 3.weeks.ago,
      registration_close: 1.day.ago,
      final_edits_close: 1.week.from_now
    )

    not_yet_open_race = FactoryBot.create(:race, name: "Race #{short} Not Yet Open", people_per_team: 2, max_teams: 100,
      registration_open: 1.week.from_now, registration_close: 2.weeks.from_now,
      final_edits_close: 3.weeks.from_now, race_datetime: 4.weeks.from_now)

    write_test_credentials(unique_id,
      short_id: short,
      captain_email: captain.email,
      captain_password: "password123",
      race_names: {
        open: open_race.name,
        full: full_race.name,
        closed: closed_race.name,
        not_yet_open: not_yet_open_race.name
      },
      open_team_name: open_team.name,
      closed_team_name: closed_team.name
    )
    puts "✅ Seeded four races for #{short} and captain #{captain.email}"
  end

  desc "A pinned race opening in 45 seconds, another upcoming race, an open race, a race to pin and an operator"
  task headliner: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding headliner test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    short = unique_id[0..7]

    # Only one race can be the headliner. Unpin a test race a crashed run left pinned; a real race
    # that is pinned is left alone, so creating the headliner below fails loudly instead.
    Race.where(featured: true).where("name LIKE ?", "Race %").update_all(featured: false)

    operator = FactoryBot.create(:user,
      first_name: "Operator",
      last_name: "Headliner",
      email: "headliner-operator-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123",
      roles: [:operator]
    )

    upcoming = lambda do |name, opens_at, **attrs|
      FactoryBot.create(:race, name: "Race #{short} #{name}", people_per_team: 2, max_teams: 100,
        registration_open: opens_at, registration_close: opens_at + 2.weeks,
        final_edits_close: opens_at + 3.weeks, race_datetime: opens_at + 4.weeks, **attrs)
    end

    # The short opening time lets the spec watch the page flip from the countdown to the race list.
    # A long name, so the spec can check the title stays clear of the logo.
    # 75 seconds leaves the spec's first two tests room on a slow runner before the hero goes away.
    headliner = upcoming.call("Headliner Hancock Holdup Special Edition", 75.seconds.from_now, featured: true)
    later = upcoming.call("Later", 1.week.from_now)
    second = upcoming.call("Second Pick", 2.weeks.from_now)
    open_race = FactoryBot.create(:race, name: "Race #{short} Open", people_per_team: 2, max_teams: 100,
      race_datetime: 8.weeks.from_now)

    write_test_credentials(unique_id,
      short_id: short,
      operator_email: operator.email,
      password: "password123",
      headliner_name: headliner.name,
      later_name: later.name,
      second_name: second.name,
      second_id: second.id,
      open_name: open_race.name
    )
    puts "✅ Seeded headliner #{headliner.name} (opens in 75 seconds) for #{short}"
  end

  desc "The soonest open race (3 racers per team), for the /register intro"
  task homepage_intro: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding homepage intro test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid

    # One day out, so it is the first open race in the list (N comes from it).
    race = FactoryBot.create(:race, name: "Race Intro #{unique_id[0..7]}", people_per_team: 3, max_teams: 100,
      registration_close: 20.hours.from_now, final_edits_close: 22.hours.from_now, race_datetime: 1.day.from_now)

    write_test_credentials(unique_id, race_name: race.name)
    puts "✅ Seeded #{race.name}"
  end

  desc "An open race and a racer account for the light/dark theme menu"
  task theme: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding theme test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid

    race = FactoryBot.create(:race, name: "Race Theme #{unique_id[0..7]}", max_teams: 100)
    # A long first name so the 320px header wraps the user menu under the theme button.
    user = FactoryBot.create(:user,
      first_name: "Bartholomew",
      last_name: "Theme",
      email: "theme-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123"
    )

    write_test_credentials(unique_id, race_name: race.name, email: user.email, password: "password123")
    puts "✅ Seeded #{race.name}"
  end

  desc "Captain's unfinalized team with two racers (neither is the account holder) and no team captain"
  task team_captain: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding team captain test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid

    # Three slots with two racers, so the team stays unfinalized while the captain is chosen.
    race = FactoryBot.create(:race, name: "Race Captain #{unique_id[0..7]}", people_per_team: 3, max_teams: 100)
    owner = FactoryBot.create(:user,
      first_name: "Owner",
      last_name: "Account",
      email: "captain-owner-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123"
    )
    team = FactoryBot.create(:team, name: "Test Team Captain #{unique_id[0..7]}", race: race, user: owner)
    racers = [["Ada", "Racer"], ["Bo", "Pilot"]].map.with_index do |(first, last), index|
      FactoryBot.create(:person, team: team, first_name: first, last_name: last,
                                 email: "captain-racer#{index + 1}-#{unique_id}@example.com")
    end

    write_test_credentials(unique_id,
      captain_email: owner.email,
      captain_password: "password123",
      race_name: race.name,
      team_id: team.id,
      team_name: team.name,
      racers: racers.map { |r| { id: r.id, name: "#{r.first_name} #{r.last_name}" } }
    )
    puts "✅ Seeded #{owner.email} with a team of #{racers.size} racers and no captain in #{race.name}"
  end

  desc "A full open race, an owner's unfinished team with one of two fees paid, and a racer with no team (full means closed)"
  task full_race: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding full race test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    short = unique_id[0..7]

    # The race is open when the owner's team and racers are created, then the finalized team fills it.
    race = FactoryBot.create(:race, name: "Race #{short} Full", people_per_team: 3, max_teams: 1)
    deposit = MockPaymentRequirement.create!(name: "Cart Deposit", race: race)
    Tier.create!(requirement: deposit, price: 5000, begin_at: 10.days.ago)
    registration = MockPaymentRequirement.create!(name: "Registration", race: race)
    Tier.create!(requirement: registration, price: 7500, begin_at: 10.days.ago)

    owner = FactoryBot.create(:user,
      first_name: "Owner",
      last_name: "FullRace",
      email: "full-race-owner-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123"
    )
    team = FactoryBot.create(:team, name: "Test Team Full Race #{short}", race: race, user: owner)
    # The racers' emails differ from the owner's, so neither becomes captain on create.
    racers = [["Ada", "Racer"], ["Bo", "Pilot"]].map.with_index do |(first, last), index|
      FactoryBot.create(:person, team: team, first_name: first, last_name: last,
                                 email: "full-race-racer#{index + 1}-#{unique_id}@example.com")
    end
    team.update_columns(captain_id: racers.first.id)
    deposit.complete(team.id, owner, { "charge_id" => "mock_ch_#{short}_full", "amount" => 5000 }) || raise("payment not saved")

    filler = FactoryBot.create(:user, email: "full-race-filler-#{unique_id}@example.com")
    filler_team = FactoryBot.create(:team, name: "Test Team Full Race Filler #{short}", race: race, user: filler)
    FactoryBot.create_list(:person, race.people_per_team, team: filler_team)
    # Not Team#finalize: that enqueues TeamFinalizer (email, Classy) into the shared Redis.
    filler_team.update_columns(finalized: true, notified_at: Time.zone.now, assigned_team_number: 1)

    visitor = FactoryBot.create(:user,
      first_name: "Visitor",
      last_name: "FullRace",
      email: "full-race-visitor-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123"
    )

    write_test_credentials(unique_id,
      race_id: race.id,
      race_name: race.name,
      owner_email: owner.email,
      visitor_email: visitor.email,
      password: "password123",
      team_id: team.id,
      team_name: team.name,
      racers: racers.map { |r| { id: r.id, name: "#{r.first_name} #{r.last_name}" } }
    )
    puts "✅ Seeded #{race.name} (ID: #{race.id}) with #{team.name} and a visitor with no team"
  end

  desc "An operator, a full open race and a closed race, one mock fee each, a latecomer with no team and a racer with an empty team in the closed race (Super Bonus Pass)"
  task bonus_pass: [:guard, :environment] do
    require "factory_bot_rails"
    require "securerandom"

    puts "🌱 Seeding Super Bonus Pass test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    short = unique_id[0..7]
    password = "password123"

    operator = FactoryBot.create(:operator_user,
      first_name: "Operator",
      last_name: "Pass#{short}",
      email: "bonus-pass-operator-#{unique_id}@example.com",
      password: password,
      password_confirmation: password)
    latecomer = FactoryBot.create(:user,
      first_name: "Late#{short}",
      last_name: "Comer",
      email: "bonus-pass-latecomer-#{unique_id}@example.com",
      password: password,
      password_confirmation: password)
    racer = FactoryBot.create(:user,
      first_name: "Closed#{short}",
      last_name: "Racer",
      email: "bonus-pass-racer-#{unique_id}@example.com",
      password: password,
      password_confirmation: password)

    # Both races are open while the people and teams are created; dates move afterwards.
    full_race = FactoryBot.create(:race, name: "Race #{short} Pass Full", people_per_team: 2, max_teams: 1)
    closed_race = FactoryBot.create(:race, name: "Race #{short} Pass Closed", people_per_team: 2, max_teams: 5)
    [full_race, closed_race].each do |race|
      fee = MockPaymentRequirement.create!(name: "Cart Deposit", race: race)
      Tier.create!(requirement: fee, price: 5000, begin_at: 10.days.ago)
    end

    filler = FactoryBot.create(:user, email: "bonus-pass-filler-#{unique_id}@example.com")
    filler_team = FactoryBot.create(:team, name: "Test Team Pass Filler #{short}", race: full_race, user: filler)
    FactoryBot.create_list(:person, full_race.people_per_team, team: filler_team)
    # Not Team#finalize: that enqueues TeamFinalizer (email, Classy) into the shared Redis.
    filler_team.update_columns(finalized: true, notified_at: Time.zone.now, assigned_team_number: 1)

    closed_team = FactoryBot.create(:team, name: "Test Team Pass Closed #{short}", race: closed_race, user: racer)
    closed_race.update_columns(registration_close: 2.days.ago, final_edits_close: 5.days.from_now, race_datetime: 3.weeks.from_now)

    write_test_credentials(unique_id,
      short: short,
      password: password,
      operator_email: operator.email,
      latecomer_email: latecomer.email,
      latecomer_id: latecomer.id,
      latecomer_name: "#{latecomer.first_name} #{latecomer.last_name}",
      racer_email: racer.email,
      racer_id: racer.id,
      racer_name: "#{racer.first_name} #{racer.last_name}",
      full_race_id: full_race.id,
      full_race_name: full_race.name,
      closed_race_id: closed_race.id,
      closed_race_name: closed_race.name,
      closed_team_id: closed_team.id
    )
    puts "✅ Seeded #{full_race.name} (full) and #{closed_race.name} (closed) with an operator, a latecomer and a racer"
  end

  desc "An owner with two captainless one-racer teams and an empty team in an open race (captain reminder banner)"
  task captain_reminder: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding captain reminder test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    short = unique_id[0..7]

    race = FactoryBot.create(:race, name: "Race Captain Reminder #{short}", people_per_team: 3, max_teams: 100)
    owner = FactoryBot.create(:user,
      first_name: "Owner",
      last_name: "Reminder",
      email: "captain-reminder-owner-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123"
    )
    # The racers' emails differ from the owner's, so neither becomes captain on create.
    pick = FactoryBot.create(:team, name: "Test Team Reminder Pick #{short}", race: race, user: owner)
    picked = FactoryBot.create(:person, team: pick, first_name: "Ada", last_name: "Racer",
                                        email: "captain-reminder-racer1-#{unique_id}@example.com")
    tip = FactoryBot.create(:team, name: "Test Team Reminder Tip #{short}", race: race, user: owner)
    FactoryBot.create(:person, team: tip, first_name: "Bo", last_name: "Pilot",
                               email: "captain-reminder-racer2-#{unique_id}@example.com")
    empty = FactoryBot.create(:team, name: "Test Team Reminder Empty #{short}", race: race, user: owner)

    write_test_credentials(unique_id,
      owner_email: owner.email,
      owner_password: "password123",
      pick_team_id: pick.id,
      pick_racer_name: "#{picked.first_name} #{picked.last_name}",
      tip_team_id: tip.id,
      empty_team_id: empty.id
    )
    puts "✅ Seeded #{owner.email} with #{pick.name}, #{tip.name} and #{empty.name} in #{race.name}"
  end

  desc "An owner with two unfinished teams in one open race and one in a second open race (in-progress teams dialog)"
  task new_team_in_progress: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding in-progress teams dialog test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    short = unique_id[0..7]

    race = FactoryBot.create(:race, name: "Race In Progress #{short}", people_per_team: 3, max_teams: 100)
    other_race = FactoryBot.create(:race, name: "Race In Progress Other #{short}", people_per_team: 3, max_teams: 100)
    # No team here yet: creating the first one must not flash the dialog.
    empty_race = FactoryBot.create(:race, name: "Race In Progress Empty #{short}", people_per_team: 3, max_teams: 100)
    owner = FactoryBot.create(:user,
      first_name: "Owner",
      last_name: "InProgress",
      email: "in-progress-owner-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123"
    )
    first = FactoryBot.create(:team, name: "Test Team In Progress A #{short}", race: race, user: owner)
    second = FactoryBot.create(:team, name: "Test Team In Progress B #{short}", race: race, user: owner)
    elsewhere = FactoryBot.create(:team, name: "Test Team In Progress C #{short}", race: other_race, user: owner)

    write_test_credentials(unique_id,
      owner_email: owner.email,
      owner_password: "password123",
      race_id: race.id,
      other_race_id: other_race.id,
      empty_race_id: empty_race.id,
      team_names: [first.name, second.name],
      team_ids: [first.id, second.id],
      other_team_name: elsewhere.name
    )
    puts "✅ Seeded #{owner.email} with #{first.name} and #{second.name} in #{race.name}, and #{elsewhere.name} in #{other_race.name}"
  end

  desc "An owner with a team of one racer, a user with a fresh reset token and an admin (legacy redirects)"
  task legacy_redirects: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding legacy redirects test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    short = unique_id[0..7]

    race = FactoryBot.create(:race, name: "Race Redirects #{short}", people_per_team: 3, max_teams: 100)
    owner = FactoryBot.create(:user,
      first_name: "Owner",
      last_name: "Redirects",
      email: "redirects-owner-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123"
    )
    team = FactoryBot.create(:team, name: "Test Team Redirects #{short}", race: race, user: owner)
    FactoryBot.create(:person, team: team, first_name: "Ada", last_name: "Racer",
                               email: "redirects-racer-#{unique_id}@example.com")

    resetter = FactoryBot.create(:user,
      first_name: "Reset",
      last_name: "Redirects",
      email: "redirects-reset-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123"
    )
    resetter.reset_perishable_token!

    admin = FactoryBot.create(:user,
      first_name: "Admin",
      last_name: "Redirects",
      email: "redirects-admin-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123",
      roles: [:admin]
    )

    write_test_credentials(unique_id,
      captain_email: owner.email,
      captain_password: "password123",
      team_id: team.id,
      team_name: team.name,
      race_id: race.id,
      race_name: race.name,
      reset_token: resetter.perishable_token,
      admin_email: admin.email,
      admin_password: "password123",
      short: short
    )
    puts "✅ Seeded #{owner.email} with #{team.name}, a reset token for #{resetter.email} and admin #{admin.email}"
  end

  desc "Race closing in 23 hours with an unfinalized team (due a closing-day reminder)"
  task reminder: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding registration reminder test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid

    captain = FactoryBot.create(:user,
      first_name: "Captain",
      last_name: "Reminder",
      email: "reminder-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123"
    )
    race = FactoryBot.create(:race,
      name: "Race #{unique_id[0..7]}",
      people_per_team: 2,
      max_teams: 100,
      registration_open: 1.week.ago,
      registration_close: 23.hours.from_now,
      final_edits_close: 3.days.from_now,
      race_datetime: 2.weeks.from_now
    )
    team = FactoryBot.create(:team, name: "Test Team Reminder #{unique_id[0..7]}", race: race, user: captain)

    write_test_credentials(unique_id,
      captain_email: captain.email,
      race_id: race.id,
      race_name: race.name,
      team_id: team.id,
      team_name: team.name
    )
    puts "✅ Seeded unfinalized team #{team.name} (ID: #{team.id}) in race closing in 23h"
  end

  desc "An operator, an admin and a refunder; a Busy race (fee, finalized team with a payment, unfinalized team) and an Empty race (staff races)"
  task staff_races: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding staff races test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    short = unique_id[0..7]

    staff = lambda do |role|
      FactoryBot.create(:user,
        first_name: role.to_s.capitalize,
        last_name: "Races",
        email: "staff-races-#{role}-#{unique_id}@example.com",
        password: "password123",
        password_confirmation: "password123",
        roles: [role]
      )
    end
    operator = staff.call(:operator)
    admin = staff.call(:admin)
    refunder = staff.call(:refunder)

    # Open now, years out, so both races list as open and the overview has dates to show.
    busy = FactoryBot.create(:race, name: "Race Staff #{short} Busy", race_datetime: 5.years.from_now,
      registration_open: 3.weeks.ago, registration_close: 4.years.from_now, final_edits_close: 4.years.from_now + 1.week,
      max_teams: 50, people_per_team: 2)
    FactoryBot.create(:race, name: "Race Staff #{short} Empty", race_datetime: 5.years.from_now,
      registration_close: 4.years.from_now, final_edits_close: 4.years.from_now + 1.week)

    owner = FactoryBot.create(:user,
      first_name: "Owner",
      last_name: "Races",
      email: "staff-races-owner-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123"
    )
    # Finalize before the fee exists (it would otherwise need paying first), then record the payment.
    finalized = FactoryBot.create(:finalized_team, name: "Test Team Races Done #{short}", race: busy, user: owner)
    fee = MockPaymentRequirement.create!(name: "Cart Deposit", race: busy)
    Tier.create!(requirement: fee, price: 5000, begin_at: 4.weeks.ago)
    CompletedRequirement.create!(
      team: finalized, requirement: fee, user: owner,
      charge_id: "mock_ch_#{short}_races", amount_cents: 5000,
      metadata: { "charge_id" => "mock_ch_#{short}_races", "amount" => 5000 }
    )
    FactoryBot.create(:team, name: "Test Team Races Pending #{short}", race: busy, user: owner)

    write_test_credentials(unique_id,
      operator_email: operator.email,
      admin_email: admin.email,
      refunder_email: refunder.email,
      password: "password123",
      busy_name: busy.name,
      busy_id: busy.id,
      empty_name: "Race Staff #{short} Empty",
      new_name: "Race Staff #{short} New"
    )
    puts "✅ Seeded #{busy.name} (ID: #{busy.id}) and Race Staff #{short} Empty"
  end

  desc "An operator, an admin and a refunder; a race with a paid Registration Fee (two prices) and an unpaid Cart Deposit (staff fees)"
  task staff_requirements: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding staff requirements test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    short = unique_id[0..7]

    staff = lambda do |role|
      FactoryBot.create(:user,
        first_name: role.to_s.capitalize,
        last_name: "Fees",
        email: "staff-fees-#{role}-#{unique_id}@example.com",
        password: "password123",
        password_confirmation: "password123",
        roles: [role]
      )
    end
    operator = staff.call(:operator)
    admin = staff.call(:admin)
    refunder = staff.call(:refunder)

    # Open now (America/Chicago, the column default), years out, so the add-fee form's Starts is prefilled with a past time.
    race = FactoryBot.create(:race, name: "Race Fees #{short}", race_datetime: 5.years.from_now,
      registration_open: 3.weeks.ago, registration_close: 4.years.from_now, final_edits_close: 4.years.from_now + 1.week,
      max_teams: 50, people_per_team: 2)

    owner = FactoryBot.create(:user,
      first_name: "Owner",
      last_name: "Fees",
      email: "staff-fees-owner-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123"
    )
    # Finalize before the fee exists (it would otherwise need paying first), then record the payment.
    team = FactoryBot.create(:finalized_team, name: "Test Team Fees #{short}", race: race, user: owner)

    # $100 from a day before registration opened, $120 from two weeks out.
    registration = MockPaymentRequirement.create!(name: "Registration Fee", race: race)
    Tier.create!(requirement: registration, price: 10_000, begin_at: race.registration_open - 1.day)
    Tier.create!(requirement: registration, price: 12_000, begin_at: 2.weeks.from_now)
    CompletedRequirement.create!(
      team: team, requirement: registration, user: owner,
      charge_id: "mock_ch_#{short}_fees", amount_cents: 10_000,
      metadata: { "charge_id" => "mock_ch_#{short}_fees", "amount" => 10_000 }
    )

    deposit = MockPaymentRequirement.create!(name: "Cart Deposit", race: race)
    Tier.create!(requirement: deposit, price: 5000, begin_at: race.registration_open - 1.day)

    write_test_credentials(unique_id,
      operator_email: operator.email,
      admin_email: admin.email,
      refunder_email: refunder.email,
      password: "password123",
      race_id: race.id,
      race_name: race.name,
      registration_id: registration.id,
      deposit_id: deposit.id,
      team_name: team.name
    )
    puts "✅ Seeded #{race.name} (ID: #{race.id}) with Registration Fee (ID: #{registration.id}) and Cart Deposit (ID: #{deposit.id})"
  end

  desc "Who's registered: a racer, an operator and a refunder; an open race (2 finalized, 2 unfinalized teams) and a full race (2 still registering)"
  task who_registered: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding who's registered test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    short = unique_id[0..7]

    make_user = lambda do |role, roles = []|
      FactoryBot.create(:user,
        first_name: role.to_s.capitalize,
        last_name: "Who",
        email: "who-#{role}-#{unique_id}@example.com",
        password: "password123",
        password_confirmation: "password123",
        roles: roles
      )
    end
    racer = make_user.call(:racer)
    operator = make_user.call(:operator, [:operator])
    refunder = make_user.call(:refunder, [:refunder])
    owners = (1..4).map { |n| make_user.call(:"owner#{n}") }

    answers = JSON.parse(File.read(Rails.root.join("spec", "fixtures", "files", "valid_team_jsonform.json")))
    answers_json = lambda do |racer_type, flame|
      answers.merge("racer-type" => racer_type, "flame-effects" => flame).to_json
    end
    # Not Team#finalize: that enqueues TeamFinalizer (email, Classy) into the shared Redis.
    finalize = lambda do |team, number|
      people = FactoryBot.create_list(:person, team.race.people_per_team, team: team)
      team.update_columns(captain_id: people.first.id, finalized: true, notified_at: Time.zone.now, assigned_team_number: number)
    end

    open_race = FactoryBot.create(:race_with_jsonform,
      name: "Race Who Open #{short}",
      filter_field: "racer-type,flame-effects",
      max_teams: 10
    )
    fee = MockPaymentRequirement.create!(name: "Registration", race: open_race)
    Tier.create!(requirement: fee, price: 2500, begin_at: 10.days.ago)

    mine = FactoryBot.create(:team, name: "Test Team Who Mine #{short}", race: open_race, user: racer,
                             jsonform: answers_json.call("Racer", "No"))
    finalize.call(mine, 7)
    other = FactoryBot.create(:team, name: "Test Team Who Other #{short}", race: open_race, user: owners[0],
                              jsonform: answers_json.call("Art Cart", "Yes"))
    finalize.call(other, 12)

    # Unfinished and unpaid: the racer's own team, which they can delete. It has no racers, so no new-team flag.
    draft = FactoryBot.create(:team, name: "Test Team Who Draft #{short}", race: open_race, user: racer,
                              jsonform: answers_json.call("Racer", "No"))
    # Paid, so nobody can delete it. Its racers have no experience, so staff see the new-team flag.
    paid = FactoryBot.create(:team, name: "Test Team Who Paid #{short}", race: open_race, user: owners[1],
                             jsonform: answers_json.call("Art Cart", "Yes"))
    FactoryBot.create_list(:person, open_race.people_per_team, team: paid, experience: 0)
    CompletedRequirement.create!(
      team: paid, requirement: fee, user: owners[1],
      charge_id: "mock_ch_#{short}_who", amount_cents: 2500,
      metadata: { "charge_id" => "mock_ch_#{short}_who", "amount" => 2500 }
    )

    # One spot, taken: the race is full and the other two teams are still registering.
    full_race = FactoryBot.create(:race, name: "Race Who Full #{short}", max_teams: 1)
    finalize.call(FactoryBot.create(:team, name: "Test Team Who Seated #{short}", race: full_race, user: owners[2]), 1)
    first_wait = FactoryBot.create(:team, name: "Test Team Who Wait First #{short}", race: full_race, user: owners[3])
    second_wait = FactoryBot.create(:team, name: "Test Team Who Wait Second #{short}", race: full_race, user: racer)
    first_wait.update_columns(created_at: 2.minutes.ago, updated_at: 2.minutes.ago)
    second_wait.update_columns(created_at: 1.minute.ago, updated_at: 1.minute.ago)

    write_test_credentials(unique_id,
      racer_email: racer.email,
      operator_email: operator.email,
      refunder_email: refunder.email,
      password: "password123",
      open_race_id: open_race.id,
      open_race_name: open_race.name,
      full_race_id: full_race.id,
      mine_name: mine.name,
      other_name: other.name,
      draft_name: draft.name,
      paid_name: paid.name,
      first_wait_name: first_wait.name,
      second_wait_name: second_wait.name,
      registered_owner_emails: [racer.email, owners[0].email],
      registering_owner_emails: [racer.email, owners[1].email]
    )
    puts "✅ Seeded #{open_race.name} (ID: #{open_race.id}) and #{full_race.name} (ID: #{full_race.id})"
  end

  desc "An admin, an operator and a refunder; Ada (owns Doge Sled, one payment, three emails) and Zed (deletable) for staff users and emails"
  task staff_users_emails: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding staff users and emails test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    short = unique_id[0..7]

    staff = lambda do |role|
      FactoryBot.create(:user,
        first_name: role.to_s.capitalize,
        last_name: "Users",
        email: "staff-users-#{role}-#{unique_id}@example.com",
        password: "password123",
        password_confirmation: "password123",
        roles: [role]
      )
    end
    admin = staff.call(:admin)
    operator = staff.call(:operator)
    refunder = staff.call(:refunder)

    ada = FactoryBot.create(:user,
      first_name: "Ada#{short}",
      last_name: "Racer",
      email: "staff-users-ada-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123"
    )
    # A racer who signed themselves up and has no team or payment, so an admin may delete them.
    zed = FactoryBot.create(:user,
      first_name: "Zed#{short}",
      last_name: "Deletable",
      email: "staff-users-zed-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123"
    )
    other_owner = FactoryBot.create(:user,
      first_name: "Other",
      last_name: "Owner",
      email: "staff-users-other-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123"
    )

    # Open now, years out, so racers can still be added (a person needs an open race).
    race = FactoryBot.create(:race, name: "Race StaffUsers #{short}", race_datetime: 5.years.from_now,
      registration_open: 3.weeks.ago, registration_close: 4.years.from_now, final_edits_close: 4.years.from_now + 1.week,
      max_teams: 50, people_per_team: 2)
    team = FactoryBot.create(:team, name: "Doge Sled #{short}", race: race, user: ada)
    FactoryBot.create(:person, team: team)
    other_team = FactoryBot.create(:team, name: "Test Team Users Other #{short}", race: race, user: other_owner)

    fee = MockPaymentRequirement.create!(name: "Cart Deposit", race: race)
    Tier.create!(requirement: fee, price: 5000, begin_at: 4.weeks.ago)
    CompletedRequirement.create!(
      team: team, requirement: fee, user: ada,
      charge_id: "mock_ch_#{short}_users", amount_cents: 5000,
      metadata: { "charge_id" => "mock_ch_#{short}_users", "amount" => 5000 }
    )

    mail = lambda do |attrs|
      SentEmail.create!({ mailer: "UserMailer", recipient: ada.email, user_id: ada.id, team_id: team.id, race_id: race.id }.merge(attrs))
    end
    mail.call(action: "team_finalized_email", kind: "team_finalized", subject: "Doge Sled is registered", status: "sent",
              created_at: 1.hour.ago, status_changed_at: 1.hour.ago)
    mail.call(action: "welcome_email", kind: "welcome", subject: "Welcome to CHIditarod", status: "failed",
              error: "Net::SMTPAuthenticationError: 535 Incorrect authentication data",
              created_at: 30.minutes.ago, status_changed_at: 30.minutes.ago)
    mail.call(action: "welcome_email", kind: "welcome", subject: "Welcome to CHIditarod", status: "queued",
              created_at: 2.minutes.ago, status_changed_at: 2.minutes.ago)
    # Sent to the address Ada had before she changed it, so only the account (user_id) ties it to her.
    SentEmail.create!(mailer: "UserMailer", action: "email_changed_email", kind: "email_changed",
                      recipient: "staff-users-ada-old-#{unique_id}@example.com", user_id: ada.id,
                      subject: "Your dogTag email changed", status: "sent",
                      created_at: 1.day.ago, status_changed_at: 1.day.ago)
    # Someone else's address that contains Ada's, which a recipient substring search would wrongly include.
    SentEmail.create!(mailer: "UserMailer", action: "welcome_email", kind: "welcome",
                      recipient: "no#{ada.email}", subject: "Welcome to CHIditarod", status: "sent",
                      created_at: 2.days.ago, status_changed_at: 2.days.ago)
    SentEmail.create!(mailer: "UserMailer", action: "registration_reminder_email", kind: "registration_reminder",
                      recipient: other_owner.email, user_id: other_owner.id, team_id: other_team.id, race_id: race.id,
                      subject: "Registration closes soon", status: "sent",
                      created_at: 3.hours.ago, status_changed_at: 3.hours.ago)

    write_test_credentials(unique_id,
      admin_email: admin.email,
      operator_email: operator.email,
      refunder_email: refunder.email,
      ada_email: ada.email,
      zed_email: zed.email,
      password: "password123",
      short: short,
      team_id: team.id,
      team_name: team.name
    )
    puts "✅ Seeded #{team.name} (ID: #{team.id}) for Ada (#{ada.email}) and Zed (#{zed.email})"
  end

  desc "An operator, a refunder and an owner racer; a closed race (final-edits window) with a 3-of-5 team, and an open race with a 2-of-3 team and a $50 fee (staff team panel)"
  task staff_team_panel: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding staff team panel test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    short = unique_id[0..7]
    answers = File.read(Rails.root.join("spec", "fixtures", "files", "valid_team_jsonform.json"))

    make_user = lambda do |role, roles = []|
      FactoryBot.create(:user,
        first_name: role.to_s.capitalize,
        last_name: "Panel",
        email: "staff-panel-#{role}-#{unique_id}@example.com",
        password: "password123",
        password_confirmation: "password123",
        roles: roles
      )
    end
    operator = make_user.call(:operator, [:operator])
    refunder = make_user.call(:refunder, [:refunder])
    owner = make_user.call(:owner)
    buddy_owner = make_user.call(:buddy)

    # Racers can only be added while a race is open, so both races start open; the closed one is moved afterwards.
    closed_race = FactoryBot.create(:race_with_jsonform, name: "Race StaffTeam #{short} Closed",
      people_per_team: 5, max_teams: 100)
    team = FactoryBot.create(:team, name: "Test Team StaffPanel #{short}", race: closed_race, user: owner,
      jsonform: answers, collaborating: true, other_buddies: "Pals at the docks")
    racers = [["Ada", "Captain"], ["Bo", "Pilot"], ["Cy", "Rider"]].map.with_index do |(first, last), index|
      FactoryBot.create(:person, team: team, first_name: first, last_name: last,
        email: "staff-panel-racer#{index + 1}-#{unique_id}@example.com", phone: "312-555-01#{index}0")
    end
    team.update_columns(captain_id: racers.first.id)
    buddy = FactoryBot.create(:team, name: "Test Team StaffBuddy #{short}", race: closed_race, user: buddy_owner, jsonform: answers)
    team.buddy_teams << buddy

    cart = MockPaymentRequirement.create!(name: "Cart Deposit", race: closed_race)
    Tier.create!(requirement: cart, price: 5000, begin_at: 4.weeks.ago)
    fee = MockPaymentRequirement.create!(name: "Registration", race: closed_race)
    Tier.create!(requirement: fee, price: 12000, begin_at: 4.weeks.ago)
    CompletedRequirement.create!(
      team: team, requirement: cart, user: owner,
      charge_id: "mock_ch_#{short}_panel", amount_cents: 5000,
      metadata: { "charge_id" => "mock_ch_#{short}_panel", "amount" => 5000 }
    )
    # Another team's payment in the same race, so dropping the Team chip on Payments shows the whole race.
    CompletedRequirement.create!(
      team: buddy, requirement: cart, user: buddy_owner,
      charge_id: "mock_ch_#{short}_buddy", amount_cents: 5000,
      metadata: { "charge_id" => "mock_ch_#{short}_buddy", "amount" => 5000 }
    )
    [["team_finalized_email", "team_finalized", "Test Team StaffPanel is registered"],
     ["welcome_email", "welcome", "Welcome to CHIditarod"]].each_with_index do |(action, kind, subject), index|
      SentEmail.create!(mailer: "UserMailer", action: action, kind: kind, recipient: owner.email, user_id: owner.id,
        team_id: team.id, race_id: closed_race.id, subject: subject, status: "sent",
        created_at: (index + 1).hours.ago, status_changed_at: (index + 1).hours.ago)
    end
    # Closed for racers but inside the final-edits window, so staff and owners can still edit people.
    closed_race.update_columns(registration_open: 4.weeks.ago, registration_close: 1.day.ago,
      final_edits_close: 1.week.from_now, race_datetime: 2.weeks.from_now)

    open_race = FactoryBot.create(:race, name: "Race StaffTeam #{short} Open", people_per_team: 3, max_teams: 100)
    open_fee = MockPaymentRequirement.create!(name: "Registration", race: open_race)
    Tier.create!(requirement: open_fee, price: 5000, begin_at: 4.weeks.ago)
    open_team = FactoryBot.create(:team, name: "Test Team StaffPay #{short}", race: open_race, user: owner)
    open_racers = [["Di", "Short"], ["Ed", "Roster"]].map.with_index do |(first, last), index|
      FactoryBot.create(:person, team: open_team, first_name: first, last_name: last,
        email: "staff-panel-open#{index + 1}-#{unique_id}@example.com")
    end
    open_team.update_columns(captain_id: open_racers.first.id)

    write_test_credentials(unique_id,
      operator_email: operator.email,
      refunder_email: refunder.email,
      owner_email: owner.email,
      owner_id: owner.id,
      owner_name: "#{owner.first_name} #{owner.last_name}",
      password: "password123",
      short: short,
      closed_race_id: closed_race.id,
      closed_race_name: closed_race.name,
      closed_team_id: team.id,
      closed_team_name: team.name,
      buddy_team_name: buddy.name,
      captain_name: "Ada Captain",
      captain_email: racers.first.email,
      open_race_id: open_race.id,
      open_race_name: open_race.name,
      open_team_id: open_team.id,
      open_team_name: open_team.name,
      theme_answer: "Have to wait and see!"
    )
    puts "✅ Seeded #{team.name} (ID: #{team.id}, closed) and #{open_team.name} (ID: #{open_team.id}, open)"
  end

  desc "An operator and an open race with 8 teams spread over ten days (5 finalized, 3 newbie) for the registration pace card"
  task registration_pace: [:guard, :environment] do
    require "factory_bot_rails"
    require "securerandom"

    puts "🌱 Seeding registration pace test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    short = unique_id[0..7]

    operator = FactoryBot.create(:user,
      first_name: "Pace", last_name: "Operator",
      email: "pace-operator-#{unique_id}@example.com",
      password: "password123", password_confirmation: "password123",
      roles: [:operator]
    )
    owner = FactoryBot.create(:user, first_name: "Pace", last_name: "Owner",
      email: "pace-owner-#{unique_id}@example.com",
      password: "password123", password_confirmation: "password123")
    race = FactoryBot.create(:race, name: "Race Pace #{short}", max_teams: 150)

    # [hours since created, hours from created to finalized (nil = unfinalized), new_team, new_team_overridden]
    # Windows trail from now, so: created 1 / 3 / 6 / 8 and finalized 0 / 2 / 4 / 5 (hour / day / week / total).
    plan = [
      [0.5, nil, true, false],
      [5, 3, false, false],
      [10, 6, true, true],
      [72, 24, false, false],
      [120, 48, false, false],
      [96, nil, false, false],
      [216, 12, true, false],
      [228, nil, false, false]
    ]
    plan.each_with_index do |(created_hours_ago, finalized_after, newbie, overridden), index|
      created_at = created_hours_ago.hours.ago
      team = FactoryBot.create(:team, name: "Test Team Pace #{short} #{index + 1}", race: race, user: owner)
      attrs = { created_at: created_at, updated_at: created_at, new_team: newbie, new_team_overridden: overridden }
      if finalized_after
        finalized_at = created_at + finalized_after.hours
        attrs.merge!(finalized: true, assigned_team_number: index + 1, notified_at: finalized_at,
          finalized_at: finalized_at)
      end
      team.update_columns(attrs)
    end
    race.update_columns(registration_open: 10.days.ago)

    # A race that has run its course: opened 30 days ago, closed 12 days ago, final edits ended 9 days ago.
    closed_race = FactoryBot.create(:race, name: "Race Pace Closed #{short}", max_teams: 150)
    [[28, 20], [25, nil], [14, 13]].each_with_index do |(created_days_ago, finalized_days_ago), index|
      team = FactoryBot.create(:team, name: "Test Team Pace Closed #{short} #{index + 1}", race: closed_race, user: owner)
      attrs = { created_at: created_days_ago.days.ago, updated_at: created_days_ago.days.ago }
      if finalized_days_ago
        finalized_at = finalized_days_ago.days.ago
        attrs.merge!(finalized: true, assigned_team_number: index + 1, notified_at: finalized_at,
          finalized_at: finalized_at)
      end
      team.update_columns(attrs)
    end
    closed_race.update_columns(registration_open: 30.days.ago, registration_close: 12.days.ago,
      final_edits_close: 9.days.ago, race_datetime: 5.days.ago)

    write_test_credentials(unique_id,
      operator: { email: operator.email, password: "password123" },
      raceId: race.id,
      raceName: race.name,
      closedRaceId: closed_race.id
    )
    puts "✅ Seeded #{race.name} (ID: #{race.id}) and #{closed_race.name} (ID: #{closed_race.id}) for #{operator.email}"
  end

  desc "An admin and an operator; a race with an unpaid, a finalized and a paid team, and a race of three deletable teams (unpaid, refunded, refunded and reopened) (admin team deletion)"
  task admin_delete_teams: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding admin team deletion test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    short = unique_id[0..7]

    make_user = lambda do |role, roles = []|
      FactoryBot.create(:user,
        first_name: role.to_s.capitalize,
        last_name: "Purge",
        email: "admin-delete-#{role}-#{unique_id}@example.com",
        password: "password123",
        password_confirmation: "password123",
        roles: roles
      )
    end
    admin = make_user.call(:admin, [:admin])
    operator = make_user.call(:operator, [:operator])
    owner = make_user.call(:owner)

    # Open now, years out, so racers can be added (a person needs an open race).
    open_race = lambda do |name|
      FactoryBot.create(:race, name: name, race_datetime: 5.years.from_now, registration_open: 3.weeks.ago,
        registration_close: 4.years.from_now, final_edits_close: 4.years.from_now + 1.week,
        max_teams: 50, people_per_team: 2)
    end
    # One racer of two, so no payment or answer finalizes the team.
    team_of_one = lambda do |race, label|
      team = FactoryBot.create(:team, name: "Test Team Purge #{label} #{short}", race: race, user: owner)
      FactoryBot.create(:person, team: team, email: "admin-delete-racer-#{label.downcase}-#{unique_id}@example.com")
      team
    end
    payment = lambda do |team, fee, suffix, attrs = {}|
      charge_id = "ch_seed_#{short}_#{suffix}"
      CompletedRequirement.create!({
        team: team, requirement: fee, user: owner, charge_id: charge_id, amount_cents: 7500,
        metadata: { "charge_id" => charge_id, "amount" => 7500 }
      }.merge(attrs))
    end

    # Race A: two deletable teams (unpaid, finalized) and one held by an unrefunded payment.
    race_a = open_race.call("Race Purge #{short} Mixed")
    # Finalize before the fee exists (it would otherwise need paying first).
    finalized = FactoryBot.create(:finalized_team, name: "Test Team Purge Finalized #{short}", race: race_a, user: owner)
    fee_a = MockPaymentRequirement.create!(name: "Registration", race: race_a)
    Tier.create!(requirement: fee_a, price: 7500, begin_at: 4.weeks.ago)
    unpaid = team_of_one.call(race_a, "Unpaid")
    paid = team_of_one.call(race_a, "Paid")
    payment.call(paid, fee_a, "paid")

    # Race B: only deletable teams (unpaid, refunded and kept, refunded and reopened), so it can be emptied
    # and deleted.
    race_b = open_race.call("Race Purge #{short} Empty")
    fee_b = MockPaymentRequirement.create!(name: "Registration", race: race_b)
    Tier.create!(requirement: fee_b, price: 7500, begin_at: 4.weeks.ago)
    b_unpaid = team_of_one.call(race_b, "BUnpaid")
    b_refunded = team_of_one.call(race_b, "BRefunded")
    payment.call(b_refunded, fee_b, "b_refunded",
      refunded_at: 1.day.ago, refunded_by: admin, stripe_refund_id: "re_seed_#{short}_b")
    reopened = team_of_one.call(race_b, "Reopened")
    payment.call(reopened, fee_b, "reopened",
      refunded_at: 3.days.ago, refunded_by: admin, stripe_refund_id: "re_seed_#{short}",
      reopened_at: 2.days.ago, reopened_by: admin)

    statuses = CompletedRequirement.joins(:requirement).where(team: [reopened, paid, b_refunded])
                                   .pluck(:team_id, Arel.sql(CompletedRequirement.payment_status_sql)).to_h
    expected = { reopened.id => "refunded", paid.id => "paid", b_refunded.id => "refunded" }
    raise "unexpected payment statuses #{statuses.inspect}" unless statuses == expected
    raise "finalized team did not finalize" unless finalized.reload.finalized

    write_test_credentials(unique_id,
      admin_email: admin.email,
      operator_email: operator.email,
      password: "password123",
      short: short,
      race_a_id: race_a.id,
      race_a_name: race_a.name,
      unpaid_name: unpaid.name,
      finalized_name: finalized.name,
      paid_id: paid.id,
      paid_name: paid.name,
      race_b_id: race_b.id,
      race_b_name: race_b.name,
      b_team_names: [b_unpaid.name, b_refunded.name, reopened.name]
    )
    puts "✅ Seeded #{race_a.name} (ID: #{race_a.id}) and #{race_b.name} (ID: #{race_b.id})"
  end

  desc "A cartographer owning an open team, an operator and an admin (staff cartographer RBAC)"
  task staff_cartographer_access: [:guard, :environment] do
    require "factory_bot_rails"
    require "json"
    require "securerandom"

    puts "🌱 Seeding staff cartographer access test..."
    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    short = unique_id[0..7]

    make_user = lambda do |label, roles|
      FactoryBot.create(:user,
        first_name: label.capitalize,
        last_name: "Carto#{short}",
        email: "cartographer-access-#{label}-#{unique_id}@example.com",
        password: "password123",
        password_confirmation: "password123",
        roles: roles)
    end

    cartographer = make_user.call("cartographer", [:cartographer])
    operator = make_user.call("operator", [:operator])
    admin = make_user.call("admin", [:admin])

    race = FactoryBot.create(:race, name: "Race Cartographer Access #{short}",
      race_datetime: 5.years.from_now,
      registration_open: 3.weeks.ago,
      registration_close: 4.years.from_now,
      final_edits_close: 4.years.from_now + 1.week,
      max_teams: 20, people_per_team: 2)
    fee = MockPaymentRequirement.create!(name: "Cart Deposit", race: race)
    Tier.create!(requirement: fee, price: 5000, begin_at: 4.weeks.ago)
    team = FactoryBot.create(:team, name: "Test Team Cartographer #{short}", race: race, user: cartographer)

    write_test_credentials(unique_id,
      cartographer_id: cartographer.id,
      cartographer_email: cartographer.email,
      operator_email: operator.email,
      admin_email: admin.email,
      password: "password123",
      team_id: team.id,
      team_name: team.name,
      race_name: race.name
    )
    puts "✅ Seeded #{team.name} (ID: #{team.id}) for #{cartographer.email}"
  end

  desc "Seed data for SPA staff cartographer locations E2E"
  task staff_cartographer_locations: [:guard, :environment] do
    unique_id = ENV.fetch("TEST_UNIQUE_ID", "test-#{Time.now.to_i}")
    short = unique_id[-8..]
    puts "🌱 Seeding staff_cartographer_locations (#{unique_id})..."

    cartographer = FactoryBot.create(:cartographer_user,
      email: "test+cartoloc-#{short}@example.com",
      password: "password123", password_confirmation: "password123")
    race = FactoryBot.create(:race,
      name: "Race CartoLoc #{short}",
      registration_open: 2.weeks.ago,
      registration_close: 4.years.from_now,
      final_edits_close: 4.years.from_now + 1.week,
      race_datetime: 4.years.from_now + 2.weeks,
      max_teams: 40, people_per_team: 2)

    ungeocoded = Cartographer::Location.create!(
      name: "Test Location Unmapped #{short}",
      street_address: "100 W Randolph St", city: "Chicago", state: "IL", zip: "60601", country: "USA",
      max_capacity: 150, ideal_capacity: 100
    )
    start_loc = Cartographer::Location.create!(
      name: "Test Location Start #{short}",
      street_address: "235 N Ashland Ave", city: "Chicago", state: "IL", zip: "60607", country: "USA",
      lat: 41.8863, lng: -87.6668, max_capacity: 400, ideal_capacity: 250
    )
    finish_loc = Cartographer::Location.create!(
      name: "Test Location Finish #{short}",
      street_address: "1924 W Chicago Ave", city: "Chicago", state: "IL", zip: "60622", country: "USA",
      lat: 41.8960, lng: -87.6775, max_capacity: 400, ideal_capacity: 250
    )
    leg = Cartographer::Leg.create!(start: start_loc, finish: finish_loc, distance: 1609.34)
    plan = Cartographer::RoutePlan.create!(
      race: race, name: "Plan #{short}", start: start_loc, finish: finish_loc,
      num_stops: 0, min_total_distance: 0.5, max_total_distance: 3.0,
      min_leg_distance: 0.5, max_leg_distance: 3.0, distance_unit: :mi
    )
    plan.locations << [start_loc, finish_loc]
    route = Cartographer::Route.new(route_plan: plan, custom: true, name: "Direct #{short}")
    route.legs_routes.build(leg: leg, position: 1)
    route.save!

    write_test_credentials(unique_id,
      cartographer_email: cartographer.email,
      password: "password123",
      race_name: race.name,
      ungeocoded_id: ungeocoded.id,
      ungeocoded_name: ungeocoded.name,
      locked_id: start_loc.id,
      locked_name: start_loc.name,
      short_id: short
    )
    puts "✅ Seeded cartographer locations for #{cartographer.email}"
  end

  desc "Cartographer user, race, 4 geocoded locations, bidirectional legs, and initial route plan"
  task staff_cartographer_plans: [:guard, :environment] do
    require "factory_bot_rails"
    require "securerandom"

    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    short = unique_id[0..7]

    cartographer = FactoryBot.create(:user,
      first_name: "Casey",
      last_name: "Plans",
      email: "cartographer-plans-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123",
      roles: [:cartographer]
    )

    race = FactoryBot.create(:race,
      name: "Race Cartographer Plans #{short}",
      registration_open: 2.days.ago,
      registration_close: 4.years.from_now,
      final_edits_close: 4.years.from_now + 1.week,
      race_datetime: 4.years.from_now + 2.weeks,
      max_teams: 50,
      people_per_team: 5
    )

    locs = [
      ["Test Location Plan Start #{short}", 41.8863, -87.6668],
      ["Test Location Plan Stop A #{short}", 41.8963, -87.6668],
      ["Test Location Plan Stop B #{short}", 41.9063, -87.6768],
      ["Test Location Plan Finish #{short}", 41.9163, -87.6868]
    ].map do |name, lat, lng|
      Cartographer::Location.create!(
        name: name,
        street_address: "100 N Ashland Ave",
        city: "Chicago",
        state: "IL",
        zip: "60607",
        country: "USA",
        lat: lat,
        lng: lng,
        max_capacity: 100,
        ideal_capacity: 50
      )
    end

    locs.combination(2).each do |a, b|
      Cartographer::Leg.create!(start: a, finish: b, distance: 1609.34)
    end

    plan = Cartographer::RoutePlan.create!(
      race: race,
      name: "Initial Plan #{short}",
      num_stops: 2,
      min_total_distance: 1.0,
      max_total_distance: 5.0,
      min_leg_distance: 0.5,
      max_leg_distance: 2.0,
      start: locs.first,
      finish: locs.last,
      distance_unit: :mi
    )
    plan.locations = locs

    write_test_credentials(unique_id,
      cartographer_email: cartographer.email,
      password: "password123",
      race_id: race.id,
      race_name: race.name,
      plan_id: plan.id,
      plan_name: plan.name,
      start_id: locs.first.id,
      finish_id: locs.last.id,
      short_id: short
    )
    puts "✅ Seeded cartographer plans for #{cartographer.email}"
  end

  desc "Cartographer user, admin user, race, active plan with 2 selected routes, and 4 teams (3 finalized, 1 unfinalized)"
  task staff_cartographer_teams: [:guard, :environment] do
    require "factory_bot_rails"
    require "securerandom"

    unique_id = ENV["TEST_UNIQUE_ID"] || SecureRandom.uuid
    short = unique_id[0..7]

    cartographer = FactoryBot.create(:user,
      first_name: "Casey",
      last_name: "Teams",
      email: "cartographer-teams-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123",
      roles: [:cartographer]
    )

    admin = FactoryBot.create(:user,
      first_name: "Ada",
      last_name: "Admin",
      email: "cartographer-teams-admin-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123",
      roles: [:admin]
    )

    race = FactoryBot.create(:race,
      name: "Race Cartographer Teams #{short}",
      registration_open: 2.days.ago,
      registration_close: 4.years.from_now,
      final_edits_close: 4.years.from_now + 1.week,
      race_datetime: 4.years.from_now + 2.weeks,
      max_teams: 50,
      people_per_team: 5,
      filter_field: "cart_theme",
      jsonform: {
        schema: {
          type: "object",
          properties: {
            cart_theme: { type: "string" }
          }
        }
      }.to_json
    )

    locs = [
      ["Test Location Team Start #{short}", 41.8863, -87.6668],
      ["Test Location Team Stop A #{short}", 41.8963, -87.6668],
      ["Test Location Team Stop B #{short}", 41.9063, -87.6768],
      ["Test Location Team Finish #{short}", 41.9163, -87.6868]
    ].map do |name, lat, lng|
      Cartographer::Location.create!(
        name: name,
        street_address: "100 N Ashland Ave",
        city: "Chicago",
        state: "IL",
        zip: "60607",
        country: "USA",
        lat: lat,
        lng: lng,
        max_capacity: 100,
        ideal_capacity: 50
      )
    end

    legs = {}
    locs.combination(2).each do |a, b|
      legs[[a.id, b.id]] = Cartographer::Leg.create!(start: a, finish: b, distance: 1609.34)
      legs[[b.id, a.id]] = Cartographer::Leg.find_by!(start: b, finish: a)
    end

    plan = Cartographer::RoutePlan.create!(
      race: race,
      name: "Board Plan #{short}",
      active: true,
      num_stops: 1,
      min_total_distance: 1.0,
      max_total_distance: 5.0,
      min_leg_distance: 0.5,
      max_leg_distance: 2.0,
      start: locs[0],
      finish: locs[3],
      distance_unit: :mi
    )
    plan.locations = locs

    route_a = Cartographer::Route.new(route_plan: plan, name: "North Loop #{short}", selected: true)
    route_a.legs_routes.build(leg: legs[[locs[0].id, locs[1].id]], position: 1)
    route_a.legs_routes.build(leg: legs[[locs[1].id, locs[3].id]], position: 2)
    route_a.save!

    route_b = Cartographer::Route.new(route_plan: plan, name: "South Loop #{short}", selected: true)
    route_b.legs_routes.build(leg: legs[[locs[0].id, locs[2].id]], position: 1)
    route_b.legs_routes.build(leg: legs[[locs[2].id, locs[3].id]], position: 2)
    route_b.save!

    owner = FactoryBot.create(:user,
      first_name: "Olivia",
      last_name: "Owner",
      email: "cartographer-teams-owner-#{unique_id}@example.com",
      password: "password123",
      password_confirmation: "password123"
    )

    team_a = FactoryBot.create(:team, race: race, user: owner, name: "Test Team Board Alpha #{short}",
                                      finalized: true, assigned_team_number: 1, new_team: true,
                                      other_buddies: "The Ghost Cart",
                                      jsonform: { cart_theme: "Space" }.to_json)
    team_b = FactoryBot.create(:team, race: race, user: owner, name: "Test Team Board Beta #{short}",
                                      finalized: true, assigned_team_number: 2, new_team: false,
                                      jsonform: { cart_theme: "Space" }.to_json)
    team_c = FactoryBot.create(:team, race: race, user: owner, name: "Test Team Board Gamma #{short}",
                                      finalized: true, assigned_team_number: 3, new_team: false,
                                      jsonform: { cart_theme: "Pirates" }.to_json)
    FactoryBot.create(:team_buddy, team: team_a, buddy_team: team_b)
    FactoryBot.create(:team_buddy, team: team_b, buddy_team: team_a)
    FactoryBot.create(:team, race: race, user: owner, name: "Test Team Board Pending #{short}", finalized: nil)

    write_test_credentials(unique_id,
      cartographer_email: cartographer.email,
      admin_email: admin.email,
      password: "password123",
      race_id: race.id,
      plan_id: plan.id,
      plan_name: plan.name,
      route_a_id: route_a.id,
      route_a_name: route_a.name,
      route_b_id: route_b.id,
      route_b_name: route_b.name,
      team_a_id: team_a.id,
      team_a_name: team_a.name,
      team_b_name: team_b.name,
      team_c_name: team_c.name,
      short_id: short
    )
    puts "✅ Seeded cartographer team board for #{cartographer.email}"
  end

  desc "Clean up all test data"
  task cleanup: [:guard, :environment] do
    puts "🧹 Cleaning up test data..."

    keep = ["test+admin@example.com", "test+operator@example.com", "test+cartographer@example.com"]

    # Count before deletion (exclude the static admin and operator users)
    count = {
      users: User.where("email LIKE ? AND email NOT IN (?)", "%@example.com", keep).count,
      teams: Team.where("name LIKE ?", "Test Team%").count,
      races: Race.where("name LIKE ?", "Race %").count
    }

    # Delete test data (keep the static admin and operator users)
    SentEmail.where("recipient LIKE ?", "%@example.com").delete_all
    # Refund batches reference users and their items reference completed requirements (FK cascade),
    # so both go before the users and races below. Completed requirements are not deleted with teams.
    RefundBatch.where(user_id: User.where("email LIKE ?", "%@example.com").select(:id)).delete_all
    CompletedRequirement.where(requirement_id: Requirement.where(race_id: Race.where("name LIKE ?", "Race %").select(:id)).select(:id)).delete_all
    # Teams go before users: teams.user_id has a foreign key, so a user who still owns a team cannot be
    # deleted. Every seed names its races "Race ...", its teams "Test Team ..." and its users @example.com,
    # so this sweep covers them all (racer_details and admin_delete_teams included).
    # Seeded teams with their own names (e.g. buddy_picker); team_buddies rows go by FK cascade.
    Team.where("name LIKE ?", "Test Team%").destroy_all
    Team.where(race_id: Race.where("name LIKE ?", "Race %").select(:id)).destroy_all
    # An @example.com user who still owns a team outside the test races (e.g. a staging-seed team in a
    # shared database) is kept rather than taking that team with it.
    test_users = User.where("email LIKE ? AND email NOT IN (?)", "%@example.com", keep)
    owns_team = Team.where("teams.user_id = users.id").arel.exists
    kept_users = test_users.where(owns_team).count
    test_users.where.not(owns_team).destroy_all
    Race.where("name LIKE ?", "Race %").destroy_all

    # Cartographer locations/legs use ON DELETE RESTRICT, so sweep test fixtures only after test races
    # (and their cascaded route plans) are gone, skipping rows still referenced by non-test plans or routes.
    test_location_ids = Cartographer::Location.where("name LIKE ?", "Test Location%").select(:id)
    referenced_leg_ids = Cartographer::LegsRoute.select(:leg_id)
    Cartographer::Leg.where(start_id: test_location_ids)
                     .or(Cartographer::Leg.where(finish_id: test_location_ids))
                     .where.not(id: referenced_leg_ids)
                     .delete_all

    Cartographer::Location.where("name LIKE ?", "Test Location%")
                          .where.not(id: Cartographer::LocationsRoutePlan.select(:location_id))
                          .where.not(id: Cartographer::RoutePlan.select(:start_id))
                          .where.not(id: Cartographer::RoutePlan.select(:finish_id))
                          .where.not(id: Cartographer::Leg.select(:start_id))
                          .where.not(id: Cartographer::Leg.select(:finish_id))
                          .delete_all

    Cartographer::Job.where(route_plan_id: nil).where("message LIKE ?", "Test %").delete_all

    puts "  ✓ Deleted #{count[:users] - kept_users} test users"
    puts "  ✓ Kept #{kept_users} @example.com users who still own other teams" if kept_users.positive?
    puts "  ✓ Deleted #{count[:teams]} test teams"
    puts "  ✓ Deleted #{count[:races]} test races"
    puts ""
    puts "✅ Test data cleaned up!"
  end
end
