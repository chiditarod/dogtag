# frozen_string_literal: true

json.exports @exports do |export|
  json.partial! "api/v1/staff/cartographer/exports/export", export: export
end
