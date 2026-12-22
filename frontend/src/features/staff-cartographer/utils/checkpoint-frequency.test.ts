import { describe, expect, it } from 'vitest';
import { makeRouteSummary } from '../test-fixtures';
import {
  buildColBounds,
  buildPositionUsage,
  heatCellClass,
} from './checkpoint-frequency';

describe('checkpoint-frequency', () => {
  it('counts intermediate checkpoints and computes column bounds', () => {
    const routes = [
      makeRouteSummary({
        id: 1,
        location_sequence: [
          { id: 1, name: 'Start' },
          { id: 2, name: 'A' },
          { id: 3, name: 'B' },
          { id: 4, name: 'Finish' },
        ],
      }),
      makeRouteSummary({
        id: 2,
        location_sequence: [
          { id: 1, name: 'Start' },
          { id: 2, name: 'A' },
          { id: 2, name: 'A' },
          { id: 4, name: 'Finish' },
        ],
      }),
    ];

    const usage = buildPositionUsage(routes);
    expect(usage.has(1)).toBe(false);
    expect(usage.has(4)).toBe(false);
    expect(usage.get(2)?.get(1)).toBe(2);
    expect(usage.get(2)?.get(2)).toBe(1);
    expect(usage.get(3)?.get(2)).toBe(1);

    const bounds = buildColBounds(usage, 2);
    expect(bounds.get(1)).toEqual({ min: 0, max: 2 });
    expect(bounds.get(2)).toEqual({ min: 1, max: 1 });

    const emptyBounds = buildColBounds(new Map(), 1);
    expect(emptyBounds.get(1)).toEqual({ min: 0, max: 0 });
  });

  it('returns dark-mode-safe tailwind classes across zero, uniform, and ramped counts', () => {
    expect(heatCellClass(0, 0, 3)).toBe('bg-flag/20 text-navy/60');
    expect(heatCellClass(2, 2, 2)).toContain('dark:');
    expect(heatCellClass(1, 0, 4)).toContain('dark:');
    expect(heatCellClass(4, 0, 4)).toContain('dark:');
  });
});
