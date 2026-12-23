# frozen_string_literal: true

require "spec_helper"

describe "/api/v1/staff/cartographer/locations location images", type: :request do
  let(:base) { "/api/v1/staff/cartographer/locations" }
  let(:location) { FactoryBot.create(:cartographer_location, lat: 41.88, lng: -87.63) }
  let(:ungeocoded) { FactoryBot.create(:cartographer_location, lat: nil, lng: nil) }
  let(:png) { "\x89PNG\r\n\x1a\nbytes".b }
  let(:fetcher) { Cartographer::LocationImageFetcher }

  def available_result(data = png, content_type = "image/png")
    fetcher::Result.new(status: :available, data: data, content_type: content_type, cached: true)
  end

  def image_requests(loc)
    [[:get, "#{base}/#{loc.id}/map_image"],
     [:get, "#{base}/#{loc.id}/street_view_image"],
     [:post, "#{base}/#{loc.id}/refresh_images"]]
  end

  describe "RBAC" do
    it "returns 401 when logged out" do
      image_requests(location).each do |verb, path|
        public_send(verb, path, as: :json)
        expect(response).to have_http_status(:unauthorized), "#{verb} #{path}"
      end
    end

    %i[user operator_user refunder_user].each do |factory|
      it "returns 403 for #{factory}" do
        api_login(FactoryBot.create(factory))
        image_requests(location).each do |verb, path|
          public_send(verb, path, as: :json)
          expect(response).to have_http_status(:forbidden), "#{verb} #{path}"
        end
      end
    end

    %i[cartographer_user admin_user].each do |factory|
      it "returns 200 for #{factory}" do
        api_login(FactoryBot.create(factory))
        allow(fetcher).to receive(:call).and_return(available_result)
        image_requests(location).each do |verb, path|
          public_send(verb, path, as: :json)
          expect(response).to have_http_status(:ok), "#{verb} #{path}"
        end
      end
    end
  end

  context "as a cartographer" do
    before { api_login(FactoryBot.create(:cartographer_user)) }

    it "streams map and street view images inline with nosniff and private caching" do
      allow(fetcher).to receive(:call).with(anything, kind: "map").and_return(available_result)
      allow(fetcher).to receive(:call).with(anything, kind: "street_view")
                                      .and_return(available_result("\xff\xd8\xffjpg".b, "image/jpeg"))

      get "#{base}/#{location.id}/map_image"
      expect(response).to have_http_status(:ok)
      expect(response.body.b).to eq(png)
      expect(response.content_type).to eq("image/png")
      expect(response.headers["X-Content-Type-Options"]).to eq("nosniff")
      expect(response.headers["Cache-Control"]).to include("private").and include("max-age=300")
      expect(response.headers["Content-Disposition"]).to start_with("inline")

      get "#{base}/#{location.id}/street_view_image"
      expect(response).to have_http_status(:ok)
      expect(response.content_type).to eq("image/jpeg")
    end

    it "returns 422 not_geocoded on all three actions for an ungeocoded location" do
      image_requests(ungeocoded).each do |verb, path|
        public_send(verb, path, as: :json)
        expect(response).to have_http_status(:unprocessable_entity), "#{verb} #{path}"
        expect(response.parsed_body["code"]).to eq("not_geocoded")
      end
    end

    it "returns 404 street_view_unavailable when the fetcher reports unavailable" do
      allow(fetcher).to receive(:call).and_return(
        fetcher::Result.new(status: :unavailable, data: nil, content_type: nil, cached: true)
      )
      get "#{base}/#{location.id}/street_view_image"
      expect(response).to have_http_status(:not_found)
      expect(response.parsed_body["code"]).to eq("street_view_unavailable")
    end

    it "returns 503 missing_api_key and 502 image_fetch_failed" do
      allow(fetcher).to receive(:call).and_raise(Cartographer::GoogleApiClient::MissingApiKeyError, "no key")
      get "#{base}/#{location.id}/map_image"
      expect(response).to have_http_status(:service_unavailable)
      expect(response.parsed_body["code"]).to eq("missing_api_key")

      allow(fetcher).to receive(:call).and_raise(fetcher::Error, "boom")
      get "#{base}/#{location.id}/map_image"
      expect(response).to have_http_status(:bad_gateway)
      expect(response.parsed_body["code"]).to eq("image_fetch_failed")
    end

    it "refresh_images deletes cached rows and strictly advances images_version" do
      FactoryBot.create(:cartographer_location_image, location: location)
      FactoryBot.create(:cartographer_location_image, :street_view, location: location)

      get "#{base}/#{location.id}"
      before_version = response.parsed_body["images_version"]
      expect(response.parsed_body["map_image_url"]).to eq("#{base}/#{location.id}/map_image?v=#{before_version}")

      post "#{base}/#{location.id}/refresh_images", as: :json
      expect(response).to have_http_status(:ok)
      body = response.parsed_body
      expect(body["images_version"]).to be > before_version
      expect(body["map_image_url"]).to end_with("/map_image?v=#{body["images_version"]}")
      expect(body["street_view_image_url"]).to end_with("/street_view_image?v=#{body["images_version"]}")
      expect(Cartographer::LocationImage.where(location_id: location.id)).to be_empty
    end

    it "returns nil image urls for an ungeocoded location" do
      get "#{base}/#{ungeocoded.id}"
      expect(response.parsed_body).to include("map_image_url" => nil, "street_view_image_url" => nil)
    end

    it "clears cached images when the address or coordinates change, keeps them for other edits" do
      FactoryBot.create(:cartographer_location_image, location: location)

      patch "#{base}/#{location.id}", params: { location: { name: "Renamed", max_capacity: 99 } }, as: :json
      expect(response).to have_http_status(:ok)
      expect(location.location_images.count).to eq(1)

      patch "#{base}/#{location.id}", params: { location: { lat: 41.9, lng: -87.7 } }, as: :json
      expect(response).to have_http_status(:ok)
      expect(location.location_images.count).to eq(0)

      FactoryBot.create(:cartographer_location_image, location: location)
      patch "#{base}/#{location.id}", params: { location: { street_address: "1 New St" } }, as: :json
      expect(response).to have_http_status(:ok)
      expect(location.location_images.count).to eq(0)
    end

    it "keeps the locations index free of image urls and image queries, with constant query count" do
      queries = []
      callback = lambda do |_n, _s, _f, _i, payload|
        queries << payload[:sql] unless payload[:name] == "SCHEMA"
      end
      run = lambda do
        queries.clear
        ActiveSupport::Notifications.subscribed(callback, "sql.active_record") { get base }
        queries.dup
      end

      location
      FactoryBot.create(:cartographer_location_image, location: location)
      small = run.call
      expect(response.parsed_body["locations"].first).not_to include("map_image_url", "street_view_image_url")

      3.times do
        other = FactoryBot.create(:cartographer_location, lat: 41.1, lng: -87.1)
        FactoryBot.create(:cartographer_location_image, location: other)
      end
      large = run.call
      expect(large.size).to eq(small.size)
      expect(large.grep(/cartographer_location_images/)).to be_empty
    end
  end
end
