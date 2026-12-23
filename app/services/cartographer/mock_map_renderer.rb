# frozen_string_literal: true

require "zlib"

module Cartographer
  # Zero-dependency pure-Ruby PNG renderer for local mock route previews and location visuals.
  module MockMapRenderer
    WIDTH = 480
    HEIGHT = 360
    LOCATION_WIDTH = 480
    LOCATION_HEIGHT = 300
    PADDING = 44
    GRID_STEP = 40
    PNG_SIGNATURE = "\x89PNG\r\n\x1a\n".b.freeze

    BG_COLOR = [255, 255, 255].freeze
    GRID_COLOR = [212, 212, 212].freeze
    BORDER_COLOR = [0, 0, 0].freeze
    LINE_COLOR = [0, 0, 0].freeze
    STOP_COLOR = [64, 64, 64].freeze
    START_COLOR = [0, 0, 0].freeze
    FINISH_COLOR = [0, 0, 0].freeze

    # Location map palette (color roadmap look).
    MAP_GROUND_COLOR = [244, 239, 226].freeze
    MAP_PARK_COLOR = [204, 228, 190].freeze
    MAP_WATER_COLOR = [186, 214, 236].freeze
    MAP_LOCAL_STREET_COLOR = [255, 255, 255].freeze
    MAP_STREET_EDGE_COLOR = [214, 207, 192].freeze
    MAP_ARTERIAL_COLOR = [251, 214, 128].freeze
    MAP_ARTERIAL_EDGE_COLOR = [222, 178, 92].freeze
    MARKER_COLOR = [228, 0, 43].freeze
    MARKER_OUTLINE_COLOR = [150, 0, 28].freeze
    MARKER_DOT_COLOR = [255, 255, 255].freeze
    MAP_LOCAL_SPACING = 48
    MAP_LOCAL_WIDTH = 6
    MAP_ARTERIAL_EVERY = 4
    MAP_ARTERIAL_WIDTH = 12

    # Location street view palette.
    SKY_TOP_COLOR = [118, 176, 228].freeze
    SKY_HORIZON_COLOR = [214, 232, 246].freeze
    SIDEWALK_COLOR = [196, 193, 186].freeze
    CURB_COLOR = [150, 147, 140].freeze
    ASPHALT_COLOR = [68, 70, 75].freeze
    CENTER_LINE_COLOR = [244, 200, 58].freeze
    WINDOW_COLOR = [172, 204, 226].freeze
    WINDOW_FRAME_COLOR = [58, 52, 48].freeze
    DOOR_COLOR = [74, 52, 40].freeze
    FACADE_COLORS = [
      [168, 82, 60], [205, 180, 140], [150, 150, 158], [226, 214, 188], [122, 96, 82], [180, 120, 96]
    ].freeze
    AWNING_COLORS = [[228, 0, 43], [47, 90, 174], [34, 120, 74], [18, 32, 47], [214, 140, 30]].freeze
    HORIZON_Y = 150
    SIDEWALK_TOP_Y = 222
    STREET_TOP_Y = 246

    module_function

    def render(route)
      canvas = blank_canvas
      draw_grid(canvas)
      draw_border(canvas)
      points = project_stops(route.ordered_stops)
      draw_path(canvas, points)
      draw_markers(canvas, points)
      encode_png(canvas)
    end

    # Deterministic 480x300 color street-grid preview centered on the location.
    def render_location_map(location)
      rng = location_rng(location, "map")
      canvas = blank_canvas(width: LOCATION_WIDTH, height: LOCATION_HEIGHT, color: MAP_GROUND_COLOR)
      offset_x = rng.rand(MAP_LOCAL_SPACING)
      offset_y = rng.rand(MAP_LOCAL_SPACING)
      draw_map_blocks(canvas, rng, offset_x, offset_y)
      draw_street_grid(canvas, offset_x, offset_y, rng.rand(MAP_ARTERIAL_EVERY), rng.rand(MAP_ARTERIAL_EVERY))
      draw_marker_pin(canvas, LOCATION_WIDTH / 2, LOCATION_HEIGHT / 2)
      encode_png(canvas, width: LOCATION_WIDTH, height: LOCATION_HEIGHT)
    end

    # Deterministic 480x300 stylized storefront scene for the location.
    def render_location_street_view(location)
      rng = location_rng(location, "street_view")
      canvas = blank_canvas(width: LOCATION_WIDTH, height: LOCATION_HEIGHT, color: SKY_HORIZON_COLOR)
      draw_sky(canvas)
      draw_facades(canvas, rng)
      fill_rect(canvas, 0, SIDEWALK_TOP_Y, LOCATION_WIDTH - 1, STREET_TOP_Y - 1, SIDEWALK_COLOR)
      fill_rect(canvas, 0, STREET_TOP_Y - 3, LOCATION_WIDTH - 1, STREET_TOP_Y - 1, CURB_COLOR)
      fill_rect(canvas, 0, STREET_TOP_Y, LOCATION_WIDTH - 1, LOCATION_HEIGHT - 1, ASPHALT_COLOR)
      draw_center_line(canvas, rng.rand(40))
      encode_png(canvas, width: LOCATION_WIDTH, height: LOCATION_HEIGHT)
    end

    def location_rng(location, kind)
      coords = [location.lat, location.lng].map { |value| format("%.6f", value.to_f) }
      seed_source = "#{kind}:#{location.id.to_i}:#{coords.join(":")}"
      Random.new(Zlib.crc32(seed_source))
    end

    def draw_map_blocks(canvas, rng, offset_x, offset_y)
      cols = (LOCATION_WIDTH / MAP_LOCAL_SPACING) + 2
      rows = (LOCATION_HEIGHT / MAP_LOCAL_SPACING) + 2
      park_cells = Array.new(3) { [rng.rand(cols), rng.rand(rows)] }
      water_col = rng.rand(cols)
      park_cells.each do |col, row|
        x0 = offset_x + ((col - 1) * MAP_LOCAL_SPACING)
        y0 = offset_y + ((row - 1) * MAP_LOCAL_SPACING)
        fill_rect(canvas, x0, y0, x0 + MAP_LOCAL_SPACING, y0 + MAP_LOCAL_SPACING, MAP_PARK_COLOR)
      end
      water_x = offset_x + ((water_col - 1) * MAP_LOCAL_SPACING)
      fill_rect(canvas, water_x, 0, water_x + (MAP_LOCAL_SPACING / 2), LOCATION_HEIGHT - 1, MAP_WATER_COLOR)
    end

    def draw_street_grid(canvas, offset_x, offset_y, arterial_col, arterial_row)
      x_lines = street_positions(offset_x, LOCATION_WIDTH)
      y_lines = street_positions(offset_y, LOCATION_HEIGHT)
      x_lines.each do |x|
        draw_vertical_street(canvas, x, MAP_LOCAL_WIDTH, MAP_LOCAL_STREET_COLOR, MAP_STREET_EDGE_COLOR)
      end
      y_lines.each do |y|
        draw_horizontal_street(canvas, y, MAP_LOCAL_WIDTH, MAP_LOCAL_STREET_COLOR, MAP_STREET_EDGE_COLOR)
      end
      x_lines.each_with_index do |x, idx|
        next unless (idx % MAP_ARTERIAL_EVERY) == arterial_col

        draw_vertical_street(canvas, x, MAP_ARTERIAL_WIDTH, MAP_ARTERIAL_COLOR, MAP_ARTERIAL_EDGE_COLOR)
      end
      y_lines.each_with_index do |y, idx|
        next unless (idx % MAP_ARTERIAL_EVERY) == arterial_row

        draw_horizontal_street(canvas, y, MAP_ARTERIAL_WIDTH, MAP_ARTERIAL_COLOR, MAP_ARTERIAL_EDGE_COLOR)
      end
    end

    def street_positions(offset, limit)
      offset.step(limit - 1, MAP_LOCAL_SPACING).to_a
    end

    def draw_vertical_street(canvas, center_x, width, fill, edge)
      half = width / 2
      fill_rect(canvas, center_x - half - 1, 0, center_x + half + 1, LOCATION_HEIGHT - 1, edge)
      fill_rect(canvas, center_x - half, 0, center_x + half, LOCATION_HEIGHT - 1, fill)
    end

    def draw_horizontal_street(canvas, center_y, width, fill, edge)
      half = width / 2
      fill_rect(canvas, 0, center_y - half - 1, LOCATION_WIDTH - 1, center_y + half + 1, edge)
      fill_rect(canvas, 0, center_y - half, LOCATION_WIDTH - 1, center_y + half, fill)
    end

    # A teardrop pin whose tip touches (tip_x, tip_y) with a white inner dot.
    def draw_marker_pin(canvas, tip_x, tip_y)
      head_y = tip_y - 22
      fill_circle(canvas, tip_x, head_y, 14, MARKER_OUTLINE_COLOR)
      (head_y..tip_y).each do |row_y|
        half = (((tip_y - row_y).to_f / (tip_y - head_y)) * 10).round
        fill_rect(canvas, tip_x - half - 1, row_y, tip_x + half + 1, row_y, MARKER_OUTLINE_COLOR)
        fill_rect(canvas, tip_x - half, row_y, tip_x + half, row_y, MARKER_COLOR) if half.positive?
      end
      fill_circle(canvas, tip_x, head_y, 12, MARKER_COLOR)
      fill_circle(canvas, tip_x, head_y, 5, MARKER_DOT_COLOR)
    end

    def draw_sky(canvas)
      HORIZON_Y.times do |row_y|
        t = row_y.to_f / HORIZON_Y
        color = SKY_TOP_COLOR.zip(SKY_HORIZON_COLOR).map { |top, bottom| (top + ((bottom - top) * t)).round }
        fill_rect(canvas, 0, row_y, LOCATION_WIDTH - 1, row_y, color)
      end
    end

    def draw_facades(canvas, rng)
      x = -rng.rand(30)
      while x < LOCATION_WIDTH
        width = 70 + rng.rand(50)
        top = 30 + rng.rand(90)
        draw_facade(canvas, rng, x, top, x + width - 1)
        x += width
      end
    end

    def draw_facade(canvas, rng, left, top, right)
      bottom = SIDEWALK_TOP_Y - 1
      fill_rect(canvas, left, top, right, bottom, FACADE_COLORS[rng.rand(FACADE_COLORS.size)])
      fill_rect(canvas, left, top, right, top + 3, WINDOW_FRAME_COLOR)
      awning_top = bottom - 52
      draw_windows(canvas, left, top + 12, right, awning_top - 10)
      fill_rect(canvas, left + 4, awning_top, right - 4, awning_top + 10, AWNING_COLORS[rng.rand(AWNING_COLORS.size)])
      fill_rect(canvas, left + 8, awning_top + 16, right - 30, bottom - 6, WINDOW_COLOR)
      fill_rect(canvas, right - 24, awning_top + 16, right - 8, bottom, DOOR_COLOR)
    end

    def draw_windows(canvas, left, top, right, bottom)
      (top..(bottom - 18)).step(30) do |row_y|
        ((left + 10)..(right - 20)).step(26) do |col_x|
          fill_rect(canvas, col_x - 1, row_y - 1, col_x + 14, row_y + 18, WINDOW_FRAME_COLOR)
          fill_rect(canvas, col_x, row_y, col_x + 13, row_y + 17, WINDOW_COLOR)
        end
      end
    end

    def draw_center_line(canvas, offset)
      center_y = (STREET_TOP_Y + LOCATION_HEIGHT) / 2
      (-offset).step(LOCATION_WIDTH - 1, 40) do |dash_x|
        fill_rect(canvas, dash_x, center_y - 1, dash_x + 23, center_y + 1, CENTER_LINE_COLOR)
      end
    end

    def fill_rect(canvas, left, top, right, bottom, color)
      (top..bottom).each do |row_y|
        (left..right).each { |col_x| set_pixel(canvas, col_x, row_y, color) }
      end
    end

    def fill_circle(canvas, center_x, center_y, radius, color)
      r_squared = radius * radius
      ((center_y - radius)..(center_y + radius)).each do |row_y|
        dy = row_y - center_y
        ((center_x - radius)..(center_x + radius)).each do |col_x|
          dx = col_x - center_x
          set_pixel(canvas, col_x, row_y, color) if (dx * dx) + (dy * dy) <= r_squared
        end
      end
    end

    def blank_canvas(width: WIDTH, height: HEIGHT, color: BG_COLOR)
      row = color * width
      Array.new(height) { row.dup }
    end

    def draw_grid(canvas)
      GRID_STEP.step(WIDTH - 1, GRID_STEP) do |x|
        HEIGHT.times { |y| set_pixel(canvas, x, y, GRID_COLOR) }
      end
      GRID_STEP.step(HEIGHT - 1, GRID_STEP) do |y|
        WIDTH.times { |x| set_pixel(canvas, x, y, GRID_COLOR) }
      end
    end

    def draw_border(canvas)
      WIDTH.times do |x|
        set_pixel(canvas, x, 0, BORDER_COLOR)
        set_pixel(canvas, x, HEIGHT - 1, BORDER_COLOR)
      end
      HEIGHT.times do |y|
        set_pixel(canvas, 0, y, BORDER_COLOR)
        set_pixel(canvas, WIDTH - 1, y, BORDER_COLOR)
      end
    end

    def project_stops(stops)
      geocoded = stops.select { |s| s&.lat && s.lng }
      return [] if geocoded.empty?

      lats = geocoded.map { |s| s.lat.to_f }
      lngs = geocoded.map { |s| s.lng.to_f }
      min_lat, max_lat = lats.minmax
      min_lng, max_lng = lngs.minmax
      lat_span = max_lat - min_lat
      lng_span = max_lng - min_lng

      geocoded.map { |s| project_point(s.lat.to_f, s.lng.to_f, min_lat, lat_span, min_lng, lng_span) }
    end

    def project_point(lat, lng, min_lat, lat_span, min_lng, lng_span)
      inner_w = WIDTH - (PADDING * 2)
      inner_h = HEIGHT - (PADDING * 2)
      x = lng_span.zero? ? WIDTH / 2 : (PADDING + (((lng - min_lng) / lng_span) * inner_w)).round
      y = lat_span.zero? ? HEIGHT / 2 : (HEIGHT - PADDING - (((lat - min_lat) / lat_span) * inner_h)).round
      [x, y]
    end

    def draw_path(canvas, points)
      points.each_cons(2) do |from_pt, to_pt|
        draw_thick_line(canvas, from_pt, to_pt, LINE_COLOR)
      end
    end

    def draw_thick_line(canvas, from_pt, to_pt, color)
      dx = to_pt[0] - from_pt[0]
      dy = to_pt[1] - from_pt[1]
      steps = [dx.abs, dy.abs, 1].max
      (0..steps).each do |step|
        t = step.to_f / steps
        cx = (from_pt[0] + (dx * t)).round
        cy = (from_pt[1] + (dy * t)).round
        fill_square(canvas, cx, cy, 1, color)
      end
    end

    def draw_markers(canvas, points)
      return if points.empty?

      points[1...-1]&.each { |x, y| fill_square(canvas, x, y, 4, STOP_COLOR) }
      start_x, start_y = points.first
      fill_square(canvas, start_x, start_y, 5, START_COLOR)
      return if points.size < 2

      fin_x, fin_y = points.last
      if fin_x == start_x && fin_y == start_y
        fin_x += 8
        fin_y -= 8
      end
      fill_square(canvas, fin_x, fin_y, 5, FINISH_COLOR)
    end

    def fill_square(canvas, center_x, center_y, radius, color)
      ((center_y - radius)..(center_y + radius)).each do |row_y|
        ((center_x - radius)..(center_x + radius)).each do |col_x|
          set_pixel(canvas, col_x, row_y, color)
        end
      end
    end

    def set_pixel(canvas, col_x, row_y, color)
      return if col_x.negative? || row_y.negative? || row_y >= canvas.size

      row = canvas[row_y]
      return if col_x >= row.size / 3

      offset = col_x * 3
      row[offset] = color[0]
      row[offset + 1] = color[1]
      row[offset + 2] = color[2]
    end

    def encode_png(canvas, width: WIDTH, height: HEIGHT)
      raw = canvas.map { |row| "\x00".b + row.pack("C*") }.join
      ihdr = [width, height, 8, 2, 0, 0, 0].pack("NNCCCCC")
      PNG_SIGNATURE + png_chunk("IHDR", ihdr) + png_chunk("IDAT", Zlib::Deflate.deflate(raw)) + png_chunk("IEND", "".b)
    end

    def png_chunk(type, data)
      [data.bytesize].pack("N") + type.b + data + [Zlib.crc32(type.b + data)].pack("N")
    end
  end
end
