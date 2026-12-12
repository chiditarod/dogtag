# frozen_string_literal: true

require "spec_helper"

# Runs in front of the same static file server production uses, over a throwaway public/ folder.
describe SpaAssetCacheHeaders do
  let(:root) { Dir.mktmpdir }
  let(:rails_app) { ->(_env) { [200, { "content-type" => "application/json" }, ["{}"]] } }
  let(:app) { described_class.new(ActionDispatch::Static.new(rails_app, root)) }

  before do
    FileUtils.mkdir_p(File.join(root, "register", "assets"))
    File.write(File.join(root, "register", "index.html"), "<!doctype html><title>SPA</title>")
    File.write(File.join(root, "register", "assets", "index-abc123.js"), "console.log('spa');")
    File.binwrite(File.join(root, "register", "assets", "index-abc123.js.br"), "brotli bytes")
    File.write(File.join(root, "register", "logo.png"), "png")
  end

  after { FileUtils.remove_entry(root) }

  def request(path, headers = {}) = Rack::MockRequest.new(app).get(path, headers)

  it "lets browsers keep a hashed asset for a year, compressed copy included" do
    plain = request("/register/assets/index-abc123.js")
    expect(plain.status).to eq(200)
    expect(plain.headers["cache-control"]).to eq("public, max-age=31536000, immutable")

    compressed = request("/register/assets/index-abc123.js", "HTTP_ACCEPT_ENCODING" => "gzip, br")
    expect(compressed.headers["content-encoding"]).to eq("br")
    expect(compressed.body).to eq("brotli bytes")
    expect(compressed.headers["cache-control"]).to eq("public, max-age=31536000, immutable")
    expect(compressed.headers["vary"]).to eq("accept-encoding")
  end

  it "makes browsers revalidate the SPA shell" do
    %w[/register /register/ /register/index.html].each do |path|
      response = request(path)
      expect(response.status).to eq(200)
      expect(response.body).to include("<title>SPA</title>")
      expect(response.headers["cache-control"]).to eq("no-cache")
    end
  end

  it "leaves a missing asset, other SPA files and the rest of the app alone" do
    missing = Rack::MockRequest.new(described_class.new(->(_env) { [404, {}, []] })).get("/register/assets/gone.js")
    expect(missing.status).to eq(404)
    expect(missing.headers["cache-control"]).to be_nil

    expect(request("/register/logo.png").headers["cache-control"]).to be_nil
    expect(request("/api/v1/races").headers["cache-control"]).to be_nil
  end

  it "keeps a cache-control the app already set on an HTML page" do
    app = described_class.new(->(_env) { [200, { "content-type" => "text/html", "cache-control" => "private" }, [""]] })

    expect(Rack::MockRequest.new(app).get("/register/teams/1").headers["cache-control"]).to eq("private")
  end
end
