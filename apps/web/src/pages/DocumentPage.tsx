import { HocuspocusProvider } from '@hocuspocus/provider';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import * as Y from 'yjs';
import { COLLAB_URL, gql, subscribe, type DocumentMeta, type User } from '../api';
import { useAuth } from '../auth';
import { Avatar, colorFor } from '../components/Avatar';
import { DocumentTitle } from '../components/DocumentTitle';
import { EditorToolbar } from '../components/EditorToolbar';
import { VersionsPanel } from '../components/VersionsPanel';
import { useDocumentTitle } from '../theme';

function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}

interface OpenDocument extends DocumentMeta {
  workspaceName: string;
}

export function DocumentPage() {
  const { documentId = '' } = useParams();
  const { user, token } = useAuth();
  const [meta, setMeta] = useState<OpenDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  useDocumentTitle(meta?.title);

  useEffect(() => {
    gql<{ document: OpenDocument }>(
      `query($id: ID!) { document(id: $id) { id workspaceId title updatedAt archivedAt myRole workspaceName } }`,
      { id: documentId },
    )
      .then((d) => setMeta(d.document))
      .catch((e) => setError(e.message));
    return subscribe<{ documentMetadataChanged: DocumentMeta }>(
      `subscription($id: ID!) { documentMetadataChanged(documentId: $id) { id workspaceId title updatedAt archivedAt } }`,
      { id: documentId },
      (d) => setMeta((prev) => (prev ? { ...prev, ...d.documentMetadataChanged } : prev)),
    );
  }, [documentId]);

  async function unarchive() {
    try {
      await gql(`mutation($id: ID!) { unarchiveDocument(id: $id) { id } }`, { id: documentId });
      setMeta((prev) => prev && { ...prev, archivedAt: null });
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (error) return <p className="error pad">{error}</p>;
  if (!meta || !user || !token) return <p className="muted pad">Loading…</p>;

  return (
    <section className="doc-page">
      <p className="crumbs">
        <Link to={`/w/${meta.workspaceId}`}>{meta.workspaceName}</Link>
      </p>
      <DocumentTitle
        documentId={documentId}
        title={meta.title}
        canEdit={meta.myRole !== 'VIEWER' && !meta.archivedAt}
        onRenamed={(title) => setMeta((prev) => prev && { ...prev, title })}
      />
      {meta.archivedAt ? (
        <div className="banner archived-banner">
          <span>This document is archived and can't be edited.</span>
          {meta.myRole !== 'VIEWER' && <button onClick={() => void unarchive()}>Restore document</button>}
        </div>
      ) : (
        <div className="doc-layout">
          <CollaborationSession documentId={documentId} user={user} token={token} />
          <VersionsPanel documentId={documentId} canEdit={meta.myRole !== 'VIEWER'} />
        </div>
      )}
    </section>
  );
}

interface Session {
  ydoc: Y.Doc;
  provider: HocuspocusProvider;
}

/** Owns the Yjs document and provider for one open document. */
function CollaborationSession({ documentId, user, token }: { documentId: string; user: User; token: string }) {
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    const ydoc = new Y.Doc();
    const provider = new HocuspocusProvider({ url: COLLAB_URL, name: documentId, document: ydoc, token });
    setSession({ ydoc, provider });
    return () => {
      provider.destroy();
      ydoc.destroy();
    };
  }, [documentId, token]);

  if (!session) return null;
  return <CollaborativeEditor key={session.ydoc.guid} session={session} user={user} />;
}

type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';
type SaveStatus = 'saved' | 'saving' | 'error';

interface Peer {
  clientId: number;
  name: string;
  color: string;
}

function CollaborativeEditor({ session, user }: { session: Session; user: User }) {
  const { ydoc, provider } = session;
  const [connection, setConnection] = useState<ConnectionStatus>('connecting');
  const [synced, setSynced] = useState(false);
  const [scope, setScope] = useState<'read-write' | 'readonly' | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [peers, setPeers] = useState<Peer[]>([]);
  const persisted = useRef<Map<number, number>>(new Map());
  const saveFailing = useRef(false);

  const editor = useEditor(
    {
      extensions: [
        // Yjs provides collaborative undo/redo; the built-in history would undo other people's edits.
        StarterKit.configure({ undoRedo: false, link: { openOnClick: false } }),
        Placeholder.configure({ placeholder: 'Start writing. Anyone with access sees it as you type.' }),
        Collaboration.configure({ document: ydoc }),
        CollaborationCaret.configure({ provider, user: { name: user.name, color: colorFor(user.id) } }),
      ],
      // Never seed content: the server state is the source of truth and arrives on sync.
      editable: false,
    },
    [ydoc, provider],
  );

  useEffect(() => {
    // A save is acknowledged when the server's persisted state vector covers our own clock.
    const recompute = () => {
      const ours = Y.decodeStateVector(Y.encodeStateVector(ydoc)).get(ydoc.clientID) ?? 0;
      const stored = persisted.current.get(ydoc.clientID) ?? 0;
      setSaveStatus(ours <= stored ? 'saved' : saveFailing.current ? 'error' : 'saving');
    };
    const onStatus = ({ status }: { status: ConnectionStatus }) => setConnection(status);
    const onSynced = ({ state }: { state: boolean }) => setSynced(state);
    const onAuthenticated = ({ scope }: { scope: 'read-write' | 'readonly' }) => {
      setScope(scope);
      setAuthError(null);
    };
    const onAuthFailed = ({ reason }: { reason: string }) => setAuthError(reason);
    const onStateless = ({ payload }: { payload: string }) => {
      try {
        const message = JSON.parse(payload);
        if (message.type !== 'persistence') return;
        if (message.status === 'saved') {
          persisted.current = Y.decodeStateVector(fromBase64(message.stateVector));
          saveFailing.current = false;
        } else {
          saveFailing.current = true;
        }
        recompute();
      } catch {
        // Ignore malformed stateless messages.
      }
    };
    const onAwareness = () => {
      const list: Peer[] = [];
      provider.awareness?.getStates().forEach((state, clientId) => {
        if (state.user) list.push({ clientId, name: state.user.name, color: state.user.color });
      });
      setPeers(list);
    };

    provider.on('status', onStatus);
    provider.on('synced', onSynced);
    provider.on('authenticated', onAuthenticated);
    provider.on('authenticationFailed', onAuthFailed);
    provider.on('stateless', onStateless);
    provider.awareness?.on('change', onAwareness);
    ydoc.on('update', recompute);
    onAwareness();
    if (provider.isSynced) setSynced(true);
    return () => {
      provider.off('status', onStatus);
      provider.off('synced', onSynced);
      provider.off('authenticated', onAuthenticated);
      provider.off('authenticationFailed', onAuthFailed);
      provider.off('stateless', onStateless);
      provider.awareness?.off('change', onAwareness);
      ydoc.off('update', recompute);
    };
  }, [ydoc, provider]);

  const canEdit = scope === 'read-write' && synced && !authError;

  useEffect(() => {
    editor?.setEditable(canEdit);
  }, [editor, canEdit]);

  useEffect(() => {
    if (saveStatus === 'saved') return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [saveStatus]);

  if (authError) {
    return (
      <p className="banner error">
        {authError === 'forbidden'
          ? 'You no longer have access to this document.'
          : 'Your session is no longer valid. Please log in again.'}
      </p>
    );
  }

  return (
    <div className="editor-shell">
      <div className="editor-status">
        <StatusPill connection={connection} synced={synced} save={saveStatus} readOnly={scope === 'readonly'} />
        <ul className="presence" aria-label="Active collaborators">
          {peers.map((p) => (
            <li key={p.clientId}>
              <Avatar name={p.name} color={p.color} />
              <span className="sr-only">
                {p.name}
                {p.clientId === ydoc.clientID && ' (you)'}
              </span>
            </li>
          ))}
        </ul>
      </div>
      {editor && canEdit && <EditorToolbar editor={editor} />}
      {!synced && <p className="muted">Loading document…</p>}
      <EditorContent editor={editor} className={`editor ${synced ? '' : 'hidden'}`} />
      {editor && synced && <WordCount editor={editor} />}
    </div>
  );
}

function WordCount({ editor }: { editor: Editor }) {
  const words = useEditorState({
    editor,
    selector: ({ editor: e }) => e.getText({ blockSeparator: ' ' }).match(/\S+/g)?.length ?? 0,
  });
  return (
    <p className="muted small word-count">
      {words.toLocaleString()} {words === 1 ? 'word' : 'words'}
    </p>
  );
}

function StatusPill(props: { connection: ConnectionStatus; synced: boolean; save: SaveStatus; readOnly: boolean }) {
  let text: string;
  let tone: 'ok' | 'warn' | 'bad';
  if (props.connection !== 'connected') {
    text = props.connection === 'connecting' ? 'Connecting…' : 'Offline — reconnecting';
    tone = 'warn';
  } else if (!props.synced) {
    text = 'Syncing…';
    tone = 'warn';
  } else if (props.save === 'error') {
    text = 'Save failing — retrying';
    tone = 'bad';
  } else if (props.save === 'saving') {
    text = 'Saving…';
    tone = 'warn';
  } else {
    text = 'All changes saved';
    tone = 'ok';
  }
  return (
    <span className="status" data-tone={tone} role="status">
      <span className="dot" />
      {text}
      {props.readOnly && <span className="badge">view only</span>}
    </span>
  );
}
