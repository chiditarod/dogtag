# frozen_string_literal: true

require "spec_helper"

describe Cartographer::Distances do
  it "formats integer meters without integer division truncation" do
    expect(described_class.m_to_s(1500, "km")).to eq("1.5 km")
    expect(described_class.m_to_s(1609, "mi")).to eq("1.0 mi")
    expect(described_class.m_to_s(500, "mi")).to eq("0.31 mi")
    expect(described_class.m_to_s(750)).to eq("750 m")
    expect(described_class.m_to_s(nil, "mi")).to eq("?")
  end

  it "converts between miles, kilometers, and meters using floats" do
    expect(described_class.mi_to_km(1)).to be_within(0.0001).of(1.60934)
    expect(described_class.mi_to_m(1)).to be_within(0.01).of(1609.34)
    expect(described_class.km_to_mi(1)).to be_within(0.0001).of(0.621371)
    expect(described_class.m_to_mi(1500)).to be_within(0.001).of(0.932)
  end
end
