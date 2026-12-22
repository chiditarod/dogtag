# frozen_string_literal: true

module Cartographer
  class RoutePdfService
    PAGE_WIDTH = 612.0
    PAGE_HEIGHT = 792.0
    MARGIN = 32.0
    CONTENT_WIDTH = PAGE_WIDTH - (MARGIN * 2)
    HDR_TOP = PAGE_HEIGHT - 26.0
    HDR_HEIGHT = 64.0
    FOOTER_RULE_Y = 26.0
    FOOTER_RESERVE = 36.0
    LEGEND_HEIGHT = 22.0
    SECTION_GAP = 14.0
    TABLE_HDR_HEIGHT = 20.0
    TABLE_TITLE_HEIGHT = 14.0
    TOTAL_ROW_HEIGHT = 28.0
    MILEAGE_BOX_WIDTH = 132.0
    MIN_ROW_HEIGHT = 12.0
    COLUMNS = [
      { label: "STOP",           w: 44.0,  align: :center },
      { label: "VENUE",          w: 170.0, align: :left },
      { label: "STREET ADDRESS", w: 194.0, align: :left },
      { label: "LEG",            w: 70.0,  align: :right },
      { label: "TOTAL",          w: 70.0,  align: :right }
    ].freeze

    def self.call(route, logo_data: nil)
      new(route, logo_data: logo_data).generate
    end

    def self.call_batch(routes, logo_data: nil, on_route: nil)
      if routes.size == 1
        pdf_bytes = call(routes.first, logo_data: logo_data)
        on_route&.call(1, 1)
        return pdf_bytes
      end

      require "prawn"

      pdf = Prawn::Document.new(page_size: "LETTER", margin: 0)
      PdfFont.apply!(pdf)
      total_pages = routes.size
      routes.each_with_index do |route, index|
        pdf.start_new_page if index.positive?
        new(route, logo_data: logo_data).render_page(pdf, page_num: index + 1, total_pages: total_pages)
        on_route&.call(index + 1, total_pages)
      end
      pdf.render
    end

    def initialize(route, logo_data: nil)
      @route = route
      @route_plan = route.route_plan
      @race_name = @route_plan.race.name
      @plan_name = @route_plan.name
      @unit = @route_plan.distance_unit.to_s
      @logo_data = logo_data
    end

    def generate
      require "prawn"

      pdf = Prawn::Document.new(page_size: "LETTER", margin: 0)
      PdfFont.apply!(pdf)
      render_page(pdf, page_num: 1, total_pages: 1)
      pdf.render
    end

    def render_page(pdf, page_num: 1, total_pages: 1)
      legs = @route.ordered_legs
      stop_count = legs.empty? ? 0 : legs.size + 1
      notes_text = sanitize_notes(pdf)
      metrics = compute_layout_metrics(pdf, legs, stop_count, notes_text)

      rule_y = draw_header(pdf, legs.size, stop_count)
      cursor_y = rule_y - SECTION_GAP
      cursor_y = draw_map_section(pdf, cursor_y, metrics[:max_map_h], stop_count)
      if legs.empty?
        draw_notes_box(pdf, cursor_y - 12.0, notes_text, metrics[:notes_h]) if notes_text.present?
        draw_footer(pdf, page_num, total_pages)
      else
        draw_itinerary_pages(pdf, cursor_y, legs, metrics, notes_text, page_num, total_pages)
      end
    end

    private

    def sanitize_notes(pdf)
      raw = @route.notes.to_s.strip
      return nil if raw.empty?

      PdfFont.sanitize(pdf, raw).presence
    end

    def compute_layout_metrics(pdf, legs, stop_count, notes_text)
      row_h = if stop_count <= 7
                25.0
              elsif stop_count <= 10
                20.0
              else
                16.5
              end
      notes_h = notes_text.present? ? measure_notes_height(pdf, notes_text) : 0.0
      notes_block_h = notes_h.positive? ? notes_h + 12.0 : 0.0
      rule_y = HDR_TOP - HDR_HEIGHT

      if legs.any? && stop_count > 10
        chrome_h = TABLE_TITLE_HEIGHT + TABLE_HDR_HEIGHT + TOTAL_ROW_HEIGHT + notes_block_h + FOOTER_RESERVE
        room = (rule_y - SECTION_GAP) - chrome_h
        max_row_h = (room / stop_count.to_f)
        row_h = max_row_h.clamp(MIN_ROW_HEIGHT, row_h) if max_row_h < row_h
      end

      table_h = legs.empty? ? 0.0 : TABLE_TITLE_HEIGHT + TABLE_HDR_HEIGHT + (stop_count * row_h) + TOTAL_ROW_HEIGHT
      max_map_h = (rule_y - SECTION_GAP) - LEGEND_HEIGHT - table_h - notes_block_h - FOOTER_RESERVE - SECTION_GAP
      { row_h: row_h, notes_h: notes_h, max_map_h: max_map_h }
    end

    def measure_notes_height(pdf, notes_text)
      needed = pdf.height_of(notes_text, width: CONTENT_WIDTH - 26.0, size: 8.4, leading: 2) + 24.0
      needed.clamp(44.0, 84.0)
    end

    def draw_header(pdf, leg_count, stop_count)
      logo_w = draw_logo(pdf)
      text_x = logo_w.positive? ? MARGIN + logo_w + 12.0 : MARGIN
      text_w = (PAGE_WIDTH - MARGIN - MILEAGE_BOX_WIDTH - 12.0) - text_x

      pdf.fill_color "000000"
      title = PdfFont.sanitize(pdf, @route.name.presence || "Route ##{@route.id}")
      subtitle = PdfFont.sanitize(pdf, "#{@race_name}  |  #{@plan_name}")
      pdf.text_box title, at: [text_x, HDR_TOP - 10.0], width: text_w, height: 26.0,
                          size: 19, style: :bold, overflow: :shrink_to_fit, min_font_size: 10
      pdf.fill_color "111111"
      pdf.text_box subtitle, at: [text_x, HDR_TOP - 37.0], width: text_w, height: 16.0,
                             size: 10, overflow: :shrink_to_fit, min_font_size: 8

      draw_mileage_box(pdf, leg_count, stop_count)

      rule_y = HDR_TOP - HDR_HEIGHT
      pdf.stroke_color "000000"
      pdf.line_width = 2.5
      pdf.stroke_line [MARGIN, rule_y], [PAGE_WIDTH - MARGIN, rule_y]
      rule_y
    end

    def draw_logo(pdf)
      return 0 if @logo_data.blank?

      info = pdf.image StringIO.new(@logo_data), at: [MARGIN, HDR_TOP - 4.0], fit: [54, 54]
      info.scaled_width
    rescue StandardError
      0
    end

    def draw_mileage_box(pdf, leg_count, stop_count)
      box_x = PAGE_WIDTH - MARGIN - MILEAGE_BOX_WIDTH
      pdf.stroke_color "000000"
      pdf.line_width = 2.0
      pdf.stroke_rectangle [box_x, HDR_TOP - 4.0], MILEAGE_BOX_WIDTH, 52.0

      pdf.fill_color "000000"
      total_label = format("%.2f %s", @route.distance, @unit)
      pdf.text_box total_label, at: [box_x + 4.0, HDR_TOP - 10.0], width: MILEAGE_BOX_WIDTH - 8.0, height: 24.0,
                                align: :center, size: 17, style: :bold, overflow: :shrink_to_fit, min_font_size: 10
      meta = "#{leg_count} #{leg_count == 1 ? "LEG" : "LEGS"}  |  #{stop_count} #{stop_count == 1 ? "STOP" : "STOPS"}"
      pdf.text_box meta, at: [box_x + 2.0, HDR_TOP - 36.0], width: MILEAGE_BOX_WIDTH - 4.0, height: 12.0,
                         align: :center, size: 7.5, style: :bold
    end

    def draw_map_section(pdf, top_y, max_map_h, stop_count)
      return top_y if max_map_h < 60.0

      result = fetch_map_data
      return top_y if result.blank?

      map_h = max_map_h.clamp(60.0, 342.0)
      map_w = map_h * (4.0 / 3.0)
      if map_w > CONTENT_WIDTH
        map_w = CONTENT_WIDTH
        map_h = map_w * 0.75
      end
      map_x = (PAGE_WIDTH - map_w) / 2.0

      return top_y unless render_map_image(pdf, result, map_x, top_y, map_w, map_h)

      pdf.stroke_color "000000"
      pdf.line_width = 1.5
      pdf.stroke_rectangle [map_x, top_y], map_w, map_h
      draw_map_legend(pdf, map_x, top_y - map_h - 12.0, map_w, stop_count)
      top_y - map_h - LEGEND_HEIGHT - 8.0
    end

    def fetch_map_data
      Cartographer::RouteMapFetcher.call(@route)&.data
    rescue StandardError
      nil
    end

    def render_map_image(pdf, data, map_x, top_y, map_w, map_h)
      pdf.image StringIO.new(data), at: [map_x, top_y], fit: [map_w, map_h]
      true
    rescue StandardError
      false
    end

    def draw_map_legend(pdf, map_x, leg_y, map_w, stop_count)
      draw_bw_badge(pdf, map_x + 10.0, leg_y, 5.5, :start, "S", font_size: 5.5)
      pdf.fill_color "000000"
      pdf.text_box "= Start", at: [map_x + 20.0, leg_y + 4.5], width: 52.0, height: 10.0, size: 7.5, style: :bold

      cursor_x = map_x + 80.0
      if stop_count > 2
        draw_bw_badge(pdf, cursor_x, leg_y, 5.5, :stop, "1", font_size: 5.5)
        last_lbl = Cartographer::RouteMapFetcher.marker_label(stop_count - 3) || (stop_count - 2).to_s
        cp_text = stop_count == 3 ? "= Checkpoint (1)" : "= Checkpoints (1-#{last_lbl})"
        pdf.text_box cp_text, at: [cursor_x + 10.0, leg_y + 4.5], width: 112.0, height: 10.0, size: 7.5, style: :bold
        cursor_x += 126.0
      end

      draw_bw_badge(pdf, cursor_x, leg_y, 5.5, :finish, "F", font_size: 5.5)
      pdf.text_box "= Finish", at: [cursor_x + 10.0, leg_y + 4.5], width: 56.0, height: 10.0, size: 7.5, style: :bold
      pdf.text_box "Line = stop sequence", at: [map_x + map_w - 130.0, leg_y + 4.5], width: 130.0, height: 10.0,
                                           size: 7.5, align: :right
    end

    def draw_itinerary_pages(pdf, top_y, legs, metrics, notes_text, page_num, total_pages)
      rows = build_itinerary_rows(legs)
      row_h = metrics[:row_h]
      notes_block_h = metrics[:notes_h].positive? ? metrics[:notes_h] + 12.0 : 0.0
      bottom_limit = FOOTER_RULE_Y + 10.0
      remaining = rows
      first_page = true
      cur_top = top_y

      loop do
        pdf.fill_color "000000"
        heading = first_page ? "ROUTE ITINERARY" : "ROUTE ITINERARY (CONTINUED)"
        pdf.text_box heading, at: [MARGIN, cur_top], width: CONTENT_WIDTH, height: TABLE_TITLE_HEIGHT,
                              size: 9, style: :bold
        hdr_y = cur_top - TABLE_TITLE_HEIGHT
        draw_table_header(pdf, hdr_y)
        row_y = hdr_y - TABLE_HDR_HEIGHT

        usable_all = row_y - bottom_limit - TOTAL_ROW_HEIGHT - notes_block_h
        if (remaining.size * row_h) <= usable_all
          remaining.each_with_index do |row, idx|
            draw_itinerary_row(pdf, row_y, row_h, row, idx.odd?)
            row_y -= row_h
          end
          draw_total_row(pdf, row_y, legs.size, rows.last[:cum_meters])
          end_y = row_y - TOTAL_ROW_HEIGHT
          draw_notes_box(pdf, end_y - 12.0, notes_text, metrics[:notes_h]) if notes_text.present?
          draw_footer(pdf, page_num, total_pages)
          break
        end

        max_rows = [((row_y - bottom_limit) / row_h).floor, 1].max
        chunk = remaining.shift(max_rows)
        chunk.each_with_index do |row, idx|
          draw_itinerary_row(pdf, row_y, row_h, row, idx.odd?)
          row_y -= row_h
        end
        draw_footer(pdf, page_num, total_pages)
        pdf.start_new_page
        first_page = false
        cur_top = HDR_TOP - 8.0
      end
    end

    def draw_table_header(pdf, hdr_y)
      pdf.fill_color "000000"
      pdf.fill_rectangle [MARGIN, hdr_y], CONTENT_WIDTH, TABLE_HDR_HEIGHT
      cx = MARGIN
      pdf.fill_color "FFFFFF"
      COLUMNS.each do |col|
        pdf.text_box col[:label], at: [cx + 6.0, hdr_y - 5.5], width: col[:w] - 12.0, height: 11.0,
                                  align: col[:align], size: 7.5, style: :bold
        cx += col[:w]
      end
    end

    def build_itinerary_rows(legs)
      rows = [{
        kind: :start,
        code: "S",
        loc: legs.first.start,
        leg_meters: nil,
        cum_meters: 0.0
      }]
      cumulative = 0.0
      legs.each_with_index do |leg, idx|
        dist = leg.distance.to_f
        cumulative += dist
        is_finish = idx == legs.size - 1
        code = is_finish ? "F" : (Cartographer::RouteMapFetcher.marker_label(idx) || (idx + 1).to_s)
        rows << {
          kind: is_finish ? :finish : :stop,
          code: code,
          loc: leg.finish,
          leg_meters: dist,
          cum_meters: cumulative
        }
      end
      rows
    end

    def draw_itinerary_row(pdf, row_y, row_h, row, shaded)
      pdf.fill_color shaded ? "F5F5F5" : "FFFFFF"
      pdf.fill_rectangle [MARGIN, row_y], CONTENT_WIDTH, row_h
      pdf.stroke_color "000000"
      pdf.line_width = 0.8
      pdf.stroke_line [MARGIN, row_y - row_h], [MARGIN + CONTENT_WIDTH, row_y - row_h]

      badge_r, font_sz, text_sz = row_sizing(row_h)
      draw_bw_badge(pdf, MARGIN + 22.0, row_y - (row_h / 2.0), badge_r, row[:kind], row[:code], font_size: font_sz)

      text_y = row_y - ((row_h - 11.0) / 2.0)
      pdf.fill_color "000000"
      name = PdfFont.sanitize(pdf, row[:loc]&.name)
      address = PdfFont.sanitize(pdf, row[:loc]&.street_address)
      leg_text = row[:leg_meters].nil? ? "Start" : format_distance(row[:leg_meters])

      pdf.text_box name, at: [MARGIN + 50.0, text_y], width: 162.0, height: 13.0,
                         size: text_sz + 0.5, style: :bold, overflow: :shrink_to_fit, min_font_size: 7
      pdf.fill_color "111111"
      pdf.text_box address, at: [MARGIN + 220.0, text_y], width: 186.0, height: 13.0,
                            size: text_sz, overflow: :shrink_to_fit, min_font_size: 6.5
      pdf.fill_color "000000"
      pdf.text_box leg_text, at: [MARGIN + 414.0, text_y], width: 58.0, height: 13.0,
                             size: text_sz, style: row[:leg_meters].nil? ? :normal : :bold, align: :right
      pdf.text_box format_distance(row[:cum_meters]), at: [MARGIN + 484.0, text_y], width: 58.0, height: 13.0,
                                                      size: text_sz, align: :right
    end

    def row_sizing(row_h)
      return [9.0, 8.5, 9.0] if row_h >= 24.0
      return [7.5, 7.5, 8.2] if row_h >= 19.0
      return [6.5, 6.5, 7.5] if row_h >= 15.0

      [5.0, 5.5, 6.8]
    end

    def draw_total_row(pdf, row_y, leg_count, total_meters)
      pdf.stroke_color "000000"
      pdf.line_width = 2.0
      pdf.stroke_line [MARGIN, row_y], [MARGIN + CONTENT_WIDTH, row_y]
      pdf.fill_color "FFFFFF"
      pdf.fill_rectangle [MARGIN, row_y - 1.0], CONTENT_WIDTH, 22.0
      pdf.fill_color "000000"
      label = "TOTAL ROUTE DISTANCE (#{leg_count} #{leg_count == 1 ? "LEG" : "LEGS"})"
      pdf.text_box label, at: [MARGIN + 50.0, row_y - 6.5], width: 350.0, height: 12.0, size: 8.5, style: :bold
      pdf.text_box format_distance(total_meters), at: [MARGIN + 464.0, row_y - 6.0], width: 78.0, height: 14.0,
                                                  size: 10.5, style: :bold, align: :right
      pdf.line_width = 2.0
      pdf.stroke_line [MARGIN, row_y - 23.0], [MARGIN + CONTENT_WIDTH, row_y - 23.0]
      pdf.line_width = 0.75
      pdf.stroke_line [MARGIN, row_y - 26.0], [MARGIN + CONTENT_WIDTH, row_y - 26.0]
    end

    def draw_notes_box(pdf, notes_top, notes_text, notes_h)
      bottom_limit = FOOTER_RULE_Y + 10.0
      box_h = [notes_h, notes_top - bottom_limit].min
      return if box_h < 28.0

      pdf.stroke_color "000000"
      pdf.line_width = 1.4
      pdf.stroke_rectangle [MARGIN, notes_top], CONTENT_WIDTH, box_h
      pdf.fill_color "000000"
      pdf.fill_rectangle [MARGIN, notes_top], 5.5, box_h
      pdf.text_box "ROUTE NOTES", at: [MARGIN + 14.0, notes_top - 7.0], width: CONTENT_WIDTH - 24.0, height: 11.0,
                                  size: 7.8, style: :bold
      pdf.text_box notes_text, at: [MARGIN + 14.0, notes_top - 20.0], width: CONTENT_WIDTH - 26.0,
                               height: box_h - 24.0, size: 8.4, leading: 2,
                               overflow: :shrink_to_fit, min_font_size: 6.5
    end

    def draw_footer(pdf, page_num, total_pages)
      pdf.stroke_color "000000"
      pdf.line_width = 0.8
      pdf.stroke_line [MARGIN, FOOTER_RULE_Y], [PAGE_WIDTH - MARGIN, FOOTER_RULE_Y]
      pdf.fill_color "000000"
      left = PdfFont.sanitize(pdf, "#{@race_name}  |  #{@plan_name}")
      pdf.text_box left, at: [MARGIN, 20.0], width: 390.0, height: 12.0,
                         size: 7.5, overflow: :shrink_to_fit, min_font_size: 6.5
      pdf.text_box "Page #{page_num} of #{total_pages}", at: [PAGE_WIDTH - MARGIN - 150.0, 20.0],
                                                         width: 150.0, height: 12.0, size: 7.5, align: :right
    end

    def draw_bw_badge(pdf, x_pos, y_pos, radius, kind, label, font_size: 8.5)
      pdf.save_graphics_state do
        case kind
        when :start
          pdf.fill_color "000000"
          pdf.fill_rounded_rectangle [x_pos - radius, y_pos + radius], radius * 2, radius * 2, 2.5
          pdf.fill_color "FFFFFF"
        when :finish
          diag = radius * 1.28
          pdf.fill_color "000000"
          pdf.fill_polygon([x_pos, y_pos + diag], [x_pos + diag, y_pos], [x_pos, y_pos - diag], [x_pos - diag, y_pos])
          pdf.fill_color "FFFFFF"
        else
          pdf.fill_color "FFFFFF"
          pdf.fill_circle [x_pos, y_pos], radius
          pdf.stroke_color "000000"
          pdf.line_width = 1.6
          pdf.stroke_circle [x_pos, y_pos], radius
          pdf.fill_color "000000"
        end
        pdf.text_box label, at: [x_pos - radius, y_pos + (radius * 0.62)], width: radius * 2, height: radius * 1.4,
                            align: :center, valign: :center, size: font_size, style: :bold
      end
    end

    def format_distance(meters)
      format("%.2f %s", Distances.m_to_unit(meters, @unit), @unit)
    end
  end
end
