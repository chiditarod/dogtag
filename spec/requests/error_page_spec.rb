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
end
