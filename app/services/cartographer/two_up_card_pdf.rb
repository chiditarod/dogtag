# frozen_string_literal: true

module Cartographer
  module TwoUpCardPdf
    module_function

    def draw_card_logo(pdf, logo_data, max_width:, max_height:)
      return if logo_data.blank?

      pdf.image StringIO.new(logo_data), fit: [max_width, max_height], position: :center
      pdf.move_down 4
    rescue StandardError
      nil
    end

    def draw_center_cut_guide(pdf, left_card_right:, right_card_left:)
      cut_x = (left_card_right + right_card_left) / 2.0
      pdf.save_graphics_state do
        pdf.stroke_color "000000"
        pdf.line_width = 0.6
        pdf.dash(4, space: 4)
        pdf.stroke_line [cut_x, pdf.bounds.top], [cut_x, pdf.bounds.bottom]
        pdf.undash
      end
    end
  end
end
