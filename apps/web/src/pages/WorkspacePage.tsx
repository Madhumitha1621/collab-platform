import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError, gql, subscribe, type DocumentMeta, type Member, type Role, type Workspace } from '../api';
import { useAuth } from '../auth';
import { ActivityFeed } from '../components/ActivityFeed';
import { Avatar, colorFor } from '../components/Avatar';
import { useFeedback } from '../components/Feedback';
import { TimeAgo } from '../components/TimeAgo';
import { ROLE_LABELS } from '../format';
import { useDocumentTitle } from '../theme';

interface WorkspaceDetail extends Workspace {
  members: Member[];
}

const ROLES: Role[] = ['OWNER', 'EDITOR', 'VIEWER'];

interface PendingInvitation {
  id: string;
  email: string;
  role: Role;
  expiresAt: string;
}

export function WorkspacePage() {
  const { workspaceId = '' } = useParams();
  const { user } = useAuth();
  const [workspace, setWorkspace] = useState<WorkspaceDetail | null>(null);
  const [allDocuments, setDocuments] = useState<DocumentMeta[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Role>('EDITOR');
  const [invitations, setInvitations] = useState<PendingInvitation[]>([]);
  const [activityVersion, setActivityVersion] = useState(0);

  const { confirm, prompt, toast } = useFeedback();
  useDocumentTitle(workspace?.name);

  const load = useCallback(async () => {
    try {
      const data = await gql<{ workspace: WorkspaceDetail; documents: DocumentMeta[] }>(
        `query($id: ID!) {
          workspace(id: $id) { id name ownerId myRole members { userId role user { id name email } } }
          documents(workspaceId: $id, includeArchived: true) { id workspaceId title updatedAt archivedAt myRole }
        }`,
        { id: workspaceId },
      );
      setWorkspace(data.workspace);
      setDocuments(data.documents);
      setError(null);
      if (data.workspace.myRole === 'OWNER') {
        const pending = await gql<{ workspaceInvitations: PendingInvitation[] }>(
          `query($id: ID!) { workspaceInvitations(workspaceId: $id) { id email role expiresAt } }`,
          { id: workspaceId },
        );
        setInvitations(pending.workspaceInvitations);
      }
    } catch (err) {
      setError((err as Error).message);
      // Losing access clears the page; a failed background refresh keeps what's already shown.
      if (['NOT_FOUND', 'FORBIDDEN'].includes((err as ApiError).code)) setWorkspace(null);
    }
  }, [workspaceId]);

  useEffect(() => {
    void load();
    // Any workspace activity (new docs, renames, membership changes) refreshes the view.
    return subscribe(
      `subscription($id: ID!) { workspaceActivity(workspaceId: $id) { type } }`,
      { id: workspaceId },
      () => {
        void load();
        setActivityVersion((v) => v + 1);
      },
    );
  }, [workspaceId, load]);

  async function run(action: () => Promise<unknown>, done?: string) {
    setError(null);
    try {
      await action();
      if (done) toast(done);
      await load();
      setActivityVersion((v) => v + 1);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function renameWorkspace(current: string) {
    const name = await prompt({ title: 'Rename workspace', label: 'Workspace name', action: 'Rename', initial: current, maxLength: 100 });
    if (!name || name === current) return;
    await run(
      () => gql(`mutation($input: UpdateWorkspaceInput!) { updateWorkspace(input: $input) { id } }`, { input: { id: workspaceId, name } }),
      'Workspace renamed',
    );
  }

  async function renameDocument(d: DocumentMeta) {
    const title = await prompt({ title: 'Rename document', label: 'Title', action: 'Rename', initial: d.title, maxLength: 200 });
    if (!title || title === d.title) return;
    await run(
      () => gql(`mutation($input: RenameDocumentInput!) { renameDocument(input: $input) { id } }`, { input: { id: d.id, title } }),
      'Document renamed',
    );
  }

  async function archiveDocument(d: DocumentMeta) {
    const confirmed = await confirm({
      title: `Archive “${d.title}”?`,
      body: 'Anyone editing it right now is disconnected. You can restore it from the archive at any time.',
      action: 'Archive document',
    });
    if (!confirmed) return;
    await run(() => gql(`mutation($id: ID!) { archiveDocument(id: $id) { id } }`, { id: d.id }), `Archived “${d.title}”`);
  }

  async function removeMember(m: Member) {
    const confirmed = await confirm({
      title: `Remove ${m.user.name}?`,
      body: 'They lose access to every document in this workspace immediately.',
      action: 'Remove member',
      danger: true,
    });
    if (!confirmed) return;
    await run(
      () =>
        gql(`mutation($input: RemoveWorkspaceMemberInput!) { removeWorkspaceMember(input: $input) }`, {
          input: { workspaceId, userId: m.userId },
        }),
      `Removed ${m.user.name}`,
    );
  }

  if (!workspace) return error ? <p className="error pad">{error}</p> : <p className="muted pad">Loading…</p>;

  const canEdit = workspace.myRole !== 'VIEWER';
  const isOwner = workspace.myRole === 'OWNER';
  const documents = allDocuments.filter((d) => !d.archivedAt);
  const archived = allDocuments.filter((d) => d.archivedAt);

  return (
    <div className="workspace-layout">
      <section>
        <p className="crumbs">
          <Link to="/">All workspaces</Link>
        </p>
        <div className="title-row">
          <h1>{workspace.name}</h1>
          {isOwner && (
            <button className="ghost" onClick={() => void renameWorkspace(workspace.name)}>
              Rename workspace
            </button>
          )}
        </div>
        {error && <p className="error">{error}</p>}
        {canEdit && (
          <form
            className="inline-form"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              void run(async () => {
                await gql(`mutation($input: CreateDocumentInput!) { createDocument(input: $input) { id } }`, {
                  input: { workspaceId, title },
                });
                setTitle('');
              });
            }}
          >
            <input placeholder="New document title" aria-label="New document title" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
            <button type="submit">New document</button>
          </form>
        )}
        {documents.length === 0 ? (
          <div className="empty">
            <strong>No documents yet</strong>
            <p className="muted">{canEdit ? 'Give the first one a title above.' : 'Documents appear here once an editor creates one.'}</p>
          </div>
        ) : (
          <ul className="list">
            {documents.map((d) => (
              <li key={d.id}>
                <Link to={`/d/${d.id}`}>{d.title}</Link>
                <TimeAgo iso={d.updatedAt} prefix="Edited " />
                {canEdit && (
                  <span className="row-actions">
                    <button
                      className="ghost"
                      onClick={() => void renameDocument(d)}
                    >
                      Rename
                    </button>
                    <button
                      className="ghost"
                      onClick={() => void archiveDocument(d)}
                    >
                      Archive
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {archived.length > 0 && (
          <details className="archived">
            <summary>Archived ({archived.length})</summary>
            <ul className="list">
              {archived.map((d) => (
                <li key={d.id}>
                  <Link to={`/d/${d.id}`}>{d.title}</Link>
                  <span className="muted small">archived {new Date(d.archivedAt!).toLocaleDateString()}</span>
                  {canEdit && (
                    <span className="row-actions">
                      <button
                        className="ghost"
                        onClick={() =>
                          void run(() => gql(`mutation($id: ID!) { unarchiveDocument(id: $id) { id } }`, { id: d.id }), `Restored “${d.title}”`)
                        }
                      >
                        Restore
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <aside className="card">
        <h2>Members</h2>
        <ul className="members">
          {workspace.members.map((m) => (
            <li key={m.userId}>
              <div className="person">
                <Avatar name={m.user.name} color={colorFor(m.userId)} />
                <div>
                  <strong>{m.user.name}</strong>
                  {m.userId === user?.id && <span className="muted"> (you)</span>}
                  <div className="muted small">{m.user.email}</div>
                </div>
              </div>
              {isOwner && m.userId !== workspace.ownerId ? (
                <span className="row-actions">
                  <select
                    value={m.role}
                    aria-label={`Role for ${m.user.name}`}
                    onChange={(e) =>
                      void run(() =>
                        gql(`mutation($input: UpdateMemberRoleInput!) { updateMemberRole(input: $input) { userId } }`, {
                          input: { workspaceId, userId: m.userId, role: e.target.value },
                        }),
                      )
                    }
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                  <button
                    className="ghost danger"
                    aria-label={`Remove ${m.user.name}`}
                    onClick={() => void removeMember(m)}
                  >
                    Remove
                  </button>
                </span>
              ) : (
                <span className="badge">{ROLE_LABELS[m.role]}</span>
              )}
            </li>
          ))}
        </ul>
        {isOwner && (
          <form
            className="stack"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              void run(async () => {
                await gql(`mutation($input: SendWorkspaceInvitationInput!) { sendWorkspaceInvitation(input: $input) { id } }`, {
                  input: { workspaceId, email: inviteEmail, role: inviteRole },
                });
                setInviteEmail('');
              }, `Invitation sent to ${inviteEmail}`);
            }}
          >
            <label>
              Invite by email
              <input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} required />
            </label>
            <div className="inline-form">
              <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as Role)} aria-label="Role">
                <option value="EDITOR">Editor</option>
                <option value="VIEWER">Viewer</option>
                <option value="OWNER">Owner</option>
              </select>
              <button type="submit">Send invite</button>
            </div>
          </form>
        )}
        {isOwner && invitations.length > 0 && (
          <>
            <h3>Pending invitations</h3>
            <ul className="members">
              {invitations.map((inv) => (
                <li key={inv.id}>
                  <div>
                    {inv.email}
                    <div className="muted small">
                      {ROLE_LABELS[inv.role]}, expires {new Date(inv.expiresAt).toLocaleDateString()}
                    </div>
                  </div>
                  <button
                    className="ghost danger"
                    onClick={() =>
                      void run(
                        () => gql(`mutation($id: ID!) { revokeWorkspaceInvitation(id: $id) }`, { id: inv.id }),
                        `Revoked the invitation for ${inv.email}`,
                      )
                    }
                  >
                    Revoke
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </aside>
      <div className="workspace-activity">
        <ActivityFeed workspaceId={workspaceId} version={activityVersion} />
      </div>
    </div>
  );
}
