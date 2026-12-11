import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DialogSheet } from '@/components/ui/dialog-sheet';
import { Field, Input } from '@/components/ui/field';
import { QueryError } from '@/components/ui/query-state';
import { ApiError } from '@/lib/api-client';
import { formatDate } from '@/lib/dates';
import { t } from '@/locales/en';
import { useGrantBonusPasses, useRevokeBonusPass, useStaffBonusPasses } from '../api/use-staff-bonus-passes';
import type { BonusPassState, StaffBonusPass, StaffBonusPassRace } from '../types';

const link = 'text-link underline focus:outline-none focus-visible:ring-2 focus-visible:ring-link';
const wrap = '[overflow-wrap:anywhere]';
const STATES: BonusPassState[] = ['available', 'reserved', 'used', 'revoked'];
const TONES = { available: 'success', reserved: 'warning', used: 'neutral', revoked: 'danger' } as const;
const COUNTS = [1, 2, 3, 4, 5];

function counts(passes: StaffBonusPass[]) {
  const by = Object.fromEntries(STATES.map((state) => [state, passes.filter((p) => p.state === state).length]));
  return t('staff.bonusPasses.counts', by);
}

function PassRow({ pass, zone, canRevoke, number, onRevoke }: {
  pass: StaffBonusPass;
  zone: string;
  canRevoke: boolean;
  number: number;
  onRevoke: () => void;
}) {
  const grantedOn = formatDate(pass.created_at, zone);
  return (
    <li className="grid grid-cols-[minmax(0,1fr)] gap-1 border-t border-flag/40 py-2 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:gap-3">
      <div className="min-w-0 space-y-0.5">
        <p className="flex flex-wrap items-center gap-2">
          <Badge tone={TONES[pass.state]}>{t(`staff.bonusPasses.state.${pass.state}`)}</Badge>
          {pass.team && (
            <span className={wrap}>
              {t('staff.bonusPasses.forTeam')}{' '}
              <Link to={`/teams/${pass.team.id}`} className={link}>
                {pass.team.name}
              </Link>
              {pass.used_at && ` · ${t('staff.bonusPasses.usedOn', { date: formatDate(pass.used_at, zone) })}`}
            </span>
          )}
        </p>
        {pass.note && <p className={wrap}>{pass.note}</p>}
        <p className={`text-navy/70 ${wrap}`}>
          {pass.granted_by
            ? t('staff.bonusPasses.grantedBy', { name: pass.granted_by.name, date: grantedOn })
            : t('staff.bonusPasses.grantedByUnknown', { date: grantedOn })}
        </p>
        {pass.revoked_at && (
          <p className={`text-navy/70 ${wrap}`}>
            {pass.revoked_by
              ? t('staff.bonusPasses.revokedBy', { name: pass.revoked_by.name, date: formatDate(pass.revoked_at, zone) })
              : t('staff.bonusPasses.revokedByUnknown', { date: formatDate(pass.revoked_at, zone) })}
          </p>
        )}
      </div>
      {canRevoke && (pass.state === 'available' || pass.state === 'reserved') && (
        <Button variant="secondary" onClick={onRevoke} aria-label={t('staff.bonusPasses.revokeFor', { n: number })}>
          {t('staff.bonusPasses.revoke')}
        </Button>
      )}
    </li>
  );
}

function GrantForm({ userId, race }: { userId: number; race: StaffBonusPassRace['race'] }) {
  const grant = useGrantBonusPasses(userId);
  const [count, setCount] = useState(1);
  const [note, setNote] = useState('');
  const errors = grant.error instanceof ApiError ? grant.error : null;
  const messages = errors ? [...(errors.errors.count ?? []), ...(errors.errors.race_id ?? [])] : [];

  return (
    <form
      aria-label={t('staff.bonusPasses.grantForm', { race: race.name })}
      className="grid grid-cols-[minmax(0,1fr)] gap-2 border-t border-flag/40 pt-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-end"
      onSubmit={(event) => {
        event.preventDefault();
        grant.mutate({ race_id: race.id, count, note: note.trim() }, { onSuccess: () => setNote('') });
      }}
    >
      <Field label={t('staff.bonusPasses.count')} name="count">
        <select
          value={count}
          onChange={(event) => setCount(Number(event.target.value))}
          className="block min-h-11 w-full rounded-md border border-flag bg-card px-2 text-base text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-link"
        >
          {COUNTS.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t('staff.bonusPasses.note')} name="note">
        <Input value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} />
      </Field>
      <Button type="submit" loading={grant.isPending}>
        {t('staff.bonusPasses.grant')}
      </Button>
      {grant.isError && (
        <p role="alert" className="text-sm font-semibold text-starText sm:col-span-3">
          {messages[0] ?? (errors?.error || t('common.genericError'))}
        </p>
      )}
    </form>
  );
}

function ConfirmRevoke({ pending, onCancel, onConfirm }: { pending: boolean; onCancel: () => void; onConfirm: () => void }) {
  const titleId = useId();
  return (
    // Escape and Keep do nothing while the request is in flight.
    <DialogSheet labelledBy={titleId} onClose={() => !pending && onCancel()}>
      <div className="space-y-3 px-4 py-4">
        <h2 id={titleId} className="font-display text-xl font-semibold">
          {t('staff.bonusPasses.revokeTitle')}
        </h2>
        <p className="text-sm">{t('staff.bonusPasses.revokeBody')}</p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" disabled={pending} onClick={onCancel}>
            {t('staff.bonusPasses.revokeCancel')}
          </Button>
          <Button loading={pending} onClick={onConfirm}>
            {t('staff.bonusPasses.revoke')}
          </Button>
        </div>
      </div>
    </DialogSheet>
  );
}

function RaceSection({ userId, entry, canEdit, onRevoke }: {
  userId: number;
  entry: StaffBonusPassRace;
  canEdit: boolean;
  onRevoke: (pass: StaffBonusPass) => void;
}) {
  const titleId = useId();
  const { race, passes } = entry;
  const [now] = useState(() => Date.now());
  const open = new Date(race.final_edits_close).getTime() > now;
  return (
    <section aria-labelledby={titleId} className="min-w-0 space-y-2">
      <div>
        <h3 id={titleId} className={`font-display text-base font-semibold ${wrap}`}>
          {race.name}
        </h3>
        <p className="text-sm text-navy/70">{counts(passes)}</p>
        <p className="text-sm text-navy/70">
          {open
            ? t('staff.bonusPasses.final', { date: formatDate(race.final_edits_close, race.time_zone) })
            : t('staff.bonusPasses.closed')}
        </p>
      </div>
      {passes.length === 0 ? (
        <p className="text-sm text-navy/70">{t('staff.bonusPasses.none')}</p>
      ) : (
        <ul className="grid grid-cols-[minmax(0,1fr)]">
          {passes.map((pass, index) => (
            <PassRow
              key={pass.id}
              pass={pass}
              zone={race.time_zone}
              canRevoke={canEdit}
              number={index + 1}
              onRevoke={() => onRevoke(pass)}
            />
          ))}
        </ul>
      )}
      {canEdit && open && <GrantForm userId={userId} race={race} />}
    </section>
  );
}

/** Staff grant and revoke Super Bonus Passes for one user; refunders see the list only (`can_edit`). */
export function StaffBonusPassesCard({ userId }: { userId: number }) {
  const titleId = useId();
  const { data, isPending, isError, refetch } = useStaffBonusPasses(userId);
  const revoke = useRevokeBonusPass(userId);
  const [target, setTarget] = useState<StaffBonusPass | null>(null);
  const code = revoke.error instanceof ApiError ? revoke.error.code : undefined;
  const message =
    code === 'pass_in_use_by_paid_team'
      ? t('staff.bonusPasses.paidTeam')
      : code === 'already_final'
        ? t('staff.bonusPasses.alreadyFinal')
        : t('common.genericError');

  return (
    <Card role="region" aria-labelledby={titleId} className="min-w-0 space-y-4">
      <div className="space-y-1">
        <h2 id={titleId} className="font-display text-lg font-semibold">
          {t('staff.bonusPasses.heading')}
        </h2>
        <p className="text-sm text-navy/70">{t('staff.bonusPasses.help')}</p>
      </div>
      {isPending && (
        <p role="status" className="text-sm">
          {t('staff.bonusPasses.loading')}
        </p>
      )}
      {isError && <QueryError onRetry={() => void refetch()} />}
      {revoke.isError && (
        <p role="alert" className="text-sm font-semibold text-starText">
          {message}
        </p>
      )}
      {data?.races.map((entry) => (
        <RaceSection
          key={entry.race.id}
          userId={userId}
          entry={entry}
          canEdit={data.can_edit}
          onRevoke={(pass) => {
            revoke.reset();
            setTarget(pass);
          }}
        />
      ))}
      {target && (
        <ConfirmRevoke
          pending={revoke.isPending}
          onCancel={() => setTarget(null)}
          onConfirm={() => revoke.mutate(target.id, { onSettled: () => setTarget(null) })}
        />
      )}
    </Card>
  );
}
