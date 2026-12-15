require "spec_helper"

# The legacy pages' locale keys are gone (the SPA carries its own copy in frontend/src/locales/en.ts).
# These keys look like page copy but are read by the API, services, models, mailers or the 404 page.
describe "Kept locale keys" do
  def expect_keys(keys)
    missing = keys.reject { |key| I18n.exists?(key, :en) }
    expect(missing).to eq([])
  end

  it "keeps every key the API, services and mailers read" do
    expect_keys(%w[
      charges.unexpected charges.stripe_error charges.invalid_request charges.api_connection
      charges.price_changed charges.mock_declined charges.mock_not_saved charges.roster_incomplete
      charges.already_paid charges.in_progress charges.duplicate_charge
      charges.not_payable charges.wrong_race charges.no_active_price charges.unable_to_get_customer
      teams.destroy.has_payments people.destroy.team_complete
      api.errors.registration_closed api.errors.race_full api.errors.invalid_buddies
      api.errors.buddies_need_collaborating
      api.errors.person_not_on_team api.errors.current_password_incorrect api.errors.reset_login_failed
      at destroy_failed
      user_mailer.registration_reminder.heading user_mailer.email_changed_email.subject
      user_mailer.payment_refunded_email.subject
      admin_delete_teams.bad_request admin_delete_teams.bad_reviewed admin_delete_teams.bad_confirmation
      admin_delete_teams.empty_selection admin_delete_teams.batch_too_large
      admin_delete_teams.unknown_team admin_delete_teams.confirmation_mismatch admin_delete_teams.team
      admin_delete_teams.team_numbered admin_delete_teams.unrefunded_payment admin_delete_teams.refunding_payment
      admin_delete_teams.selection_changed admin_delete_teams.payments admin_delete_teams.try_again
    ])
  end

  it "keeps the model error messages" do
    expect_keys(%w[
      activerecord.errors.models.person.attributes.email.taken_on_team
      activerecord.errors.models.team.attributes.captain.not_on_team
      activerecord.errors.models.race.attributes.confirmation_text.too_long_text
    ])
  end
end
