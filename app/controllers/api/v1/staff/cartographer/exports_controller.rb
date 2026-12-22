# frozen_string_literal: true

module Api
  module V1
    module Staff
      module Cartographer
        class ExportsController < BaseController
          LIST_COLUMNS = %i[
            id route_plan_id job_id export_type filename content_type byte_size expires_at created_at
          ].freeze

          before_action :load_route_plan, only: %i[index create]

          def index
            @exports = @route_plan.exports
                                  .where("expires_at > ?", Time.current)
                                  .select(*LIST_COLUMNS)
                                  .order(created_at: :desc, id: :desc)
                                  .limit(20)
                                  .to_a
          end

          def create
            export_type = params[:export_type].to_s
            unless ::Cartographer::Export::EXPORT_TYPES.include?(export_type)
              return render_errors("Invalid export type", code: "invalid_export_type")
            end

            name_mode = params[:name_mode].presence || "natural"
            unless %w[natural library].include?(name_mode)
              return render_errors("Invalid name_mode", code: "invalid_name_mode")
            end

            route_ids = parse_route_ids(params[:route_ids])
            return if performed?

            result = ::Cartographer::EnqueueJob.call(
              worker_class: Workers::Cartographer::GeneratePdf,
              job_type: "export_#{export_type}",
              user: current_user,
              route_plan: @route_plan,
              payload: {
                "route_plan_id" => @route_plan.id,
                "export_type" => export_type,
                "name_mode" => name_mode,
                "include_unfinalized" => ActiveModel::Type::Boolean.new.cast(params[:include_unfinalized]) == true,
                "route_ids" => route_ids
              }.compact,
              metadata: {
                "route_plan_id" => @route_plan.id,
                "export_type" => export_type
              }
            )
            render_enqueue_result(result)
          end

          def download
            export = ::Cartographer::Export.find(params[:id])
            if export.expires_at <= Time.current
              return render_errors("Export has expired", status: :gone, code: "export_expired")
            end

            response.headers["X-Content-Type-Options"] = "nosniff"
            expires_in 5.minutes, public: false
            send_data export.data,
                      type: export.content_type,
                      filename: export.filename,
                      disposition: "attachment"
          end

          private

          def parse_route_ids(raw)
            return nil if raw.nil?

            unless raw.is_a?(Array)
              render_errors("route_ids must be an array", status: :unprocessable_entity, code: "invalid_route_ids")
              return nil
            end

            parsed = raw.map { |val| Integer(val.to_s, 10, exception: false) }
            if parsed.any?(&:nil?)
              render_errors("route_ids must contain integers", status: :unprocessable_entity, code: "invalid_route_ids")
              return nil
            end

            parsed.uniq
          end
        end
      end
    end
  end
end
