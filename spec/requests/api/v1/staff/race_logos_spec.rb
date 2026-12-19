# frozen_string_literal: true

require "spec_helper"

describe "/api/v1/staff/races/:race_id/logo", type: :request do
  let(:race) { FactoryBot.create(:race) }
  let(:png_bytes) { "#{Cartographer::LogoAttachment::PNG_SIGNATURE}staff-race-png".b }

  def uploaded_file(bytes, filename: "race-crest.png", content_type: "image/png")
    file = Tempfile.new([filename, File.extname(filename)])
    file.binmode
    file.write(bytes)
    file.rewind
    Rack::Test::UploadedFile.new(file.path, content_type, true, original_filename: filename)
  end

  it "enforces 401 when logged out and 403 for user, refunder, and cartographer-only roles" do
    get "/api/v1/staff/races/#{race.id}/logo"
    expect(response).to have_http_status(:unauthorized)

    %i[user refunder_user cartographer_user].each do |factory|
      api_login(FactoryBot.create(factory))
      patch "/api/v1/staff/races/#{race.id}/logo", params: { logo: uploaded_file(png_bytes) }
      expect(response).to have_http_status(:forbidden)
    end
  end

  %i[operator_user admin_user].each do |factory|
    it "allows #{factory} to upload, preview, view metadata on GET /staff/races/:id, and delete" do
      api_login(FactoryBot.create(factory))

      patch "/api/v1/staff/races/#{race.id}/logo", params: { logo: uploaded_file(png_bytes) }
      expect(response).to have_http_status(:ok)
      expect(json).to include("has_logo" => true, "content_type" => "image/png")

      get "/api/v1/staff/races/#{race.id}/logo"
      expect(response).to have_http_status(:ok)
      expect(response.headers["X-Content-Type-Options"]).to eq("nosniff")
      expect(response.body).to eq(png_bytes)

      get "/api/v1/staff/races/#{race.id}"
      expect(response).to have_http_status(:ok)
      expect(json["race"]).to include("has_print_logo" => true)
      expect(json["race"]["print_logo_url"]).to start_with("/api/v1/staff/races/#{race.id}/logo?v=")

      delete "/api/v1/staff/races/#{race.id}/logo"
      expect(response).to have_http_status(:no_content)

      get "/api/v1/staff/races/#{race.id}"
      expect(json["race"]).to include("has_print_logo" => false, "print_logo_url" => nil)
    end
  end
end
