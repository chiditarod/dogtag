import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DialogSheet } from '@/components/ui/dialog-sheet';
import { teamChip } from '@/features/teams/utils';
import { t } from '@/locales/en';
import type { Team } from '@/types/api';

interface InProgressTeamsDialogProps {
  /** The racer's unfinalized teams in this race; at least one. */
  teams: Team[];
  /** Starting another team anyway; `dontRemind` is the checkbox. */
  onStartNew: (dontRemind: boolean) => void;
}

/**
 * Asked when a racer opens the new-team page while a team of theirs is still
 * unfinished. Only a team link or "start a new team" leaves it: Escape and the
 * backdrop do nothing, so the choice is deliberate.
 */
export function InProgressTeamsDialog({ teams, onStartNew }: InProgressTeamsDialogProps) {
  const titleId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [dontRemind, setDontRemind] = useState(false);
  // The dialog can open over a form the racer is already typing in; take focus so Enter and keys stop reaching it.
  useEffect(() => titleRef.current?.focus(), []);
  const plural = teams.length === 1 ? 'one' : 'other';

  return (
    <DialogSheet labelledBy={titleId} onClose={() => {}}>
      <div className="space-y-3 overflow-y-auto px-4 py-4">
        <h2 ref={titleRef} id={titleId} tabIndex={-1} className="font-display text-xl font-semibold">
          {t(`teams.inProgress.title_${plural}`)}
        </h2>
        <p className="text-sm">{t(`teams.inProgress.body_${plural}`)}</p>
        <ul className="space-y-2">
          {teams.map((team) => {
            const chip = teamChip(team);
            return (
              <li key={team.id}>
                <Link
                  to={`/teams/${team.id}`}
                  className="flex min-h-11 items-center justify-between gap-2 rounded-md border border-flag bg-white px-3 py-1.5 hover:bg-flag/20"
                >
                  <span className="font-semibold [overflow-wrap:anywhere]">{team.name}</span>
                  <Badge tone={chip.tone} className="shrink-0">
                    {chip.text}
                  </Badge>
                </Link>
              </li>
            );
          })}
        </ul>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-5 w-5 shrink-0"
            checked={dontRemind}
            onChange={(event) => setDontRemind(event.target.checked)}
          />
          {t('teams.inProgress.dontRemind')}
        </label>
        <div className="flex flex-col sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => onStartNew(dontRemind)}>
            {t('teams.inProgress.startNew')}
          </Button>
        </div>
      </div>
    </DialogSheet>
  );
}
