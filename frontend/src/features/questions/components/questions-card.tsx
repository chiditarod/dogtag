import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { QueryError, QueryLoading } from '@/components/ui/query-state';
import { buddyOptionsQueryKey, useBuddyOptions } from '@/features/questions/api/use-buddy-options';
import {
  questionsQueryKey,
  useQuestions,
  useSaveAnswers,
  type QuestionsResponse,
  type SaveAnswersInput,
} from '@/features/questions/api/use-questions';
import {
  BuddyFieldset,
  BuddyPicker,
} from '@/features/questions/components/buddy-picker';
import { CollaboratingQuestion } from '@/features/questions/components/collaborating-question';
import { JsonformRenderer } from '@/features/questions/components/jsonform-renderer';
import type {
  AnswerErrors,
  Answers,
  BuddySelection,
  JsonformSchema,
} from '@/features/questions/types';
import {
  defaultAnswers,
  hiddenKeys,
  mapServerErrors,
  validateAnswers,
} from '@/features/questions/validate';
import { useTeamPageError } from '@/features/teams/components/team-page-error';
import { racerPermissions, type TeamPermissions } from '@/features/teams/permissions';
import { ApiError } from '@/lib/api-client';
import { t } from '@/locales/en';
import type { Team } from '@/types/api';

const isAnswered = (value: string | undefined) => !!value?.trim();

const sameIds = (a: number[], b: number[]) => {
  const sorted = (ids: number[]) => [...ids].sort((x, y) => x - y);
  const left = sorted(a);
  const right = sorted(b);
  return left.length === right.length && left.every((id, i) => id === right[i]);
};

/** The same-route part of a save: the Yes/No answer and the picks. */
type SameRoute = Omit<SaveAnswersInput, 'answers'>;

/** Whether a same-route save would leave `saved` as it is. */
const sameRouteUnchanged = (
  next: SameRoute,
  saved: Pick<QuestionsResponse, 'collaborating' | 'buddy_team_ids' | 'other_buddies'>,
) =>
  next.collaborating === saved.collaborating &&
  sameIds(next.buddy_team_ids, saved.buddy_team_ids) &&
  next.other_buddies === (saved.other_buddies ?? '');

/** Autosave progress, shown beside the same-route controls. */
type AutosaveStatus = 'idle' | 'saving' | 'saved' | 'failed';

/** Only visible schema keys, trimmed, with empty values omitted. */
function buildPayload(schema: JsonformSchema, draft: Answers, hidden: ReadonlySet<string>): Answers {
  const payload: Answers = {};
  for (const key of Object.keys(schema.properties)) {
    if (hidden.has(key)) continue;
    const value = draft[key]?.trim();
    if (value) payload[key] = value;
  }
  return payload;
}

function savedSelection(data: {
  buddy_team_ids: number[];
  other_buddies: string | null;
}): BuddySelection {
  const otherText = data.other_buddies ?? '';
  return {
    teamIds: data.buddy_team_ids,
    otherSelected: otherText.trim() !== '',
    otherText,
  };
}

export function QuestionsCard({
  team,
  permissions = racerPermissions(team),
}: {
  team: Team;
  permissions?: TeamPermissions;
}) {
  const { checklist, race } = team;
  const canEdit = permissions.editQuestions;
  const query = useQuestions(team.id);
  // Separate observers, so an autosave never shows on the Save button or replaces its callbacks.
  const save = useSaveAnswers(team.id);
  const autosaveMutation = useSaveAnswers(team.id);
  const queryClient = useQueryClient();
  const { reportError, clearError } = useTeamPageError();

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Answers | null>(null);
  const [buddyDraft, setBuddyDraft] = useState<BuddySelection | null>(null);
  // undefined: not touched yet, so the saved answer shows.
  const [collaboratingDraft, setCollaboratingDraft] = useState<boolean | null | undefined>(
    undefined,
  );
  const [collaboratingErrors, setCollaboratingErrors] = useState<string[]>([]);
  const [buddyErrors, setBuddyErrors] = useState<string[]>([]);
  const [errors, setErrors] = useState<AnswerErrors>({});
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  const [autosaveStatus, setAutosaveStatus] = useState<AutosaveStatus>('idle');
  // True from a Save click until its PUT settles, including any wait behind autosaves.
  const [submitting, setSubmitting] = useState(false);
  const [focusTick, setFocusTick] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const focusEditButton = useRef(false);
  // Every PUT (autosave or Save) runs one after another, so the last change lands last.
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const pendingSaves = useRef(0);
  // The same-route state of the last queued PUT; what the server will hold once the queue drains.
  const lastQueued = useRef<SameRoute | null>(null);
  // Only the newest autosave may report Saved.
  const autosaveSeq = useRef(0);

  const showForm = canEdit && (editing || !checklist.questions.done);
  const jsonform = query.data?.jsonform;
  const buddyOptions = useBuddyOptions(team.id, showForm && !!jsonform);

  // Focus management: first invalid field after a failed save/validation, and
  // the Edit button after the form collapses.
  useEffect(() => {
    if (focusTick === 0) return;
    const invalid = formRef.current?.querySelector('[data-invalid="true"]');
    invalid?.querySelector<HTMLElement>('input, select, textarea')?.focus();
  }, [focusTick]);
  useEffect(() => {
    if (!showForm && focusEditButton.current) {
      focusEditButton.current = false;
      editButton.current?.focus();
    }
  }, [showForm]);

  if (query.isPending) return <QueryLoading />;
  if (query.isError) return <QueryError onRetry={() => void query.refetch()} />;
  if (!jsonform) return null;

  const { schema } = jsonform;
  const data = query.data;
  const saved = data.answers;
  const value = draft ?? defaultAnswers(schema, saved);
  const hidden = hiddenKeys(jsonform, value);
  const keys = Object.keys(schema.properties).filter((key) => !hidden.has(key));
  const answered = keys.filter((key) => isAnswered(saved[key])).length;
  const buddies = buddyDraft ?? savedSelection(data);
  const collaborating =
    collaboratingDraft === undefined ? data.collaborating : collaboratingDraft;

  function collapse() {
    setEditing(false);
    setDraft(null);
    setBuddyDraft(null);
    setBuddyErrors([]);
    setCollaboratingDraft(undefined);
    setCollaboratingErrors([]);
    setErrors({});
    setFormErrors([]);
    setAutosaveStatus('idle');
    focusEditButton.current = true;
  }

  function startEditing() {
    setDraft(defaultAnswers(schema, saved));
    setBuddyDraft(savedSelection(data));
    setBuddyErrors([]);
    setCollaboratingDraft(data.collaborating);
    setCollaboratingErrors([]);
    setStatus('');
    // An autosave that finished after Cancel must not show a stale Saved.
    setAutosaveStatus('idle');
    setEditing(true);
    requestAnimationFrame(() => {
      formRef.current?.querySelector<HTMLElement>('input, select, textarea')?.focus();
    });
  }

  function handleChange(key: string, next: string) {
    setDraft({ ...value, [key]: next });
    if (errors[key]) {
      const remaining = { ...errors };
      delete remaining[key];
      setErrors(remaining);
    }
  }

  function handleCollaboratingChange(next: boolean) {
    setCollaboratingDraft(next);
    setCollaboratingErrors([]);
    setBuddyErrors([]);
    // A No saves without picks but keeps them in the draft, as before; a later Yes sends them.
    autosave(next, buddies);
  }

  function handleBuddyChange(next: BuddySelection) {
    setBuddyDraft(next);
    setBuddyErrors([]);
  }

  /**
   * The same-route fields for a save. A saved pick whose team is gone from the loaded
   * options has no checkbox to clear, so it is dropped; without loaded options the
   * picks go unchanged. Picks go only with a Yes: the draft keeps them while the answer
   * is No, but saving No discards them.
   */
  function sameRouteInput(next: boolean, selection: BuddySelection): SameRoute {
    const known = buddyOptions.data && new Set(buddyOptions.data.map((option) => option.id));
    return {
      collaborating: next,
      buddy_team_ids: !next
        ? []
        : known
          ? selection.teamIds.filter((id) => known.has(id))
          : selection.teamIds,
      other_buddies: next && selection.otherSelected ? selection.otherText.trim() : '',
    };
  }

  /** Runs `run` after every PUT queued before it. `run` reports its own errors. */
  function enqueue(input: SameRoute, run: () => Promise<void>) {
    lastQueued.current = input;
    pendingSaves.current += 1;
    const next = saveQueue.current
      .then(run)
      // A throwing handler must not stop the saves queued after it.
      .catch(() => undefined)
      .finally(() => {
        pendingSaves.current -= 1;
      });
    saveQueue.current = next;
    return next;
  }

  /**
   * Saves the same-route answer and the picks on their own. It sends no `answers`, so
   * the saved JSONForm answers (and whether the questions count as done) stay as they are.
   */
  function autosave(next: boolean, selection: BuddySelection) {
    const input = sameRouteInput(next, selection);
    // Compare with what the server will hold: the last queued PUT while any is pending,
    // otherwise the cache (read now, since this render's data can lag a finished save).
    const baseline =
      pendingSaves.current > 0
        ? lastQueued.current
        : queryClient.getQueryData<QuestionsResponse>(questionsQueryKey(team.id));
    if (baseline && sameRouteUnchanged(input, baseline)) return;

    const seq = ++autosaveSeq.current;
    setAutosaveStatus('saving');
    void enqueue(input, () =>
      autosaveMutation.mutateAsync(input).then(
        () => {
          clearError();
          setCollaboratingErrors([]);
          setBuddyErrors([]);
          if (seq === autosaveSeq.current) setAutosaveStatus('saved');
        },
        (error: unknown) => {
          // Autosave errors stay beside the same-route controls and never move focus;
          // the page banner reports session and permission errors.
          const reported = reportError(error);
          if (!reported && error instanceof ApiError && error.error === 'invalid_buddies') {
            showBuddyErrors(error, { focus: false });
          }
          if (seq === autosaveSeq.current) setAutosaveStatus(reported ? 'idle' : 'failed');
        },
      ),
    );
  }

  function handleSaveError(error: unknown) {
    if (reportError(error)) return;
    if (error instanceof ApiError && error.error === 'invalid_answers') {
      const messages = Object.values(error.errors).flat();
      const { byKey, form } = mapServerErrors(messages, schema);
      showErrors(byKey, form);
      return;
    }
    if (error instanceof ApiError && error.error === 'invalid_buddies') {
      showBuddyErrors(error, { focus: true });
      return;
    }
    setFormErrors([t('common.genericError')]);
  }

  function showBuddyErrors(error: ApiError, { focus }: { focus: boolean }) {
    const { collaborating: onQuestion = [], ...rest } = error.errors;
    const messages = Object.values(rest).flat();
    if (onQuestion.length) {
      setCollaboratingErrors(onQuestion);
      if (focus) setFocusTick((tick) => tick + 1);
    }
    if (messages.length || !onQuestion.length) {
      setBuddyErrors(messages.length ? messages : [t('common.genericError')]);
    }
    // Retry from fresh data in case the saved picks or the options went stale.
    void queryClient.invalidateQueries({ queryKey: questionsQueryKey(team.id) });
    void queryClient.invalidateQueries({ queryKey: buddyOptionsQueryKey(team.id) });
  }

  function showErrors(byKey: AnswerErrors, form: string[]) {
    setErrors(byKey);
    setFormErrors(form);
    setFocusTick((tick) => tick + 1);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    const payload = buildPayload(schema, value, hidden);
    const invalid = validateAnswers(schema, payload);
    const unanswered = collaborating === null;
    setCollaboratingErrors(unanswered ? [t('questions.collaborating.required')] : []);
    if (unanswered || Object.keys(invalid).length) {
      showErrors(invalid, [t('questions.fixErrors')]);
      return;
    }
    setErrors({});
    setFormErrors([]);
    setBuddyErrors([]);

    // Queued behind any autosave still in flight (such as the Other… text's blur on
    // this click), so this complete save lands last.
    const sameRoute = sameRouteInput(collaborating, buddies);
    const input: SaveAnswersInput = { answers: payload, ...sameRoute };
    setSubmitting(true);
    void enqueue(sameRoute, () =>
      save.mutateAsync(input).then(
        () => {
          clearError();
          setStatus(t('questions.saved'));
          collapse();
        },
        handleSaveError,
      ),
    ).finally(() => setSubmitting(false));
  }

  return (
    <div className="space-y-4">
      <div role="status" className="sr-only">
        {status}
      </div>
      {showForm ? (
        <form ref={formRef} noValidate onSubmit={handleSubmit} className="space-y-6">
          <div className="space-y-2">
            <CollaboratingQuestion
              value={collaborating}
              onChange={handleCollaboratingChange}
              errors={collaboratingErrors}
              disabled={submitting}
            />
            <p
              aria-live="polite"
              data-testid="autosave-status"
              className={`inline-flex min-h-11 items-center gap-2 rounded-md border px-4 py-2 font-sans text-sm font-semibold ${
                autosaveStatus === 'idle'
                  ? 'invisible'
                  : autosaveStatus === 'failed'
                    ? 'border-starText bg-white text-starText'
                    : 'border-flag bg-white text-navy'
              }`}
            >
              {autosaveStatus === 'saved' ? <span aria-hidden="true">✓</span> : null}
              {autosaveStatus === 'idle' ? '' : t(`questions.autosave.${autosaveStatus}`)}
            </p>
          </div>
          {!collaborating ? null : buddyOptions.isError && !buddyOptions.data ? (
            <BuddyFieldset>
              <QueryError onRetry={() => void buddyOptions.refetch()} />
            </BuddyFieldset>
          ) : buddyOptions.isPending ? (
            <BuddyFieldset>
              <QueryLoading />
            </BuddyFieldset>
          ) : (
            <BuddyPicker
              options={buddyOptions.data}
              value={buddies}
              onChange={handleBuddyChange}
              onCommit={(next) => autosave(true, next)}
              disabled={submitting}
              error={buddyErrors}
            />
          )}
          <JsonformRenderer
            jsonform={jsonform}
            value={value}
            onChange={handleChange}
            errors={errors}
          />
          {formErrors.length > 0 && (
            <div role="alert" className="space-y-1 text-sm text-starText">
              {formErrors.map((message) => (
                <p key={message}>{message}</p>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" loading={submitting}>
              {t('questions.save')}
            </Button>
            {editing && (
              <Button
                variant="secondary"
                // Keep focus where it is, so leaving the Other… text for Cancel does not save it.
                onMouseDown={(event) => event.preventDefault()}
                onClick={collapse}
              >
                {t('questions.cancel')}
              </Button>
            )}
          </div>
        </form>
      ) : (
        <div className="space-y-3">
          <p className="text-base text-navy">
            {t('questions.answered', { count: answered, total: keys.length })}
          </p>
          {canEdit ? (
            <Button ref={editButton} variant="secondary" onClick={startEditing}>
              {t('questions.edit')}
            </Button>
          ) : (
            !race.open_for_registration && (
              <p className="text-sm text-navy/80">{t('questions.closed')}</p>
            )
          )}
        </div>
      )}
    </div>
  );
}
