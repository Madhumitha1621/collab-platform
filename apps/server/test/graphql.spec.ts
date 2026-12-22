import { addMember, gql, registerUser, resetDatabase, setupWorkspace, startApp, type TestApp } from './helpers';

describe('GraphQL API: authentication and authorization', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startApp();
    await resetDatabase(t.app);
  });
  afterAll(() => t.close());

  it('rejects unauthenticated access to private data', async () => {
    const res = await gql(t.app, `{ myWorkspaces { id } }`);
    expect(res.errors?.[0].extensions.code).toBe('UNAUTHENTICATED');
  });

  it('rejects invalid tokens', async () => {
    const res = await gql(t.app, `{ me { id } }`, {}, 'not-a-jwt');
    expect(res.errors?.[0].extensions.code).toBe('UNAUTHENTICATED');
  });

  it('validates input', async () => {
    const res = await gql(t.app, `mutation { register(input: { name: "x", email: "not-an-email", password: "short" }) { token } }`);
    expect(res.errors?.[0].extensions.code).toBe('BAD_REQUEST');
  });

  it('rejects names and titles made only of whitespace, and trims the rest', async () => {
    const { owner, workspaceId } = await setupWorkspace(t.app);
    const create = (title: string) =>
      gql(t.app, `mutation($i: CreateDocumentInput!) { createDocument(input: $i) { title } }`, { i: { workspaceId, title } }, owner.token);
    expect((await create('   ')).errors?.[0].extensions.code).toBe('BAD_REQUEST');
    expect((await create('  Roadmap ')).data.createDocument.title).toBe('Roadmap');
    const workspace = await gql(t.app, `mutation { createWorkspace(input: { name: "   " }) { id } }`, {}, owner.token);
    expect(workspace.errors?.[0].extensions.code).toBe('BAD_REQUEST');
  });

  it('reports a clear error when the same address signs up or is added twice at once', async () => {
    const email = `race-${Date.now()}@example.com`;
    const signUps = await Promise.all(
      [1, 2, 3].map(() =>
        gql(t.app, `mutation($i: RegisterInput!) { register(input: $i) { token } }`, { i: { name: 'Race', email, password: 'password123' } }),
      ),
    );
    expect(signUps.filter((r) => r.data?.register)).toHaveLength(1);
    expect(signUps.flatMap((r) => r.errors ?? []).map((e) => e.extensions.code)).toEqual(['BAD_REQUEST', 'BAD_REQUEST']);

    const { owner, workspaceId } = await setupWorkspace(t.app);
    const added = await Promise.allSettled([1, 2].map(() => addMember(t.app, owner.token, workspaceId, email, 'VIEWER')));
    expect(added.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(String((added.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason)).toContain('already a member');
  });

  it('logs in, and logout revokes the token', async () => {
    const user = await registerUser(t.app, 'alice');
    const login = await gql(t.app, `mutation($i: LoginInput!) { login(input: $i) { token } }`, {
      i: { email: user.user.email, password: 'password123' },
    });
    const token = login.data.login.token;
    expect((await gql(t.app, `{ me { id } }`, {}, token)).data.me.id).toBe(user.user.id);

    await gql(t.app, `mutation { logout }`, {}, token);
    const after = await gql(t.app, `{ me { id } }`, {}, token);
    expect(after.errors?.[0].extensions.code).toBe('UNAUTHENTICATED');
  });

  it('rejects a wrong password with a generic message', async () => {
    const user = await registerUser(t.app, 'bob');
    const res = await gql(t.app, `mutation($i: LoginInput!) { login(input: $i) { token } }`, {
      i: { email: user.user.email, password: 'wrong-password' },
    });
    expect(res.errors?.[0]).toMatchObject({ message: 'Invalid email or password', extensions: { code: 'UNAUTHENTICATED' } });
  });

  it('throttles repeated failed sign-ins without locking other accounts', async () => {
    const [target, other] = [await registerUser(t.app, 'target'), await registerUser(t.app, 'other')];
    const login = (email: string, password: string) =>
      gql(t.app, `mutation($i: LoginInput!) { login(input: $i) { token } }`, { i: { email, password } });

    const attempts = await Promise.all(Array.from({ length: 14 }, () => login(target.user.email, 'wrong-password')));
    const codes = attempts.map((r) => r.errors?.[0].extensions.code);
    // Parallel guesses can't outrun the counter: exactly 10 get a password check.
    expect(codes.filter((c) => c === 'UNAUTHENTICATED')).toHaveLength(10);
    expect(codes.filter((c) => c === 'TOO_MANY_REQUESTS')).toHaveLength(4);

    // Even the right password is refused until the window passes.
    const blocked = await login(target.user.email, 'password123');
    expect(blocked.errors?.[0].extensions.code).toBe('TOO_MANY_REQUESTS');
    expect((await login(other.user.email, 'password123')).data.login.token).toBeDefined();
  });

  it('hides workspaces and documents from non-members', async () => {
    const { workspaceId, documentId } = await setupWorkspace(t.app);
    const outsider = await registerUser(t.app, 'outsider');

    expect((await gql(t.app, `{ myWorkspaces { id } }`, {}, outsider.token)).data.myWorkspaces).toEqual([]);
    const ws = await gql(t.app, `query($id: ID!) { workspace(id: $id) { id } }`, { id: workspaceId }, outsider.token);
    expect(ws.errors?.[0].extensions.code).toBe('NOT_FOUND');
    const doc = await gql(t.app, `query($id: ID!) { document(id: $id) { id title } }`, { id: documentId }, outsider.token);
    expect(doc.errors?.[0].extensions.code).toBe('NOT_FOUND');
    const docs = await gql(t.app, `query($id: ID!) { documents(workspaceId: $id) { id } }`, { id: workspaceId }, outsider.token);
    expect(docs.errors?.[0].extensions.code).toBe('NOT_FOUND');
  });

  it('rejects malformed ids', async () => {
    const user = await registerUser(t.app, 'carol');
    const res = await gql(t.app, `query { document(id: "../../etc") { id } }`, {}, user.token);
    expect(res.errors?.[0].extensions.code).toBe('BAD_REQUEST');
  });

  it('enforces roles: viewers read, editors write, only owners manage members', async () => {
    const { owner, workspaceId, documentId } = await setupWorkspace(t.app);
    const viewer = await registerUser(t.app, 'viewer');
    const editor = await registerUser(t.app, 'editor');
    await addMember(t.app, owner.token, workspaceId, viewer.user.email, 'VIEWER');
    await addMember(t.app, owner.token, workspaceId, editor.user.email, 'EDITOR');

    const read = await gql(t.app, `query($id: ID!) { document(id: $id) { title myRole } }`, { id: documentId }, viewer.token);
    expect(read.data.document).toEqual({ title: 'Spec', myRole: 'VIEWER' });

    const create = `mutation($input: CreateDocumentInput!) { createDocument(input: $input) { id } }`;
    const denied = await gql(t.app, create, { input: { workspaceId, title: 'Nope' } }, viewer.token);
    expect(denied.errors?.[0].extensions.code).toBe('FORBIDDEN');
    const allowed = await gql(t.app, create, { input: { workspaceId, title: 'Yes' } }, editor.token);
    expect(allowed.data.createDocument.id).toBeDefined();

    const rename = await gql(
      t.app,
      `mutation($input: RenameDocumentInput!) { renameDocument(input: $input) { title } }`,
      { input: { id: documentId, title: 'Renamed' } },
      viewer.token,
    );
    expect(rename.errors?.[0].extensions.code).toBe('FORBIDDEN');

    const promote = await gql(
      t.app,
      `mutation($input: UpdateMemberRoleInput!) { updateMemberRole(input: $input) { role } }`,
      { input: { workspaceId, userId: viewer.user.id, role: 'EDITOR' } },
      editor.token,
    );
    expect(promote.errors?.[0].extensions.code).toBe('FORBIDDEN');
  });

  it('archives documents and hides them from the default listing', async () => {
    const { owner, workspaceId, documentId } = await setupWorkspace(t.app);
    const archived = await gql(t.app, `mutation($id: ID!) { archiveDocument(id: $id) { archivedAt } }`, { id: documentId }, owner.token);
    expect(archived.data.archiveDocument.archivedAt).toBeTruthy();
    const list = await gql(t.app, `query($id: ID!) { documents(workspaceId: $id) { id } }`, { id: workspaceId }, owner.token);
    expect(list.data.documents).toEqual([]);
    const all = await gql(
      t.app,
      `query($id: ID!) { documents(workspaceId: $id, includeArchived: true) { id } }`,
      { id: workspaceId },
      owner.token,
    );
    expect(all.data.documents).toHaveLength(1);
  });

  it('lets editors, but not viewers, bring an archived document back', async () => {
    const { owner, workspaceId, documentId } = await setupWorkspace(t.app);
    const viewer = await registerUser(t.app, 'viewer');
    await addMember(t.app, owner.token, workspaceId, viewer.user.email, 'VIEWER');
    const unarchive = (token: string) =>
      gql(t.app, `mutation($id: ID!) { unarchiveDocument(id: $id) { archivedAt } }`, { id: documentId }, token);

    expect((await unarchive(owner.token)).errors?.[0].extensions.code).toBe('BAD_REQUEST');
    await gql(t.app, `mutation($id: ID!) { archiveDocument(id: $id) { id } }`, { id: documentId }, owner.token);
    expect((await unarchive(viewer.token)).errors?.[0].extensions.code).toBe('FORBIDDEN');
    expect((await unarchive(owner.token)).data.unarchiveDocument.archivedAt).toBeNull();
    const list = await gql(t.app, `query($id: ID!) { documents(workspaceId: $id) { id } }`, { id: workspaceId }, owner.token);
    expect(list.data.documents).toEqual([{ id: documentId }]);
  });

  it('protects the workspace owner from removal', async () => {
    const { owner, workspaceId } = await setupWorkspace(t.app);
    const res = await gql(
      t.app,
      `mutation($input: RemoveWorkspaceMemberInput!) { removeWorkspaceMember(input: $input) }`,
      { input: { workspaceId, userId: owner.user.id } },
      owner.token,
    );
    expect(res.errors?.[0].extensions.code).toBe('BAD_REQUEST');
  });
});
