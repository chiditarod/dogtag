require "spec_helper"

describe "Legacy URLs that moved to the SPA", type: :request do
  def expect_moved(path, to)
    get path
    expect(response).to have_http_status(:moved_permanently)
    expect(response).to redirect_to(to)
  end

  it "/ moves to /register" do
    expect_moved("/", "/register")
  end

  it "/ moves to /register for a signed-in racer" do
    api_login(FactoryBot.create(:user))
    expect_moved("/", "/register")
  end

  it "POST / is still a 404" do
    post "/"
    expect(response).to have_http_status(:not_found)
  end

  {
    "/account" => "/register/account",
    "/account/edit" => "/register/account",
    "/users/7" => "/register/account",
    "/users/7/edit" => "/register/account",
    "/users/new" => "/register/signup",
    "/login" => "/register/login",
    "/user_session/new" => "/register/login",
    "/password_resets/new" => "/register/forgot-password"
  }.each do |path, target|
    it "#{path} moves to #{target}" do
      expect_moved(path, target)
    end
  end

  it "a password reset link moves to the SPA reset page with its token" do
    user = FactoryBot.create(:user)
    user.reset_perishable_token!
    expect_moved("/password_resets/#{user.perishable_token}/edit", "/register/reset-password/#{user.perishable_token}")
  end

  it "a junk user id or token is not redirected" do
    get "/users/abc"
    expect(response).to have_http_status(:not_found)
    get "/password_resets/a.b%20c/edit"
    expect(response).to have_http_status(:not_found)
  end

  describe "team URLs" do
    it "/teams moves to the SPA team list" do
      expect_moved("/teams", "/register/teams")
    end

    it "/teams/new moves to the SPA new-team page for a numeric race id" do
      expect_moved("/teams/new?race_id=12", "/register/races/12/teams/new")
    end

    it "/teams/new without a usable race id moves to /register" do
      expect_moved("/teams/new", "/register")
      expect_moved("/teams/new?race_id=abc", "/register")
    end

    [
      "/teams/34", "/teams/34/edit", "/teams/34/people/new", "/teams/34/people/56/edit", "/teams/34/questions"
    ].each do |path|
      it "#{path} moves to the SPA team page, logged out or as the owner" do
        expect_moved(path, "/register/teams/34")
        api_login(FactoryBot.create(:user))
        expect_moved(path, "/register/teams/34")
      end
    end

    it "a junk team id is not redirected" do
      get "/teams/abc"
      expect(response).to have_http_status(:not_found)
    end

    it "the old team, payment and captain actions are 404" do
      post "/teams"
      expect(response).to have_http_status(:not_found)
      post "/charges"
      expect(response).to have_http_status(:not_found)
      post "/charges/ch_1/refund"
      expect(response).to have_http_status(:not_found)
      post "/mock_payment"
      expect(response).to have_http_status(:not_found)
      delete "/teams/34"
      expect(response).to have_http_status(:not_found)
      put "/teams/34/captain"
      expect(response).to have_http_status(:not_found)
    end
  end

  describe "race URLs" do
    it "/races and /races/12 move to the SPA race list" do
      expect_moved("/races", "/register")
      expect_moved("/races/12", "/register")
    end

    it "/races/12/registrations moves to the SPA registrations page" do
      expect_moved("/races/12/registrations", "/register/races/12/registrations")
    end

    it "a junk race id is not redirected" do
      get "/races/abc"
      expect(response).to have_http_status(:not_found)
      get "/races/abc/registrations"
      expect(response).to have_http_status(:not_found)
    end

    it "POST /races/12/registrations is 404" do
      post "/races/12/registrations"
      expect(response).to have_http_status(:not_found)
    end

    # Staff delete races through DELETE /api/v1/staff/races/:id; the legacy action is gone.
    it "DELETE /races/12 is 404 and deletes nothing" do
      race = FactoryBot.create(:race)
      api_login(FactoryBot.create(:admin_user))
      expect { delete "/races/#{race.id}" }.not_to change(Race, :count)
      expect(response).to have_http_status(:not_found)
    end
  end

  describe "staff pages that moved to the SPA" do
    {
      "/races/new" => "/register/staff/races/new",
      "/races/12/edit" => "/register/staff/races/12/edit",
      "/users" => "/register/staff/users",
      "/sent_emails" => "/register/staff/emails"
    }.each do |path, target|
      it "#{path} moves to #{target}" do
        expect_moved(path, target)
      end
    end

    it "the old staff pages, searches and actions are gone" do
      api_login(FactoryBot.create(:admin_user))
      [
        [:get, "/races/12/export"], [:get, "/races/12/requirements/new"], [:get, "/tiers/new"],
        [:get, "/users/search"], [:get, "/teams/search"], [:delete, "/users/7"], [:post, "/races"],
        [:delete, "/user_session"]
      ].each do |verb, path|
        public_send(verb, path)
        expect(response).to have_http_status(:not_found), "#{verb} #{path} answered #{response.status}"
      end
    end
  end

  describe "the old forms are gone" do
    it "POST /users, POST /user_session and PATCH /users/:id are 404" do
      post "/users"
      expect(response).to have_http_status(:not_found)
      post "/user_session"
      expect(response).to have_http_status(:not_found)
      patch "/users/7"
      expect(response).to have_http_status(:not_found)
    end
  end
end
