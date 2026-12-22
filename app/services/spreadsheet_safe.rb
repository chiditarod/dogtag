# frozen_string_literal: true

module SpreadsheetSafe
  module_function

  # Spreadsheet apps evaluate cells that start with these characters as formulas.
  def call(value)
    str = value.to_s
    str.start_with?("=", "+", "-", "@", "\t", "\r") ? "'#{str}" : str
  end
end
