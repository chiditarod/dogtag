import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createTourStorage,
  markSeen,
  resetSeenThisSession,
  shouldAutoStart,
  tourSeenKey,
  TOUR_OFF_KEY,
} from '@/features/tour/storage';

describe('tour storage', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('starts on empty storage and not once seen', () => {
    expect(shouldAutoStart(7)).toBe(true);
    markSeen(7);
    expect(shouldAutoStart(7)).toBe(false);
    expect(shouldAutoStart(8)).toBe(true);
  });

  it('does not start when tours are switched off', () => {
    localStorage.setItem(TOUR_OFF_KEY, '1');
    expect(shouldAutoStart(7)).toBe(false);
  });

  it('does not start, and does not throw, when storage cannot be read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(shouldAutoStart(7)).toBe(false);
  });

  it('swallows errors when storage cannot be written', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => markSeen(7)).not.toThrow();
  });

  it('does not start when storage can be read but not written', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(shouldAutoStart(7)).toBe(false);
  });

  it('remembers a tour seen this session even when the seen key cannot be written', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    markSeen(7);
    // Writes work again (e.g. the probe succeeds), but the key never landed.
    setItem.mockRestore();
    expect(localStorage.getItem('dogtag:tour:team:v1:7')).toBeNull();
    expect(shouldAutoStart(7)).toBe(false);
    expect(shouldAutoStart(8)).toBe(true);
  });

  it('leaves no probe key behind', () => {
    expect(shouldAutoStart(7)).toBe(true);
    expect(localStorage.length).toBe(0);
  });

  it('keeps the team key format', () => {
    expect(tourSeenKey(7)).toBe('dogtag:tour:team:v1:7');
  });
});

describe('createTourStorage', () => {
  beforeEach(() => {
    localStorage.clear();
    resetSeenThisSession();
  });
  afterEach(() => vi.restoreAllMocks());

  const cartographer = createTourStorage('cartographer');

  it('builds a scoped key and writes it when seen', () => {
    expect(cartographer.seenKey(7)).toBe('dogtag:tour:cartographer:v1:7');
    expect(cartographer.shouldAutoStart(7)).toBe(true);
    cartographer.markSeen(7);
    expect(localStorage.getItem('dogtag:tour:cartographer:v1:7')).toBe('1');
    expect(cartographer.shouldAutoStart(7)).toBe(false);
    expect(cartographer.shouldAutoStart(8)).toBe(true);
  });

  it('keeps scopes independent in both directions', () => {
    cartographer.markSeen(7);
    expect(shouldAutoStart(7)).toBe(true);
    markSeen(8);
    expect(cartographer.shouldAutoStart(8)).toBe(true);
    expect(shouldAutoStart(8)).toBe(false);
  });

  it('does not start when tours are switched off', () => {
    localStorage.setItem(TOUR_OFF_KEY, '1');
    expect(cartographer.shouldAutoStart(7)).toBe(false);
  });

  it('does not start when a seen key exists from an earlier visit', () => {
    localStorage.setItem('dogtag:tour:cartographer:v1:7', '1');
    expect(cartographer.shouldAutoStart(7)).toBe(false);
  });

  it('does not start when storage cannot be read or written', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(cartographer.shouldAutoStart(7)).toBe(false);
    getItem.mockRestore();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(cartographer.shouldAutoStart(7)).toBe(false);
  });

  it('remembers a seen tour for the session when the key cannot be written, per scope', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => cartographer.markSeen(7)).not.toThrow();
    setItem.mockRestore();
    expect(localStorage.getItem('dogtag:tour:cartographer:v1:7')).toBeNull();
    expect(cartographer.shouldAutoStart(7)).toBe(false);
    expect(shouldAutoStart(7)).toBe(true);
  });

  it('leaves no probe key behind', () => {
    expect(cartographer.shouldAutoStart(7)).toBe(true);
    expect(localStorage.length).toBe(0);
  });

  it('resets only its own scope, and the global reset clears every scope', () => {
    cartographer.markSeen(7);
    markSeen(7);
    localStorage.clear();
    cartographer.resetSeenThisSession();
    expect(cartographer.shouldAutoStart(7)).toBe(true);
    expect(shouldAutoStart(7)).toBe(false);
    cartographer.markSeen(7);
    localStorage.clear();
    resetSeenThisSession();
    expect(cartographer.shouldAutoStart(7)).toBe(true);
    expect(shouldAutoStart(7)).toBe(true);
  });
});
