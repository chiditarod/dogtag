# frozen_string_literal: true

module Cartographer
  class TimecardPdfService
    PAGE_WIDTH = 792
    PAGE_HEIGHT = 612
    MARGIN_TOP = 36
    MARGIN_RIGHT = 27
    MARGIN_BOTTOM = 36
    MARGIN_LEFT = 18
    GUTTER = 36
    CARD_INSET = 12
    CARD_WIDTH = ((PAGE_WIDTH - MARGIN_LEFT - MARGIN_RIGHT - GUTTER) / 2.0) - CARD_INSET
    CARD_HEIGHT = PAGE_HEIGHT - MARGIN_TOP - MARGIN_BOTTOM

    def self.call(route_plan:, team_route_pairs:, extra_blank_count: 0, name_mode: :natural)
      new(
        route_plan: route_plan,
        team_route_pairs: team_route_pairs,
        extra_blank_count: extra_blank_count,
        name_mode: name_mode
      ).generate
    end

    def initialize(route_plan:, team_route_pairs:, extra_blank_count:, name_mode:)
      @route_plan = route_plan
      @race_name = route_plan.race.name
      @logo_data = route_plan.effective_logo_data
      @team_route_pairs = team_route_pairs
      @extra_blank_count = extra_blank_count.to_i
      @name_mode = name_mode.to_sym
    end

    def generate
      require "prawn"

      cards = build_card_data
      pdf = Prawn::Document.new(
        page_size: [PAGE_WIDTH, PAGE_HEIGHT],
        margin: [MARGIN_TOP, MARGIN_RIGHT, MARGIN_BOTTOM, MARGIN_LEFT]
      )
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
      cards = []
      by_route = @team_route_pairs.group_by { |pair| pair[:route] }
      sorted_routes = by_route.keys.sort_by { |route| [route.name || "Route ##{route.id}", route.id] }

      sorted_routes.each do |route|
        pairs = by_route[route].sort_by { |pair| [pair[:team].display_number || Float::INFINITY, pair[:team].id] }
        pairs.each { |pair| cards << { team: pair[:team], route: route } }
      end

      @extra_blank_count.times { cards << { team: nil, route: nil } }
      cards
    end

    def render_card(pdf, card)
      route = card[:route]
      team = card[:team]
      stops = route ? route.ordered_stops.drop(1) : []
      num_rows = route ? stops.size : (@route_plan.num_stops + 1)
      dense = num_rows > 10

      TwoUpCardPdf.draw_card_logo(pdf, @logo_data, max_width: CARD_WIDTH, max_height: dense ? 36 : 60)
      race_box_h = dense ? 24 : 36
      pdf.text_box PdfFont.sanitize(pdf, @race_name),
                   at: [0, pdf.cursor], width: CARD_WIDTH, height: race_box_h,
                   size: dense ? 19 : 28, style: :bold, align: :center, overflow: :shrink_to_fit, min_font_size: 11
      pdf.move_down race_box_h + 2
      draw_team_header(pdf, team, dense: dense)
      draw_route_header(pdf, route)
      pdf.stroke_color "000000"
      pdf.line_width = 1.5
      pdf.stroke_horizontal_line 0, CARD_WIDTH, at: pdf.cursor
      pdf.move_down dense ? 2 : 3
      draw_checkpoints(pdf, stops, num_rows)
    end

    def draw_team_header(pdf, team, dense:)
      if team
        display = PdfFont.sanitize(pdf, @name_mode == :library ? team.library_name : team.name)
        name_font = dense ? 14 : 18
        max_name_h = dense ? 26 : 42
        measured_h = pdf.height_of(display, width: CARD_WIDTH, size: name_font, style: :bold)
        name_h = [measured_h + 2, max_name_h].min
        pdf.text_box display, at: [0, pdf.cursor], width: CARD_WIDTH, height: name_h,
                              size: name_font, style: :bold, overflow: :shrink_to_fit, min_font_size: 8
        pdf.move_down name_h + (dense ? 1 : 2)
        pdf.text "Team ##{team.display_number || "-"}", size: dense ? 11 : 14, style: :bold
      else
        y_pos = pdf.cursor
        label = "Team Name: "
        font_sz = dense ? 14 : 18
        label_w = pdf.width_of(label, size: font_sz, style: :bold)
        pdf.draw_text label, at: [0, y_pos - font_sz], size: font_sz, style: :bold
        pdf.line_width = 0.75
        pdf.stroke { pdf.line [label_w, y_pos - font_sz - 2], [CARD_WIDTH - 10, y_pos - font_sz - 2] }
        pdf.move_down font_sz + 4
        pdf.text "Team #", size: dense ? 11 : 14, style: :bold
      end
    end

    def draw_route_header(pdf, route)
      if route
        label = PdfFont.sanitize(pdf, route.name.presence || "Route ##{route.id}")
        pdf.text_box label, at: [0, pdf.cursor], width: CARD_WIDTH, height: 18,
                            size: 12, color: "000000", overflow: :truncate
        pdf.move_down 18
      else
        y_pos = pdf.cursor
        label = "Route: "
        label_w = pdf.width_of(label, size: 12)
        pdf.draw_text label, at: [0, y_pos - 12], size: 12, color: "000000"
        pdf.line_width = 1.0
        pdf.stroke { pdf.line [label_w, y_pos - 14], [CARD_WIDTH - 10, y_pos - 14] }
        pdf.move_down 16
      end
    end

    def draw_checkpoints(pdf, stops, num_rows)
      return if num_rows.zero?

      available = [pdf.cursor - 6.0, num_rows * 14.0].max
      row_height = available / num_rows.to_f
      style = checkpoint_style(row_height)

      num_rows.times do |index|
        draw_checkpoint_row(pdf, index, num_rows, stops[index], row_height, style)
      end
    end

    def checkpoint_style(row_height)
      if row_height >= 46.0
        top_pad = 6.0
        stop_band = 19.0
        { num_font: 24, stop_font: 14, label_font: 11, top_pad: top_pad, stop_band: stop_band, num_col: 48,
          time_label_w: 65, box_h: (row_height - top_pad - stop_band - 5.0).clamp(16.0, 34.0) }
      elsif row_height >= 34.0
        top_pad = 4.0
        stop_band = 13.0
        { num_font: 16, stop_font: 10.5, label_font: 9, top_pad: top_pad, stop_band: stop_band, num_col: 36,
          time_label_w: 50, box_h: (row_height - top_pad - stop_band - 3.5).clamp(13.5, 24.0) }
      else
        top_pad = 2.0
        stop_band = 9.0
        { num_font: 10.5, stop_font: 7.5, label_font: 6.5, top_pad: top_pad, stop_band: stop_band, num_col: 26,
          time_label_w: 36, box_h: (row_height - top_pad - stop_band - 2.0).clamp(9.5, 16.0) }
      end
    end

    def draw_checkpoint_row(pdf, index, num_rows, stop, row_height, style)
      is_finish = index == num_rows - 1
      y_pos = pdf.cursor
      content_y = y_pos - style[:top_pad]
      right_x = style[:num_col] + 2
      right_width = CARD_WIDTH - right_x

      pdf.fill_color "000000"
      pdf.text_box(is_finish ? "FIN" : (index + 1).to_s,
                   at: [0, content_y], width: style[:num_col], height: row_height - style[:top_pad],
                   size: style[:num_font], style: :bold, valign: :center,
                   overflow: :shrink_to_fit, min_font_size: 6)

      if stop
        pdf.text_box PdfFont.sanitize(pdf, stop.name),
                     at: [right_x, content_y], width: right_width, height: style[:stop_band],
                     size: style[:stop_font], style: :bold, color: "000000",
                     overflow: :shrink_to_fit, min_font_size: 6
      end

      draw_time_boxes(pdf, right_x, content_y - style[:stop_band], right_width, style, is_finish)

      next_y = y_pos - row_height
      if index < num_rows - 1
        pdf.stroke_color "000000"
        pdf.line_width = 0.75
        pdf.stroke_horizontal_line 0, CARD_WIDTH, at: next_y + 1
      end
      pdf.move_cursor_to next_y
    end

    def draw_time_boxes(pdf, right_x, box_y, right_width, style, is_finish)
      half = (right_width - 8) / 2.0
      in_box_width = half - style[:time_label_w]

      pdf.stroke_color "000000"
      pdf.line_width = 1.2
      pdf.text_box "TiME iN:", at: [right_x, box_y], width: style[:time_label_w], height: style[:box_h],
                               size: style[:label_font], style: :bold, valign: :center,
                               overflow: :shrink_to_fit, min_font_size: 5
      pdf.stroke_rectangle [right_x + style[:time_label_w], box_y], in_box_width, style[:box_h]

      return if is_finish

      out_x = right_x + half + 8
      pdf.text_box "TiME OUT:", at: [out_x, box_y], width: style[:time_label_w], height: style[:box_h],
                                size: style[:label_font], style: :bold, valign: :center,
                                overflow: :shrink_to_fit, min_font_size: 5
      pdf.stroke_rectangle [out_x + style[:time_label_w], box_y], in_box_width, style[:box_h]
    end
  end
end
