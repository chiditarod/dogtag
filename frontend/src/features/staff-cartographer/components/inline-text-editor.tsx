import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/field';
import { t } from '@/locales/en';

interface InlineTextEditorProps {
  value: string | null;
  placeholder: string;
  editLabel: string;
  displayFallback?: string;
  onSave: (nextValue: string | null) => Promise<void>;
}

export function InlineTextEditor({
  value,
  placeholder,
  editLabel,
  displayFallback,
  onSave,
}: InlineTextEditorProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? '');
  const [saving, setSaving] = useState(false);

  const startEdit = () => {
    setDraft(value ?? '');
    setEditing(true);
  };

  const commit = async () => {
    setSaving(true);
    try {
      await onSave(draft.trim() || null);
      setEditing(false);
    } catch {
      // Caller displays the error alert; keep editor open so draft is preserved.
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <form
        className="flex flex-wrap items-center gap-1"
        onSubmit={(event) => {
          event.preventDefault();
          void commit();
        }}
      >
        <Input
          aria-label={editLabel}
          value={draft}
          placeholder={placeholder}
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              setEditing(false);
            }
          }}
          className="min-h-8 w-40 px-2 py-1 text-xs"
        />
        <Button type="submit" variant="primary" loading={saving} className="min-h-8 px-2 py-1 text-xs">
          {t('staff.cartographer.routes.save')}
        </Button>
        <Button
          variant="secondary"
          className="min-h-8 px-2 py-1 text-xs"
          onClick={() => setEditing(false)}
        >
          {t('staff.cartographer.routes.cancel')}
        </Button>
      </form>
    );
  }

  const label = displayFallback || value || placeholder;
  return (
    <button
      type="button"
      onClick={startEdit}
      className={`text-left hover:underline ${value && !displayFallback ? 'text-navy' : 'italic text-navy/60'}`}
    >
      {label}
    </button>
  );
}
