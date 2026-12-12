require "spec_helper"

describe "404 page", type: :request do
  it "renders the styled page with the ASCII dog and no legacy layout" do
    get "/no-such-page"

    expect(response).to have_http_status(:not_found)
    expect(response.body).to include("This app is wild")
    expect(response.body).to include("C/ ,--___/")
    expect(response.body).to include('href="/register"')
    expect(response.body).not_to include("navbar")
    expect(response.body).not_to include("translation")
  end

  it "answers JSON requests with the JSON envelope" do
    get "/no-such-page", as: :json

    expect(response).to have_http_status(:not_found)
    expect(response.parsed_body).to eq("error" => "Not found")
  end

  describe "nav for a signed-in visitor" do
    def nav_hrefs
      Nokogiri::HTML(response.body).css("nav a[href]").pluck("href")
    end

    def sign_in_and_miss(user)
      api_login(user)
      get "/no-such-page"
      expect(response).to have_http_status(:not_found)
      expect(response.body).not_to include("translation")
    end

    it "shows a racer their teams and account, and no staff or logged-out links" do
      user = FactoryBot.create(:user)
      FactoryBot.create(:team, user: user)
      sign_in_and_miss(user)

      expect(nav_hrefs).to eq(%w[/register /register/teams /register/account])
    end

    it "shows a racer with no teams only Races and Account" do
      sign_in_and_miss(FactoryBot.create(:user))

      expect(nav_hrefs).to eq(%w[/register /register/account])
    end

    it "shows an operator the staff pages they can use" do
      sign_in_and_miss(FactoryBot.create(:operator_user))

      expect(nav_hrefs).to eq(%w[/register /register/account /register/staff/races /register/staff/users
                                 /register/staff/emails /register/staff/payments])
    end

    it "shows a refunder Users and Payments but not Races or Emails" do
      sign_in_and_miss(FactoryBot.create(:refunder_user))

      expect(nav_hrefs).to eq(%w[/register /register/account /register/staff/users /register/staff/payments])
    end
  end
end
