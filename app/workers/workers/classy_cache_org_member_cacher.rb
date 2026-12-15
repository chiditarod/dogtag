# Copyright (C) 2013 Devin Breen
# This file is part of dogtag <https://github.com/chiditarod/dogtag>.
#
# dogtag is free software: you can redistribute it and/or modify
# it under the terms of the GNU General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# dogtag is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with dogtag.  If not, see <http://www.gnu.org/licenses/>.
module Workers
  class ClassyCacheOrgMemberCacher
    include Sidekiq::Worker
    include Workers::Common

    # run this cronjob no more frequently than this. See config/schedule.yaml
    LOCK_TTL = 15.minutes.to_i

    sidekiq_options queue: :default, retry: false, backtrace: true
    sidekiq_options failures: true
    sidekiq_options lock: :until_expired, lock_ttl: LOCK_TTL,
                    on_conflict: { client: :log, server: :reject }

    # fetch all organization supporters from classy api and cache them. Each
    # page is written as it arrives, so a run never holds more than one page
    # of records in memory. Rows are insert-only (an existing row is skipped),
    # so a run that fails partway keeps what it stored and the next run
    # continues from there.
    def run(job, log={})
      cc = ClassyClient.new

      orgs = ENV.fetch("CLASSY_ORGS","")
      if orgs == ""
        log("no org ids found in CLASSY_ORGS")
        return
      end

      stored = 0
      orgs.split(",").each do |org_id|
        page = 0
        cc.with_supporters(org_id) do |data|
          page += 1
          log("fetched org supporter records", {page: page}, :debug)
          stored += store_page(org_id, data, log)
        end
        log("classy api fetch complete", {org_id: org_id, pages: page})
      end

      log("inserted records into db", {size: stored})
    end

    private

    # Validates each complete record with the model, then bulk-inserts the
    # valid ones, skipping rows that already exist (unique index on email,
    # member id and classy updated_at). Returns the number of rows sent.
    def store_page(org_id, data, log)
      rows = data.filter_map do |item|
        # we only care about org supporter records that are complete
        # TODO: it's debatable that we need the classy updated_at if we can assume that member ids are monotonicly increasing. however, it's safer to sort by updated_at to protect against classy changing their API.
        if item["member_id"].nil? || item["email_address"].nil? || item["updated_at"].nil?
          log("skipping record; missing data", {}, :debug)
          next
        end

        record = ClassyCacheOrgMember.new(
          classy_org_id: org_id.to_i, email: item["email_address"],
          classy_member_id: item["member_id"], classy_updated_at: item["updated_at"]
        )
        next unless record.valid?

        # Classy sends UTC; the model would parse the string in Time.zone.
        record.attributes.slice("classy_org_id", "email", "classy_member_id")
              .merge("classy_updated_at" => Time.find_zone!("UTC").parse(item["updated_at"]))
      end
      return 0 if rows.empty?

      # every row was validated above (insert_all itself skips validations)
      ClassyCacheOrgMember.insert_all(rows, unique_by: :index_classy_org_members) # rubocop:disable Rails/SkipsModelValidations
      rows.size
    end
  end
end
