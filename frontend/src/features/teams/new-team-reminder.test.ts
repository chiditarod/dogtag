import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isReminderOff,
  reminderKey,
  resetReminderMemory,
  setReminderOff,
} from '@/features/teams/new-team-reminder';

describe('new team reminder storage', () => {
  beforeEach(() => {
    localStorage.clear();
    resetReminderMemory();
  });
  afterEach(() => vi.restoreAllMocks());

  it('keys the opt-out by user and race', () => {
    expect(reminderKey(3, 7)).toBe('dogtag:new-team-reminder:v1:3:7');
  });

  it('is on until switched off, and only for that user and race', () => {
    expect(isReminderOff(3, 7)).toBe(false);
    setReminderOff(3, 7);
    expect(isReminderOff(3, 7)).toBe(true);
    expect(localStorage.getItem('dogtag:new-team-reminder:v1:3:7')).toBe('1');
    expect(isReminderOff(3, 8)).toBe(false);
    expect(isReminderOff(4, 7)).toBe(false);
  });

  it('reads an opt-out saved by an earlier visit', () => {
    localStorage.setItem('dogtag:new-team-reminder:v1:3:7', '1');
    expect(isReminderOff(3, 7)).toBe(true);
  });

  it('still holds for the session when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => setReminderOff(3, 7)).not.toThrow();
    expect(isReminderOff(3, 7)).toBe(true);
    expect(isReminderOff(3, 8)).toBe(false);
  });
});
