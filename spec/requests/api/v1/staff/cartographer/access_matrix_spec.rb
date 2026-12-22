# frozen_string_literal: true

require "spec_helper"

describe "API v1 staff cartographer route access matrix", type: :request do
  let(:cartographer_routes) do
    entries = []
    Rails.application.routes.routes.each do |route|
      raw_path = route.path.spec.to_s
      next unless raw_path.start_with?("/api/v1/staff/cartographer")

      path = raw_path.sub("(.:format)", "").gsub(%r{/:[a-z_]+}, "/999999")
      route.verb.scan(/[A-Z]+/).each do |verb|
        next unless %w[GET POST PATCH PUT DELETE].include?(verb)

        entries << [verb, path]
      end
    end
    entries.uniq.sort
  end

  it "discovers all cartographer API routes" do
    expect(cartographer_routes.size).to be >= 30
  end

  it "returns 401 on every cartographer route when logged out" do
    cartographer_routes.each do |verb, path|
      public_send(verb.downcase, path, as: :json)
      expect(response).to have_http_status(:unauthorized),
                          "expected 401 for #{verb} #{path}, got #{response.status}"
    end
  end

  %i[user operator_user refunder_user].each do |factory|
    it "returns 403 on every cartographer route for #{factory}" do
      api_login(FactoryBot.create(factory))

      cartographer_routes.each do |verb, path|
        public_send(verb.downcase, path, as: :json)
        expect(response).to have_http_status(:forbidden),
                            "expected 403 for #{factory} on #{verb} #{path}, got #{response.status}"
      end
    end
  end
end
