import { useEffect, useRef } from 'react';

/**
 * When a signed-in session ends:
 *  - after IDLE_MINUTES with no click, key or touch in the Back Office;
 *  - always at the end of the sign-in's time limit (12 hours, set by the
 *    server and carried in the refresh token as `session_ends`) — on the
 *    POS not while a sale is in progress, which finishes first.
 *
 * The POS till itself never idles out: it sits untouched between
 * customers and has its own screen lock (useIdleLock). An open POS tab
 * counts as activity, so a Back Office tab beside it stays signed in too.
 *
 * Activity is shared across tabs through localStorage, so a busy tab keeps
 * a quiet one signed in, and reopening the app after days away signs out
 * at once instead of carrying on.
 */
export const IDLE_MINUTES = 30;

export type SessionEndReason = 'idle' | 'limit';

const ACTIVITY_KEY = 'last_activity';
const CHECK_EVERY_MS = 20_000;
const ACTIVITY_THROTTLE_MS = 15_000;

let saleInProgress = false;

/** Set by the POS while a sale is under way, so the time limit waits for it. */
export function setSaleInProgress(value: boolean): void {
  saleInProgress = value;
}

export function markActivity(): void {
  try {
    localStorage.setItem(ACTIVITY_KEY, String(Date.now()));
  } catch {
    /* storage blocked: the time limit still applies */
  }
}

function lastActivity(): number | null {
  try {
    const v = Number(localStorage.getItem(ACTIVITY_KEY));
    return v > 0 ? v : null;
  } catch {
    return null;
  }
}

/** When the session must end (ms), read from the refresh token; null for a token from before the limit existed. */
function sessionEndsAt(): number | null {
  try {
    const token = localStorage.getItem('refresh_token');
    if (!token) return null;
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { session_ends?: number };
    return payload.session_ends ? payload.session_ends * 1000 : null;
  } catch {
    return null;
  }
}

/**
 * Watches the session while someone is signed in and calls `onEnd` once it
 * has to end. `onPos`: this tab is showing the POS till.
 */
export function useSessionTimeout(signedIn: boolean, onPos: boolean, onEnd: (reason: SessionEndReason) => void): void {
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  useEffect(() => {
    if (!signedIn) return;

    let lastMark = 0;
    const onActivity = () => {
      const now = Date.now();
      if (now - lastMark < ACTIVITY_THROTTLE_MS) return;
      lastMark = now;
      markActivity();
    };

    const check = () => {
      const now = Date.now();
      const ends = sessionEndsAt();
      if (ends !== null && now >= ends && !(onPos && saleInProgress)) {
        onEndRef.current('limit');
        return;
      }
      if (onPos) {
        markActivity();
        return;
      }
      const last = lastActivity();
      if (last !== null && now - last >= IDLE_MINUTES * 60_000) {
        onEndRef.current('idle');
      }
    };

    if (lastActivity() === null) markActivity();
    check();
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'mousemove'] as const;
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    // A tab brought back to the front checks straight away rather than on
    // the next tick, so returning after hours away signs out before
    // anything else happens.
    const onVisible = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(check, CHECK_EVERY_MS);

    return () => {
      events.forEach((e) => window.removeEventListener(e, onActivity));
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
    };
  }, [signedIn, onPos]);
}
