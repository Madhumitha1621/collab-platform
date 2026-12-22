import { Fragment, type ReactNode } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth';
import { SearchBox } from './components/SearchBox';
import { AuthPage } from './pages/AuthPage';
import { DocumentPage } from './pages/DocumentPage';
import { InvitePage } from './pages/InvitePage';
import { WorkspacePage } from './pages/WorkspacePage';
import { WorkspacesPage } from './pages/WorkspacesPage';

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading, sessionError, retry } = useAuth();
  const location = useLocation();
  if (loading) return <p className="muted pad">Loading…</p>;
  if (!user && sessionError) {
    return (
      <div className="card notice-card" role="alert">
        <h1>Can't load your account</h1>
        <p className="muted">{sessionError}. You're still signed in.</p>
        <button onClick={retry}>Try again</button>
      </div>
    );
  }
  if (!user) return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  return <>{children}</>;
}

/** Remounts the page when the id in the URL changes, so nothing from the previous one lingers. */
function Keyed({ param, children }: { param: string; children: ReactNode }) {
  return <Fragment key={useParams()[param]}>{children}</Fragment>;
}

function Shell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  return (
    <div className="shell">
      <header className="topbar">
        <Link to="/" className="brand">
          Collab
        </Link>
        {user && <SearchBox />}
        {user && (
          <div className="topbar-user">
            <span className="muted">{user.name}</span>
            <button className="ghost" onClick={() => void logout()}>
              Log out
            </button>
          </div>
        )}
      </header>
      <main className="content">{children}</main>
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Shell>
          <Routes>
            <Route path="/login" element={<AuthPage mode="login" />} />
            <Route path="/register" element={<AuthPage mode="register" />} />
            <Route path="/" element={<RequireAuth><WorkspacesPage /></RequireAuth>} />
            <Route path="/w/:workspaceId" element={<RequireAuth><Keyed param="workspaceId"><WorkspacePage /></Keyed></RequireAuth>} />
            <Route path="/invite/:token" element={<RequireAuth><InvitePage /></RequireAuth>} />
            <Route path="/d/:documentId" element={<RequireAuth><Keyed param="documentId"><DocumentPage /></Keyed></RequireAuth>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Shell>
      </BrowserRouter>
    </AuthProvider>
  );
}
