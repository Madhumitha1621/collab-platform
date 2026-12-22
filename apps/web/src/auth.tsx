import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, gql, readToken, setUnauthenticatedHandler, writeToken, type User } from './api';

interface AuthState {
  user: User | null;
  token: string | null;
  loading: boolean;
  /** Set when a stored session couldn't be checked, e.g. because the server is unreachable. */
  sessionError: string | null;
  retry(): void;
  login(email: string, password: string): Promise<void>;
  register(name: string, email: string, password: string): Promise<void>;
  logout(): Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

const USER_FIELDS = 'id name email';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => readToken());
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(Boolean(token));
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const clear = useCallback(() => {
    writeToken(null);
    setToken(null);
    setUser(null);
    // The check in flight is cancelled by the token change, so it can't end the loading state itself.
    setLoading(false);
    setSessionError(null);
  }, []);

  useEffect(() => setUnauthenticatedHandler(clear), [clear]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setSessionError(null);
    gql<{ me: User }>(`query { me { ${USER_FIELDS} } }`)
      .then(({ me }) => !cancelled && setUser(me))
      .catch((err: ApiError) => {
        if (cancelled) return;
        // Only the server saying so ends the session. An outage must not sign anyone out.
        if (err.code === 'UNAUTHENTICATED') clear();
        else setSessionError(err.message);
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [token, clear, attempt]);

  const accept = useCallback((payload: { token: string; user: User }) => {
    writeToken(payload.token);
    setToken(payload.token);
    setUser(payload.user);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user,
      token,
      loading,
      sessionError,
      retry() {
        setLoading(true);
        setAttempt((n) => n + 1);
      },
      async login(email, password) {
        const data = await gql<{ login: { token: string; user: User } }>(
          `mutation($input: LoginInput!) { login(input: $input) { token user { ${USER_FIELDS} } } }`,
          { input: { email, password } },
        );
        accept(data.login);
      },
      async register(name, email, password) {
        const data = await gql<{ register: { token: string; user: User } }>(
          `mutation($input: RegisterInput!) { register(input: $input) { token user { ${USER_FIELDS} } } }`,
          { input: { name, email, password } },
        );
        accept(data.register);
      },
      async logout() {
        await gql(`mutation { logout }`).catch(() => undefined);
        clear();
      },
    }),
    [user, token, loading, sessionError, accept, clear],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
