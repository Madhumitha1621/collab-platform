import { Pencil } from 'lucide-react';
import { useRef, useState } from 'react';
import { gql } from '../api';
import { useFeedback } from './Feedback';

interface Props {
  documentId: string;
  title: string;
  canEdit: boolean;
  onRenamed(title: string): void;
}

/** The document's title, renamed in place: Enter or leaving the field saves, Escape cancels. */
export function DocumentTitle({ documentId, title, canEdit, onRenamed }: Props) {
  const { toast } = useFeedback();
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);

  async function finish() {
    const next = draft?.trim();
    setDraft(null);
    if (cancelled.current || !next || next === title) return;
    onRenamed(next);
    try {
      await gql(`mutation($input: RenameDocumentInput!) { renameDocument(input: $input) { id } }`, { input: { id: documentId, title: next } });
    } catch (err) {
      onRenamed(title);
      toast(`Couldn't rename: ${(err as Error).message}`);
    }
  }

  if (draft !== null) {
    return (
      <input
        className="title-input"
        aria-label="Document title"
        value={draft}
        maxLength={200}
        autoFocus
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void finish()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') cancelled.current = true;
          if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
        }}
      />
    );
  }
  return (
    <div className="doc-title">
      <h1>{title}</h1>
      {canEdit && (
        <button
          type="button"
          className="icon-button"
          aria-label="Rename document"
          title="Rename document"
          onClick={() => {
            cancelled.current = false;
            setDraft(title);
          }}
        >
          <Pencil size={16} aria-hidden />
        </button>
      )}
    </div>
  );
}
