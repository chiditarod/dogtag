import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOUR_OFF_KEY } from '@/features/tour/storage';
import {
  cartographerTourStops,
  cartographerTourStorage,
  readWorkflowCollapsed,
  workflowCollapsedKey,
  writeWorkflowCollapsed,
} from './cartographer-tour';

describe('cartographerTourStorage', () => {
  afterEach(() => vi.restoreAllMocks());

  it('uses its own seen key per user', () => {
    expect(cartographerTourStorage.seenKey(7)).toBe('dogtag:tour:cartographer:v1:7');
  });

  it('auto-starts once, then stays closed after markSeen (also after a reload)', () => {
    localStorage.removeItem(TOUR_OFF_KEY);
    expect(cartographerTourStorage.shouldAutoStart(7)).toBe(true);
    cartographerTourStorage.markSeen(7);
    expect(localStorage.getItem('dogtag:tour:cartographer:v1:7')).toBe('1');
    expect(cartographerTourStorage.shouldAutoStart(7)).toBe(false);
    // A reload forgets the session memory but the seen key remains.
    cartographerTourStorage.resetSeenThisSession();
    expect(cartographerTourStorage.shouldAutoStart(7)).toBe(false);
    expect(cartographerTourStorage.shouldAutoStart(8)).toBe(true);
  });

  it('honors dogtag:tour:off', () => {
    localStorage.setItem(TOUR_OFF_KEY, '1');
    expect(cartographerTourStorage.shouldAutoStart(7)).toBe(false);
  });

  it('does not share seen state with the team tour', () => {
    localStorage.removeItem(TOUR_OFF_KEY);
    localStorage.setItem('dogtag:tour:team:v1:7', '1');
    expect(cartographerTourStorage.shouldAutoStart(7)).toBe(true);
  });
});

describe('cartographerTourStops', () => {
  it('lists the four Dashboard stops in page order with copy', () => {
    const stops = cartographerTourStops();
    expect(stops.map((stop) => stop.id)).toEqual([
      'cartographer-workflow',
      'cartographer-next-step',
      'cartographer-stats',
      'cartographer-races',
    ]);
    expect(stops[0].title).toBe('Four stars to race day');
    for (const stop of stops) {
      expect(stop.title).not.toMatch(/staff\.cartographer/);
      expect(stop.body.length).toBeGreaterThan(10);
    }
  });
});

describe('workflow collapsed state', () => {
  afterEach(() => vi.restoreAllMocks());

  it('round-trips per user', () => {
    expect(workflowCollapsedKey(3)).toBe('dogtag:cartographer:workflow-collapsed:v1:3');
    expect(readWorkflowCollapsed(3)).toBe(false);
    writeWorkflowCollapsed(3, true);
    expect(localStorage.getItem(workflowCollapsedKey(3))).toBe('1');
    expect(readWorkflowCollapsed(3)).toBe(true);
    expect(readWorkflowCollapsed(4)).toBe(false);
    writeWorkflowCollapsed(3, false);
    expect(localStorage.getItem(workflowCollapsedKey(3))).toBeNull();
    expect(readWorkflowCollapsed(3)).toBe(false);
  });

  it('falls back to expanded and swallows errors when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    expect(readWorkflowCollapsed(3)).toBe(false);
    expect(() => writeWorkflowCollapsed(3, true)).not.toThrow();
    expect(() => writeWorkflowCollapsed(3, false)).not.toThrow();
  });
});
