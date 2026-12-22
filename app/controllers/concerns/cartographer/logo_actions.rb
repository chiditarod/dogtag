# frozen_string_literal: true

module Cartographer
  module LogoActions
    extend ActiveSupport::Concern

    def self.versioned_url(path, updated_at)
      return nil if path.nil? || updated_at.nil?

      "#{path}?v=#{updated_at.utc.strftime("%Y%m%d%H%M%S%6N")}"
    end

    def show
      stream_logo(find_logo!)
    end

    def update
      upsert_logo(find_or_build_logo, params[:logo])
    end

    def destroy
      destroy_logo(find_logo)
    end

    private

    def stream_logo(logo)
      response.headers["X-Content-Type-Options"] = "nosniff"
      expires_in 5.minutes, public: false
      send_data logo.data, type: logo.content_type, disposition: "inline", filename: logo.filename
    end

    def upsert_logo(logo, file)
      unless file.is_a?(ActionDispatch::Http::UploadedFile)
        return render_errors("Logo file is required", status: :bad_request)
      end

      if file.size > ::Cartographer::LogoAttachment::MAX_BYTE_SIZE
        return render_errors(
          "Logo must be 5 MB or smaller", status: :unprocessable_entity, code: "logo_too_large"
        )
      end

      logo.update!(
        filename: file.original_filename.presence || "logo",
        content_type: file.content_type.to_s,
        data: file.read.b
      )

      render json: {
        has_logo: true,
        filename: logo.filename,
        content_type: logo.content_type,
        byte_size: logo.byte_size
      }
    end

    def destroy_logo(logo)
      logo&.destroy!
      head :no_content
    end
  end
end
