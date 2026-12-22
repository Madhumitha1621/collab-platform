import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { gql, type DocumentMeta, type Member, type Workspace } from '../api';
import { Avatar, colorFor } from '../components/Avatar';
import { TimeAgo } from '../components/TimeAgo';
import { ROLE_LABELS } from '../format';
import { useDocumentTitle } from '../theme';

interface WorkspaceSummary extends Workspace {
  members: Array<Pick<Member, 'userId' | 'user'>>;
}

interface RecentDocument extends Pick<DocumentMeta, 'id' | 'title' | 'updatedAt'> {
  workspaceName: string;
}

const RECENT_LIMIT = 5;
const AVATAR_LIMIT = 5;

/** The latest edits across the given workspaces, fetched in one request. */
async function fetchRecent(workspaces: Workspace[]): Promise<RecentDocument[]> {
  if (workspaces.length === 0) return [];
  const params = workspaces.map((_, i) => `$w${i}: ID!`).join(', ');
  const fields = workspaces.map((_, i) => `w${i}: documents(workspaceId: $w${i}) { id title updatedAt }`).join('\n');
  const data = await gql<Record<string, RecentDocument[]>>(
    `query(${params}) { ${fields} }`,
    Object.fromEntries(workspaces.map((w, i) => [`w${i}`, w.id])),
  );
  return workspaces
    .flatMap((w, i) => data[`w${i}`].map((d) => ({ ...d, workspaceName: w.name })))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, RECENT_LIMIT);
}

export function WorkspacesPage() {
  const navigate = useNavigate();
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[] | null>(null);
  const [recent, setRecent] = useState<RecentDocument[]>([]);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  useDocumentTitle('Workspaces');

  useEffect(() => {
    let cancelled = false;
    gql<{ myWorkspaces: WorkspaceSummary[] }>(`query { myWorkspaces { id name ownerId myRole members { userId user { name } } } }`)
      .then(async (d) => {
        if (cancelled) return;
        setWorkspaces(d.myWorkspaces);
        const documents = await fetchRecent(d.myWorkspaces.slice(0, 20));
        if (!cancelled) setRecent(documents);
      })
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, []);

  async function create(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      const d = await gql<{ createWorkspace: { id: string } }>(
        `mutation($input: CreateWorkspaceInput!) { createWorkspace(input: $input) { id } }`,
        { input: { name } },
      );
      navigate(`/w/${d.createWorkspace.id}`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="home">
      {recent.length > 0 && (
        <section>
          <h2>Pick up where you left off</h2>
          <ul className="recent">
            {recent.map((d) => (
              <li key={d.id}>
                <Link to={`/d/${d.id}`}>{d.title}</Link>
                <span className="muted small">{d.workspaceName}</span>
                <TimeAgo iso={d.updatedAt} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h1>Workspaces</h1>
        <form className="inline-form" onSubmit={create}>
          <input
            placeholder="New workspace name"
            aria-label="New workspace name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={100}
          />
          <button type="submit">Create workspace</button>
        </form>
        {error && <p className="error">{error}</p>}
        {workspaces === null ? (
          !error && <p className="muted">Loading…</p>
        ) : workspaces.length === 0 ? (
          <div className="empty">
            <strong>Start with a workspace</strong>
            <p className="muted">A workspace holds your team's documents. Name one above, then invite people to it.</p>
          </div>
        ) : (
          <ul className="list">
            {workspaces.map((w) => (
              <li key={w.id}>
                <Link to={`/w/${w.id}`}>{w.name}</Link>
                <span className="badge">{ROLE_LABELS[w.myRole]}</span>
                <span className="avatar-stack">
                  {w.members.slice(0, AVATAR_LIMIT).map((m) => (
                    <Avatar key={m.userId} name={m.user.name} color={colorFor(m.userId)} />
                  ))}
                  <span className="muted small">
                    {w.members.length} {w.members.length === 1 ? 'member' : 'members'}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
