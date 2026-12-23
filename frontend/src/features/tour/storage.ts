/** Set to "1" to stop the tour from starting by itself (tests set it). */
export const TOUR_OFF_KEY = 'dogtag:tour:off';

const PROBE_KEY = 'dogtag:tour:probe';

/** Users whose tour ended in this page session, per scope, kept even when the seen key cannot be written. */
const seenByScope = new Map<string, Set<number>>();

export interface TourStorage {
  seenKey: (userId: number) => string;
  shouldAutoStart: (userId: number) => boolean;
  markSeen: (userId: number) => void;
  resetSeenThisSession: () => void;
}

/** Seen-state helpers for one tour; each scope has its own key (`dogtag:tour:<scope>:v1:<user id>`) and session memory. */
export function createTourStorage(scopeKey: string): TourStorage {
  const seenKey = (userId: number) => `dogtag:tour:${scopeKey}:v1:${userId}`;

  /**
   * False when the tour already ended this session, the off key is "1", the seen
   * key exists, or localStorage cannot be read or written (a tour that could not
   * remember being seen would come back on every visit).
   */
  const shouldAutoStart = (userId: number): boolean => {
    if (seenByScope.get(scopeKey)?.has(userId)) return false;
    try {
      if (localStorage.getItem(TOUR_OFF_KEY) === '1') return false;
      if (localStorage.getItem(seenKey(userId)) !== null) return false;
      localStorage.setItem(PROBE_KEY, '1');
      localStorage.removeItem(PROBE_KEY);
      return true;
    } catch {
      return false;
    }
  };

  /** Remembers the tour as seen for this session and writes the seen key; swallows storage errors. */
  const markSeen = (userId: number): void => {
    const seen = seenByScope.get(scopeKey) ?? new Set<number>();
    seen.add(userId);
    seenByScope.set(scopeKey, seen);
    try {
      localStorage.setItem(seenKey(userId), '1');
    } catch {
      // Blocked site data: only this session remembers.
    }
  };

  const resetSeenThisSession = (): void => {
    seenByScope.delete(scopeKey);
  };

  return { seenKey, shouldAutoStart, markSeen, resetSeenThisSession };
}

const teamTourStorage = createTourStorage('team');

export const tourSeenKey = teamTourStorage.seenKey;
export const shouldAutoStart = teamTourStorage.shouldAutoStart;
export const markSeen = teamTourStorage.markSeen;

/** Test-only: forgets the tours seen this session, in every scope. */
export function resetSeenThisSession(): void {
  seenByScope.clear();
}
