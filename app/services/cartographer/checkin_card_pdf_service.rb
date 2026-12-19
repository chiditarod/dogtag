# frozen_string_literal: true

module Cartographer
  class CheckinCardPdfService
    PAGE_WIDTH = 792
    PAGE_HEIGHT = 612
    MARGIN = 36
    GUTTER = 36
    CARD_INSET = 12
    CARD_WIDTH = ((PAGE_WIDTH - (MARGIN * 2) - GUTTER) / 2.0) - CARD_INSET
    CARD_HEIGHT = PAGE_HEIGHT - (MARGIN * 2)

    def self.call(route_plan:, teams:, blank_count: 0, name_mode: :natural)
      new(route_plan: route_plan, teams: teams, blank_count: blank_count, name_mode: name_mode).generate
    end

    def self.format_notes(raw)
      escaped = raw.to_s.strip.gsub(/[&<>]/, "&" => "&amp;", "<" => "&lt;", ">" => "&gt;")
      lines = escaped.lines.map do |line|
        stripped = line.chomp
        if stripped.match?(/\A\#{1,6}\s+/)
          "<b>#{stripped.sub(/\A\#{1,6}\s+/, "")}</b>"
        else
          stripped.gsub(/\*\*(.+?)\*\*/, '<b>\1</b>')
        end
      end
      lines.join("\n")
    end

    def initialize(route_plan:, teams:, blank_count:, name_mode:)
      @route_plan = route_plan
      @race_name = route_plan.race.name
      @logo_data = route_plan.effective_logo_data
      @teams = teams
      @blank_count = blank_count.to_i
      @name_mode = name_mode.to_sym
    end

    def generate
      require "prawn"

      cards = build_card_data
      pdf = Prawn::Document.new(page_size: [PAGE_WIDTH, PAGE_HEIGHT], margin: MARGIN)
      PdfFont.apply!(pdf)

      cards.each_slice(2).with_index do |pair, page_index|
        pdf.start_new_page if page_index.positive?
        if pair.size == 2
          TwoUpCardPdf.draw_center_cut_guide(
            pdf,
            left_card_right: CARD_INSET + CARD_WIDTH,
            right_card_left: CARD_WIDTH + CARD_INSET + GUTTER
          )
        end

        pair.each_with_index do |card, slot|
          x_offset = slot.zero? ? CARD_INSET : CARD_WIDTH + CARD_INSET + GUTTER
          pdf.bounding_box([x_offset, pdf.bounds.top], width: CARD_WIDTH, height: CARD_HEIGHT) do
            render_card(pdf, card)
          end
        end
      end

      pdf.render
    end

    private

    def build_card_data
      sorted = @teams.sort_by { |team| [team.display_number || Float::INFINITY, team.id] }
      cards = sorted.map { |team| { team: team } }
      @blank_count.times { cards << { team: nil } }
      cards
    end

    def render_card(pdf, card)
      TwoUpCardPdf.draw_card_logo(pdf, @logo_data, max_width: CARD_WIDTH, max_height: 48)
      pdf.text_box PdfFont.sanitize(pdf, @race_name),
                   at: [0, pdf.cursor], width: CARD_WIDTH, height: 30,
                   size: 22, style: :bold, align: :center, overflow: :shrink_to_fit, min_font_size: 11
      pdf.move_down 32
      pdf.text "Checkin Card", size: 14, align: :center
      pdf.move_down 6
      render_team_info(pdf, card[:team])
      pdf.stroke_color "000000"
      pdf.line_width = 1.5
      pdf.stroke_horizontal_line 0, CARD_WIDTH, at: pdf.cursor
      pdf.move_down 6
      render_notes(pdf)
      pdf.move_down 8
      render_collection_grid(pdf)
    end

    def render_team_info(pdf, team)
      if team
        display = PdfFont.sanitize(pdf, @name_mode == :library ? team.library_name : team.name)
        pdf.text_box display, at: [0, pdf.cursor], width: CARD_WIDTH, height: 52,
                              size: 24, style: :bold, align: :center,
                              overflow: :shrink_to_fit, min_font_size: 9
        pdf.move_down 54
        pdf.text "Team ##{team.display_number || "-"}", size: 20, style: :bold, align: :center
      else
        y = pdf.cursor
        pdf.line_width = 0.75
        pdf.stroke { pdf.line [CARD_WIDTH * 0.15, y - 14], [CARD_WIDTH * 0.85, y - 14] }
        pdf.move_down 22

        y = pdf.cursor
        label = "Team #"
        label_w = pdf.width_of(label, size: 20, style: :bold)
        center_x = (CARD_WIDTH - label_w - 80) / 2.0
        pdf.draw_text label, at: [center_x, y - 20], size: 20, style: :bold
        pdf.stroke { pdf.line [center_x + label_w, y - 22], [center_x + label_w + 80, y - 22] }
        pdf.line_width = 1
        pdf.move_down 24
      end
    end

    def render_notes(pdf)
      note = @route_plan.checkin_card_content.to_s.strip
      return if note.empty?

      formatted = self.class.format_notes(PdfFont.sanitize(pdf, note))
      needed = pdf.height_of(formatted, width: CARD_WIDTH, size: 8, inline_format: true) + 4
      box_h = needed.clamp(16, 145)
      pdf.move_down 4
      pdf.text_box formatted, at: [0, pdf.cursor], width: CARD_WIDTH, height: box_h,
                              size: 8, color: "000000", align: :center,
                              inline_format: true, overflow: :shrink_to_fit, min_font_size: 6
      pdf.move_down box_h
    end

    def render_collection_grid(pdf)
      col_labels = %w[Toiletries Food Money]
      label_w = 72
      gap = 8
      header_h = 18
      data_col_w = (CARD_WIDTH - label_w - (gap * 4)) / 3.0
      available = pdf.cursor - header_h - (gap * 3) - 14
      cell_h = (available / 3.0).clamp(24, 110)
      y = pdf.cursor

      col_labels.each_with_index do |label, index|
        x = label_w + gap + (index * (data_col_w + gap))
        pdf.text_box label, at: [x, y], width: data_col_w, height: header_h,
                            size: 11, style: :bold, align: :center, valign: :bottom
      end
      y -= header_h + gap

      render_grid_row(pdf, "Pre-Event", y, label_w, data_col_w, cell_h, gap)
      y -= cell_h + gap
      render_grid_row(pdf, "Day-Of", y, label_w, data_col_w, cell_h, gap)
      y -= cell_h + 6

      pdf.stroke_color "000000"
      pdf.line_width = 2.0
      pdf.stroke { pdf.line [label_w, y], [CARD_WIDTH, y] }
      y -= 6

      render_grid_row(pdf, "Total", y, label_w, data_col_w, cell_h, gap)
      pdf.line_width = 1
    end

    def render_grid_row(pdf, label, y_pos, label_w, col_w, cell_h, gap)
      pdf.text_box label, at: [0, y_pos], width: label_w, height: cell_h,
                          size: 11, style: :bold, valign: :center

      3.times do |index|
        x = label_w + gap + (index * (col_w + gap))
        pdf.fill_color "FFFFFF"
        pdf.fill_rounded_rectangle [x, y_pos], col_w, cell_h, 4
        pdf.fill_color "000000"
        pdf.stroke_color "000000"
        pdf.line_width = 1.2
        pdf.stroke_rounded_rectangle [x, y_pos], col_w, cell_h, 4
      end
    end
  end
end
