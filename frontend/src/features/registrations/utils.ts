import { formatMoney } from '@/lib/money';
import { t } from '@/locales/en';
import type { RegistrationRow, UnrefundedPayment } from './types';

/** The distinct, non-blank answers for one filter field, sorted. */
export function filterOptions(rows: RegistrationRow[], key: string): string[] {
  const values = new Set<string>();
  for (const row of rows) {
    const value = row.answers[key];
    if (value) values.add(value);
  }
  return [...values].sort((a, b) => a.localeCompare(b));
}

/** Drops answer filters whose value is not among the options (the URL may name a stale value). */
export function activeAnswers(
  answers: Record<string, string>,
  options: Record<string, string[]>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(answers).filter(([key, value]) => options[key]?.includes(value)),
  );
}

/** `q` is a case-insensitive substring of the team name; each answer must match exactly (AND). */
export function filterRows(
  rows: RegistrationRow[],
  q: string,
  answers: Record<string, string>,
): RegistrationRow[] {
  const needle = q.trim().toLowerCase();
  const entries = Object.entries(answers);
  return rows.filter(
    (row) =>
      (!needle || row.name.toLowerCase().includes(needle)) &&
      entries.every(([key, value]) => row.answers[key] === value),
  );
}

export function mailtoHref(to: string, bcc: string[]): string {
  return `mailto:${to}?bcc=${encodeURIComponent(bcc.join(','))}`;
}

/** What an admin types to delete `count` teams; the server checks the same phrase. */
export function deleteConfirmationPhrase(count: number): string {
  return count === 1 ? 'DELETE 1 TEAM' : `DELETE ${count} TEAMS`;
}

/** True when `typed` is the phrase for `count`, ignoring case and spaces around and between the words. */
export function matchesDeleteConfirmation(typed: string, count: number): boolean {
  return typed.trim().replace(/\s+/g, ' ').toUpperCase() === deleteConfirmationPhrase(count);
}

/** Why a team cannot be picked for deletion: the paid total to refund, and whether a refund is running. */
export function blockedReasons(payments: UnrefundedPayment[]): string[] {
  const paidCents = payments
    .filter((payment) => payment.status === 'paid')
    .reduce((sum, payment) => sum + payment.amount_cents, 0);
  const reasons: string[] = [];
  if (paidCents > 0) reasons.push(t('registrations.select.paidRefundFirst', { amount: formatMoney(paidCents) }));
  if (payments.some((payment) => payment.status === 'refunding')) reasons.push(t('registrations.select.refundInProgress'));
  // A paid row of $0 adds no amount, but the team is still blocked and must say why.
  if (reasons.length === 0 && payments.length > 0) reasons.push(t('registrations.select.paymentRecorded'));
  return reasons;
}
