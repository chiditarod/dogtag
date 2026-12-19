# frozen_string_literal: true

json.jobs @jobs, partial: "api/v1/staff/cartographer/jobs/job", as: :job
