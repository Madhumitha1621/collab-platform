import { Fragment, lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth';
import { FeedbackProvider } from './components/Feedback';
import { TopBar } from './components/TopBar';
import { AuthPage } from './pages/AuthPage';
import { InvitePage } from './pages/InvitePage';
import { WorkspacePage } from './pages/WorkspacePage';
import { WorkspacesPage } from './pages/WorkspacesPage';

// The editor is most of the bundle, so it loads only when a document is opened.
const DocumentPage = lazy(() => import('./pages/DocumentPage').then((m) => ({ default: m.DocumentPage })));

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
  return (
    <div className="shell">
      <a className="skip-link" href="#content">
        Skip to content
      </a>
      <TopBar />
      <main className="content" id="content">
        <Suspense fallback={<p className="muted pad">Loading…</p>}>{children}</Suspense>
      </main>
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <FeedbackProvider>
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
      </FeedbackProvider>
    </AuthProvider>
  );
}
