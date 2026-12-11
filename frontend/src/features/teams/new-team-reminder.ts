/** Opt-out for the "you already have a team in progress" dialog, per account and race. */
export const reminderKey = (userId: number, raceId: number) =>
  `dogtag:new-team-reminder:v1:${userId}:${raceId}`;

/** Opt-outs made in this page session, kept even when storage cannot be written. */
const offThisSession = new Set<string>();

export function isReminderOff(userId: number, raceId: number): boolean {
  const key = reminderKey(userId, raceId);
  if (offThisSession.has(key)) return true;
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

/** Switches the reminder off for this race; swallows storage errors. */
export function setReminderOff(userId: number, raceId: number): void {
  const key = reminderKey(userId, raceId);
  offThisSession.add(key);
  try {
    localStorage.setItem(key, '1');
  } catch {
    // Blocked site data: only this session remembers.
  }
}

/** Test-only: forgets the opt-outs made this session. */
export function resetReminderMemory(): void {
  offThisSession.clear();
}
