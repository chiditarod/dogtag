# frozen_string_literal: true

require "spec_helper"

describe "/api/v1/staff/cartographer/races/:race_id/logo", type: :request do
  let(:race) { FactoryBot.create(:race) }
  let(:plan) { FactoryBot.create(:cartographer_route_plan, race: race) }
  let(:png_bytes) { "#{Cartographer::LogoAttachment::PNG_SIGNATURE}valid-png-data".b }

  def uploaded_file(bytes, filename: "crest.png", content_type: "image/png")
    file = Tempfile.new([filename, File.extname(filename)])
    file.binmode
    file.write(bytes)
    file.rewind
    Rack::Test::UploadedFile.new(file.path, content_type, true, original_filename: filename)
  end

  it "enforces 401/403 authorization" do
    get "/api/v1/staff/cartographer/races/#{race.id}/logo"
    expect(response).to have_http_status(:unauthorized)

    %i[user operator_user refunder_user].each do |factory|
      api_login(FactoryBot.create(factory))
      patch "/api/v1/staff/cartographer/races/#{race.id}/logo", params: { logo: uploaded_file(png_bytes) }
      expect(response).to have_http_status(:forbidden)
    end
  end

  it "uploads, validates, streams with nosniff, exposes route plan fallback metadata, and deletes" do
    api_login(FactoryBot.create(:cartographer_user))

    patch "/api/v1/staff/cartographer/races/#{race.id}/logo", params: {}
    expect(response).to have_http_status(:bad_request)

    patch "/api/v1/staff/cartographer/races/#{race.id}/logo", params: { logo: uploaded_file("spoofed".b) }
    expect(response).to have_http_status(:unprocessable_entity)

    oversized = uploaded_file(
      (Cartographer::LogoAttachment::PNG_SIGNATURE + ("x".b * Cartographer::LogoAttachment::MAX_BYTE_SIZE)).b
    )
    patch "/api/v1/staff/cartographer/races/#{race.id}/logo", params: { logo: oversized }
    expect(response).to have_http_status(:unprocessable_entity)
    expect(json["code"]).to eq("logo_too_large")

    patch "/api/v1/staff/cartographer/races/#{race.id}/logo", params: { logo: uploaded_file(png_bytes) }
    expect(response).to have_http_status(:ok)
    expect(json).to include("has_logo" => true, "content_type" => "image/png", "filename" => "crest.png")

    get "/api/v1/staff/cartographer/races/#{race.id}/logo"
    expect(response).to have_http_status(:ok)
    expect(response.headers["X-Content-Type-Options"]).to eq("nosniff")
    expect(response.body).to eq(png_bytes)

    get "/api/v1/staff/cartographer/route_plans/#{plan.id}"
    expect(response).to have_http_status(:ok)
    expect(json).to include(
      "has_logo" => true,
      "has_race_logo" => true,
      "has_plan_logo" => false
    )
    expect(json["logo_url"]).to start_with("/api/v1/staff/cartographer/races/#{race.id}/logo?v=")
    expect(json["race_logo_url"]).to start_with("/api/v1/staff/cartographer/races/#{race.id}/logo?v=")

    # Plan override takes precedence over race default in metadata.
    patch "/api/v1/staff/cartographer/route_plans/#{plan.id}/logo",
          params: { logo: uploaded_file(png_bytes, filename: "override.png") }
    expect(response).to have_http_status(:ok)

    get "/api/v1/staff/cartographer/route_plans/#{plan.id}"
    expect(json).to include(
      "has_logo" => true,
      "has_race_logo" => true,
      "has_plan_logo" => true
    )
    expect(json["logo_url"]).to start_with("/api/v1/staff/cartographer/route_plans/#{plan.id}/logo?v=")

    delete "/api/v1/staff/cartographer/races/#{race.id}/logo"
    expect(response).to have_http_status(:no_content)
    expect(Cartographer::RaceLogo.exists?(race_id: race.id)).to be(false)
  end
end
