import { describe, expect, it } from 'vitest';
import {
  abbreviateLocation,
  buildLocationColorMap,
  formatMeters,
} from './location-badges';

describe('location-badges', () => {
  it('abbreviates multi-word location names', () => {
    expect(abbreviateLocation("Phyllis' Musical Inn")).toBe('PMI');
    expect(abbreviateLocation('  5   star bar ')).toBe('5SB');
    expect(abbreviateLocation('')).toBe('');
  });

  it('builds a deterministic color map sorted by id', () => {
    const first = buildLocationColorMap([9, 3, 3, 1]);
    const second = buildLocationColorMap([1, 9, 3]);
    expect(first.get(1)).toBe(second.get(1));
    expect(first.get(3)).toBe(second.get(3));
    expect(first.get(9)).toBe(second.get(9));
    expect(first.get(1)).toContain('dark:');
  });

  it('formats meters in miles or kilometers', () => {
    expect(formatMeters(1609.344, 'mi')).toBe('1.00 mi');
    expect(formatMeters(2500, 'km')).toBe('2.50 km');
  });
});
