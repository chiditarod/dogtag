# frozen_string_literal: true

# Cache headers for the registration SPA's files, which ActionDispatch::Static serves from
# public/register without any (production sets no public_file_server.headers, and that setting
# would apply to every public file alike).
#
# - /register/assets/* are Vite's content-hashed files: a new build gets new names, so browsers
#   may keep them for a year and never revalidate.
# - The SPA shell (index.html, served by Static at /register and /register/) must be revalidated
#   on every load, or a browser could keep an old shell that names assets a deploy removed.
#
# Not in the middleware stack until the owner approves these lines in config/environments/production.rb
# (the require is needed: autoloading is not set up yet when environment files run):
#   require Rails.root.join("lib/spa_asset_cache_headers").to_s
#   config.middleware.insert_before 0, SpaAssetCacheHeaders
class SpaAssetCacheHeaders
  ASSETS_PREFIX = "/register/assets/"
  SPA_PREFIX = "/register"
  IMMUTABLE = "public, max-age=31536000, immutable"
  REVALIDATE = "no-cache"

  def initialize(app)
    @app = app
  end

  def call(env)
    status, headers, body = @app.call(env)
    path = env["PATH_INFO"].to_s
    if path.start_with?(ASSETS_PREFIX)
      set_cache_control(headers, IMMUTABLE) if [200, 304].include?(status)
    elsif spa_path?(path) && header_key(headers, "cache-control").nil? &&
          headers[header_key(headers, "content-type")].to_s.start_with?("text/html")
      set_cache_control(headers, REVALIDATE)
    end
    [status, headers, body]
  end

  private

  def spa_path?(path) = path == SPA_PREFIX || path.start_with?("#{SPA_PREFIX}/")

  # Rack 2 apps (Rack::Files among them) use mixed-case header names; Rack 3 wants lowercase.
  def header_key(headers, name) = headers.each_key.find { |key| key.casecmp?(name) }

  def set_cache_control(headers, value)
    headers[header_key(headers, "cache-control") || "cache-control"] = value
  end
end
