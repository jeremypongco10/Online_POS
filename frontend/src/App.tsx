import { useEffect, useLayoutEffect, useRef } from 'react';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { canAccessPos } from './auth/posAccess';
import { useSessionTimeout } from './auth/sessionTimeout';
import { ConfirmProvider } from './ConfirmDialog';
import { SnackbarProvider } from './Snackbar';
import { Login } from './Login';
import { PosScreen } from './pos/PosScreen';
import { AdminScreen } from './admin/AdminScreen';
import { useRouteState } from './routing';
import { useBrowserKeyGuard } from './useBrowserKeyGuard';
import './pos/pos.css';
import './admin/admin.css';

type View = 'pos' | 'admin';
const VIEWS: View[] = ['pos', 'admin'];

function Gate() {
  const { user, loading, endSession } = useAuth();
  const [view, setView] = useRouteState<View>(0, VIEWS, 'pos', (v) => (v === 'pos' ? '/' : `/${v}`));
  useSessionTimeout(user !== null, user !== null && view === 'pos' && canAccessPos(user), endSession);

  // Applies once per login, not on every render — otherwise clicking
  // "Back to POS" from the Back Office would immediately bounce a
  // non-cashier user right back out again, since that click also lands
  // them on view==='pos' at path '/'.
  const appliedDefaultFor = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!user || appliedDefaultFor.current === user.id) return;
    appliedDefaultFor.current = user.id;

    const noExplicitPathVisited = window.location.pathname === '/';
    if (!canAccessPos(user) && noExplicitPathVisited) {
      setView('admin');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // AuthContext.logout() already resets the URL itself back to "/" — this
  // clears the in-memory view state (and the redirect guard above) to
  // match, so a same-tab re-login doesn't inherit wherever the previous
  // session happened to be when they logged out. Guarded on the ref so it
  // never fires on first mount, before the initial auth check resolves.
  useEffect(() => {
    if (loading || user || appliedDefaultFor.current === null) return;
    appliedDefaultFor.current = null;
    setView('pos');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, loading]);

  if (loading) return <div className="loading-screen">Loading…</div>;
  if (!user) return <Login />;

  if (view === 'admin') {
    return <AdminScreen onBackToPos={() => setView('pos')} />;
  }

  // Not just a default-landing preference — a non-cashier role has no POS
  // access at all, so even a direct link to "/" falls back to the Back
  // Office instead of ever rendering the register.
  if (view === 'pos' && !canAccessPos(user)) {
    return <AdminScreen onBackToPos={() => setView('pos')} />;
  }

  return (
    <PosScreen
      onOpenAdmin={(path) => {
        setView('admin');
        // setView('admin') already pushes '/admin' — overwrite with the
        // deeper path (e.g. '/admin/returns') in the same
        // synchronous call, before AdminScreen's useRouteState hooks mount
        // and read window.location.pathname for the first time.
        if (path && window.location.pathname !== path) {
          window.history.pushState(null, '', path);
        }
      }}
    />
  );
}

function App() {
  // Here, not in Gate: Gate returns early for the loading and logged-out
  // states, but this has to hold on every screen the app can show.
  useBrowserKeyGuard();

  return (
    <AuthProvider>
      <SnackbarProvider>
        <ConfirmProvider>
          <Gate />
        </ConfirmProvider>
      </SnackbarProvider>
    </AuthProvider>
  );
}

export default App;
