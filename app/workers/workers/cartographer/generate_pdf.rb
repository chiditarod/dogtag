# frozen_string_literal: true

module Workers
  module Cartographer
    class GeneratePdf
      include Sidekiq::Worker
      include Workers::Common

      MAX_ROUTES_PER_PDF = 80

      sidekiq_options queue: :cartographer,
                      retry: 0,
                      lock: :until_executed,
                      lock_ttl: 2.hours.to_i,
                      lock_args_method: :lock_args,
                      on_conflict: :log

      def self.lock_args(args)
        payload = args.first.is_a?(Hash) ? args.first : {}
        [payload["route_plan_id"], payload["export_type"]]
      end

      def run(payload, _log = {})
        job = ::Cartographer::Job.find(payload.fetch("job_id"))
        plan = ::Cartographer::RoutePlan.includes(:logo, race: :cartographer_logo).find(payload.fetch("route_plan_id"))
        export_type = payload.fetch("export_type")
        name_mode = payload["name_mode"] == "library" ? :library : :natural
        include_unfinalized = payload["include_unfinalized"] == true

        job.update!(status: "running", started_at: Time.current, progress: 0, total: 1,
                    message: "Generating #{export_type.tr("_", " ")}")

        pdf_bytes, filename, note = build_pdf(job, plan, export_type, payload, name_mode, include_unfinalized)
        ::Cartographer::Export.enforce_storage_cap!(incoming_bytes: pdf_bytes.bytesize)

        export = ::Cartographer::Export.create!(
          route_plan: plan,
          job: job,
          user_id: job.user_id,
          export_type: export_type,
          filename: filename,
          content_type: "application/pdf",
          data: pdf_bytes
        )

        message = "Generated #{filename}"
        message = "#{message} (#{note})" if note.present?
        job.update!(
          status: "completed",
          progress: job.total,
          total: job.total,
          finished_at: Time.current,
          message: message,
          metadata: job.metadata.merge(
            "export_id" => export.id,
            "filename" => export.filename,
            "byte_size" => export.byte_size
          )
        )
        log("complete", export_id: export.id, export_type: export_type, byte_size: export.byte_size)
      rescue StandardError => e
        scrubbed = ::Cartographer::GoogleApiClient.scrub_secrets(e.message)
        Rollbar.error(scrubbed, exception_class: e.class.name, job_id: job&.id)
        job&.update(status: "failed", finished_at: Time.current, message: scrubbed)
        log("failed", error: "#{e.class}: #{scrubbed}")
      end

      private

      def build_pdf(job, plan, export_type, payload, name_mode, include_unfinalized)
        case export_type
        when "route_pdf"
          build_route_pdf(job, plan, payload["route_ids"])
        when "timecard_pdf"
          build_timecard_pdf(plan, name_mode, include_unfinalized)
        when "checkin_card_pdf"
          build_checkin_card_pdf(plan, name_mode, include_unfinalized)
        else
          raise ArgumentError, "Unknown export type: #{export_type}"
        end
      end

      def build_route_pdf(job, plan, route_ids)
        scope = plan.routes.complete.includes(legs_routes: { leg: %i[start finish] })
        routes = if route_ids.present?
                   scope.where(id: route_ids).order(:id).to_a
                 else
                   scope.where(selected: true).order(:id).to_a
                 end
        raise "No routes available to export" if routes.empty?
        if routes.size > MAX_ROUTES_PER_PDF
          raise "Too many routes selected (#{routes.size}); maximum is #{MAX_ROUTES_PER_PDF} per PDF"
        end

        label = routes.size == 1 ? "route" : "routes"
        job.start!(total: routes.size, message: "Generating PDF for #{routes.size} #{label}...")
        pdf = ::Cartographer::RoutePdfService.call_batch(
          routes,
          logo_data: plan.effective_logo_data,
          on_route: ->(done, total) { job.tick!(message: "Rendered route #{done}/#{total}") }
        )
        filename = routes.size == 1 ? "route-#{routes.first.id}.pdf" : "route-plan-#{plan.id}-routes.pdf"
        [pdf, filename, nil]
      end

      def build_timecard_pdf(plan, name_mode, include_unfinalized)
        assignments = plan.team_assignments
                          .includes(:team, route: { legs_routes: { leg: %i[start finish] } })
                          .to_a
        assignments.select! { |a| a.team.finalized } unless include_unfinalized
        pairs = assignments.map { |a| { team: a.team, route: a.route } }

        raise "No assigned teams or extra timecards to export" if pairs.empty? && plan.extra_timecards.zero?

        assigned_finalized_count = assignments.count { |a| a.team.finalized }
        omitted_finalized = [plan.race.finalized_teams.count - assigned_finalized_count, 0].max
        note = omitted_finalized.positive? ? "#{omitted_finalized} finalized team(s) unassigned and omitted" : nil

        pdf = ::Cartographer::TimecardPdfService.call(
          route_plan: plan,
          team_route_pairs: pairs,
          extra_blank_count: plan.extra_timecards,
          name_mode: name_mode
        )
        [pdf, "route-plan-#{plan.id}-timecards.pdf", note]
      end

      def build_checkin_card_pdf(plan, name_mode, include_unfinalized)
        teams_scope = include_unfinalized ? plan.race.teams : plan.race.finalized_teams
        teams = teams_scope.select(:id, :race_id, :name, :assigned_team_number, :bib_number, :finalized).to_a

        raise "No teams or spare check-in cards to export" if teams.empty? && plan.blank_checkin_cards.zero?

        pdf = ::Cartographer::CheckinCardPdfService.call(
          route_plan: plan,
          teams: teams,
          blank_count: plan.blank_checkin_cards,
          name_mode: name_mode
        )
        [pdf, "route-plan-#{plan.id}-checkin-cards.pdf", nil]
      end
    end
  end
end
