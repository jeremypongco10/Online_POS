import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react';
import { api, setTokens, getAccessToken, setUnauthorizedHandler } from '../api/client';
import type { AuthUser } from '../api/types';
import { exitFullscreen } from '../fullscreen';
import { setCompanyTimeZone } from '../regional';
import { clearPosLock } from '../pos/useIdleLock';
import { markActivity, type SessionEndReason } from './sessionTimeout';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  sessionExpired: boolean;
  /** Why the last session ended on its own, for the Login screen's message — null after a plain expiry or a sign-out. */
  sessionEndReason: SessionEndReason | null;
  login: (identifier: string, password: string) => Promise<AuthUser>;
  logout: () => void;
  /** Signs out because the session timed out (idle, or its time limit), and says so on the Login screen. */
  endSession: (reason: SessionEndReason) => void;
  hasPermission: (slug: string) => boolean;
  /** Re-reads /auth/me into context. The auth payload carries the company's currency and tax system (see AuthController::attachCompanyProfile), so changing either in Settings has to refresh this or the rest of the app keeps rendering the old one until the next login. */
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  // Set during render, not in an effect: screens pick their default dates
  // in their own first render, which happens before an effect here would run.
  setCompanyTimeZone(user?.timezone);
  const [loading, setLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [sessionEndReason, setSessionEndReason] = useState<SessionEndReason | null>(null);

  useEffect(() => {
    if (!getAccessToken()) {
      setLoading(false);
      return;
    }
    api
      .get<AuthUser>('/auth/me')
      .then(setUser)
      .catch(() => setTokens(null, null))
      .finally(() => setLoading(false));
  }, []);

  // Any request anywhere in the app that comes back unauthenticated with no
  // way to recover (refresh failed, or there was never a valid session)
  // drops the user here — without this, a screen whose fetch 401s just
  // sits there silently instead of bouncing back to the Login screen.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser((prev) => {
        if (prev) {
          setSessionExpired(true);
          setSessionEndReason(null);
        }
        return null;
      });
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const login = useCallback(async (identifier: string, password: string) => {
    const data = await api.post<{ access_token: string; refresh_token: string; user: AuthUser }>(
      '/auth/login',
      { identifier, password }
    );
    setTokens(data.access_token, data.refresh_token);
    // A fresh sign-in has just proved the password — start the POS unlocked,
    // and the idle clock from now (not from before the last sign-out).
    clearPosLock();
    markActivity();
    const me = await api.get<AuthUser>('/auth/me');
    setSessionExpired(false);
    setSessionEndReason(null);
    setUser(me);
    // Returned (not just set into state) so the caller can act on the role
    // immediately — Login.tsx uses this to know, right after this promise
    // resolves and while the click that submitted the form still counts as
    // a user gesture, whether to request fullscreen. Reading `user` from
    // context instead would race the state update.
    return me;
  }, []);

  const refreshUser = useCallback(async () => {
    if (!getAccessToken()) return;
    // Deliberately swallows a failure rather than logging the user out:
    // this runs after a settings save that already succeeded, and the
    // only cost of a missed refresh is stale wording until the next
    // navigation. setUnauthorizedHandler above still handles a genuinely
    // dead session.
    try {
      setUser(await api.get<AuthUser>('/auth/me'));
    } catch {
      /* keep the existing user */
    }
  }, []);

  const signOut = useCallback((reason: SessionEndReason | null) => {
    api.post('/auth/logout').catch(() => {});
    setTokens(null, null);
    clearPosLock();
    setSessionExpired(reason !== null);
    setSessionEndReason(reason);
    setUser(null);
    // Unlike entering fullscreen (see fullscreen.ts), exiting needs no
    // user gesture — a deliberate "Log out" click should hand the browser
    // chrome straight back, not leave the next person staring at a
    // chrome-free Login screen.
    exitFullscreen();
    // Otherwise the address bar is left showing wherever they were (e.g.
    // /admin/team) while the Login screen renders over it — and the next
    // login (same tab, possibly a different user) would inherit that
    // stale path instead of starting clean.
    window.history.replaceState(null, '', '/');
  }, []);

  const logout = useCallback(() => signOut(null), [signOut]);
  const endSession = useCallback((reason: SessionEndReason) => signOut(reason), [signOut]);

  const hasPermission = useCallback(
    (slug: string) => user?.permissions.includes(slug) ?? false,
    [user]
  );

  return (
    <AuthContext.Provider value={{ user, loading, sessionExpired, sessionEndReason, login, logout, endSession, hasPermission, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
