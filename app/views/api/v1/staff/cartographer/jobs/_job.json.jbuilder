# frozen_string_literal: true

json.id job.id
json.route_plan_id job.route_plan_id
json.job_type job.job_type
json.status job.status
json.progress job.progress
json.total job.total
json.percent_complete job.percent_complete
json.message job.message
json.metadata job.metadata
json.started_at job.started_at&.iso8601
json.finished_at job.finished_at&.iso8601
json.created_at job.created_at&.iso8601
json.updated_at job.updated_at&.iso8601
