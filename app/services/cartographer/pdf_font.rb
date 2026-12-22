# frozen_string_literal: true

module Cartographer
  module PdfFont
    FONT_NAME = "LiberationSans"
    REGULAR_PATH = Rails.root.join("vendor/fonts/LiberationSans-Regular.ttf").to_s
    BOLD_PATH = Rails.root.join("vendor/fonts/LiberationSans-Bold.ttf").to_s
    CONTROL_WHITES = ["\n", "\r", "\t"].freeze

    module_function

    def apply!(pdf)
      pdf.font_families.update(
        FONT_NAME => {
          normal: REGULAR_PATH,
          bold: BOLD_PATH
        }
      )
      pdf.font(FONT_NAME)
    end

    def sanitize(pdf, text)
      utf8 = text.to_s.encode("UTF-8", invalid: :replace, undef: :replace, replace: "")
      font = pdf.font
      utf8.each_char.select { |char| CONTROL_WHITES.include?(char) || font.glyph_present?(char) }.join
    end
  end
end
