# frozen_string_literal: true

require "zlib"

module Cartographer
  # Zero-dependency pure-Ruby PNG renderer for local mock route previews.
  module MockMapRenderer
    WIDTH = 480
    HEIGHT = 360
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

    def blank_canvas
      row = BG_COLOR * WIDTH
      Array.new(HEIGHT) { row.dup }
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
      return if col_x.negative? || col_x >= WIDTH || row_y.negative? || row_y >= HEIGHT

      offset = col_x * 3
      row = canvas[row_y]
      row[offset] = color[0]
      row[offset + 1] = color[1]
      row[offset + 2] = color[2]
    end

    def encode_png(canvas)
      raw = canvas.map { |row| "\x00".b + row.pack("C*") }.join
      ihdr = [WIDTH, HEIGHT, 8, 2, 0, 0, 0].pack("NNCCCCC")
      PNG_SIGNATURE + png_chunk("IHDR", ihdr) + png_chunk("IDAT", Zlib::Deflate.deflate(raw)) + png_chunk("IEND", "".b)
    end

    def png_chunk(type, data)
      [data.bytesize].pack("N") + type.b + data + [Zlib.crc32(type.b + data)].pack("N")
    end
  end
end
