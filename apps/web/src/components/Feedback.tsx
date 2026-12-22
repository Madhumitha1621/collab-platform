import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';

interface ConfirmOptions {
  title: string;
  body?: string;
  action: string;
  danger?: boolean;
}

interface PromptOptions {
  title: string;
  label: string;
  action: string;
  initial?: string;
  placeholder?: string;
  maxLength?: number;
  /** Returns a message when the value can't be used. */
  validate?(value: string): string | null;
}

interface Feedback {
  confirm(options: ConfirmOptions): Promise<boolean>;
  /** Resolves to the trimmed text, or null when cancelled. */
  prompt(options: PromptOptions): Promise<string | null>;
  toast(message: string): void;
}

type Request =
  | { kind: 'confirm'; options: ConfirmOptions; resolve(value: boolean): void }
  | { kind: 'prompt'; options: PromptOptions; resolve(value: string | null): void };

const FeedbackContext = createContext<Feedback | null>(null);
const TOAST_MS = 4000;

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<Request | null>(null);
  const [toasts, setToasts] = useState<Array<{ id: number; message: string }>>([]);
  const nextId = useRef(0);

  const toast = useCallback((message: string) => {
    const id = nextId.current++;
    setToasts((list) => [...list, { id, message }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), TOAST_MS);
  }, []);

  const value = useMemo<Feedback>(
    () => ({
      confirm: (options) => new Promise((resolve) => setRequest({ kind: 'confirm', options, resolve })),
      prompt: (options) => new Promise((resolve) => setRequest({ kind: 'prompt', options, resolve })),
      toast,
    }),
    [toast],
  );

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      {request && <RequestDialog request={request} onDone={() => setRequest(null)} />}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <p key={t.id} className="toast">
            {t.message}
          </p>
        ))}
      </div>
    </FeedbackContext.Provider>
  );
}

/** A native modal dialog: focus trapping, Escape and returning focus come from the browser. */
function RequestDialog({ request, onDone }: { request: Request; onDone(): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(request.kind === 'prompt' ? (request.options.initial ?? '') : '');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector('input')?.select();
    return () => dialog.close();
  }, []);

  const cancel = () => {
    if (request.kind === 'confirm') request.resolve(false);
    else request.resolve(null);
    onDone();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (request.kind === 'confirm') {
      request.resolve(true);
    } else {
      const trimmed = text.trim();
      const problem = trimmed ? request.options.validate?.(trimmed) : 'Enter a value';
      if (problem) return setError(problem);
      request.resolve(trimmed);
    }
    onDone();
  };

  const { title, action } = request.options;
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby="dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
    >
      <form onSubmit={submit} noValidate>
        <h2 id="dialog-title">{title}</h2>
        {request.kind === 'confirm' && request.options.body && <p className="muted">{request.options.body}</p>}
        {request.kind === 'prompt' && (
          <label>
            {request.options.label}
            <input
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setError(null);
              }}
              placeholder={request.options.placeholder}
              maxLength={request.options.maxLength}
              aria-invalid={error !== null}
              aria-describedby={error ? 'dialog-error' : undefined}
              autoFocus
            />
          </label>
        )}
        {error && (
          <p id="dialog-error" className="error small">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="ghost" onClick={cancel}>
            Cancel
          </button>
          <button type="submit" className={request.kind === 'confirm' && request.options.danger ? 'danger' : ''}>
            {action}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function useFeedback(): Feedback {
  const ctx = useContext(FeedbackContext);
  if (!ctx) throw new Error('useFeedback must be used inside FeedbackProvider');
  return ctx;
}
