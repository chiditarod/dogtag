# frozen_string_literal: true

json.id export.id
json.route_plan_id export.route_plan_id
json.job_id export.job_id
json.export_type export.export_type
json.filename export.filename
json.content_type export.content_type
json.byte_size export.byte_size
json.download_url "/api/v1/staff/cartographer/exports/#{export.id}/download"
json.expires_at export.expires_at&.iso8601
json.created_at export.created_at&.iso8601
