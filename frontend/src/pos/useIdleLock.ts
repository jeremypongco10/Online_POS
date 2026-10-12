import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Kept in the browser so the lock survives a reload. Without it, anything
 * that reloaded the page — Edge waking a "sleeping" tab, the dev server
 * restarting, F5 — dropped the lock and handed the till back WITHOUT a
 * password. Per user: a different cashier signing in on this till isn't
 * greeted by someone else's lock.
 */
const STORE_KEY = 'pos.lock';

interface Stored {
  userId: number;
  locked: boolean;
  lastActivity: number;
}

function readStored(userId: number | null): Stored | null {
  if (userId === null) return null;
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Stored;
    return s.userId === userId ? s : null;
  } catch {
    return null;
  }
}

function writeStored(s: Stored): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(s));
  } catch {
    // Blocked storage: the lock still works in memory, it just won't survive a reload.
  }
}

/** Signing out ends the lock with the session — the next sign-in starts unlocked. */
export function clearPosLock(): void {
  try {
    localStorage.removeItem(STORE_KEY);
  } catch {
    // ignore
  }
}

/**
 * The POS screen's lock state — manual (the account menu's Lock Screen
 * button, always available) or automatic (after `idleMinutes` of no
 * activity, when that's configured above 0 in Back Office → Settings →
 * Security). Purely a client-side UI state: the JWT this tab already
 * holds is never touched by locking or unlocking, so the cart, held
 * sales, and everything else PosScreen owns survive a lock exactly as
 * they were the moment it happened. See PosLockScreen for the overlay
 * this drives, and AuthController::verifyPassword for how "unlock"
 * actually checks the password without disturbing that session.
 *
 * Idle is measured from the last activity's TIME, not by a countdown
 * alone: browsers pause timers in a background or sleeping tab, so the
 * countdown could still be waiting when the tab came back. Coming back
 * (tab shown again, window focused, page restored or reloaded) checks
 * the real time since the last activity and locks if it's past due.
 *
 * `idleMinutes <= 0` disables the automatic half only — the returned
 * `lock()` still always works, and a lock taken by hand still survives
 * a reload.
 */
export function useIdleLock(idleMinutes: number, userId: number | null) {
  const timeoutMs = idleMinutes > 0 ? idleMinutes * 60_000 : 0;

  // Start locked if this user's till was locked before the reload, or has
  // been idle past the limit since its last recorded activity.
  const [locked, setLocked] = useState(() => {
    const s = readStored(userId);
    if (!s) return false;
    return s.locked || (timeoutMs > 0 && Date.now() - s.lastActivity >= timeoutMs);
  });
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastActivityRef = useRef(readStored(userId)?.lastActivity ?? Date.now());
  // Read inside the listeners via a ref rather than re-subscribing them
  // on every lock/unlock.
  const lockedRef = useRef(locked);

  const persist = useCallback(
    (isLocked: boolean) => {
      if (userId !== null) writeStored({ userId, locked: isLocked, lastActivity: lastActivityRef.current });
    },
    [userId]
  );

  const lock = useCallback(() => {
    lockedRef.current = true;
    setLocked(true);
    persist(true);
  }, [persist]);

  const unlock = useCallback(() => {
    lockedRef.current = false;
    lastActivityRef.current = Date.now();
    setLocked(false);
    persist(false);
  }, [persist]);

  // Record the lock as soon as the page starts locked (from a reload).
  useEffect(() => {
    if (locked) persist(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (timeoutMs <= 0) return;

    function arm() {
      if (timerRef.current) clearTimeout(timerRef.current);
      const left = Math.max(0, lastActivityRef.current + timeoutMs - Date.now());
      timerRef.current = setTimeout(checkIdle, left);
    }

    /** Lock if the till has really been idle past the limit — by the clock, not the (possibly paused) timer. */
    function checkIdle() {
      if (lockedRef.current) return;
      if (Date.now() - lastActivityRef.current >= timeoutMs) lock();
      else arm();
    }

    let lastWrite = 0;
    function onActivity() {
      // Activity ON the lock screen (typing the password) doesn't count.
      if (lockedRef.current) return;
      // Coming back after the limit passed unnoticed (a paused timer):
      // this tap is the first thing after the idle period, so it locks
      // rather than counting as activity.
      if (Date.now() - lastActivityRef.current >= timeoutMs) {
        lock();
        return;
      }
      lastActivityRef.current = Date.now();
      // Saved at most every 15s — enough for a reload to know how long it's been idle.
      if (lastActivityRef.current - lastWrite > 15_000) {
        lastWrite = lastActivityRef.current;
        persist(false);
      }
      arm();
    }

    function onReturn() {
      if (document.visibilityState === 'visible') checkIdle();
    }

    // click rather than mousedown/mouseup separately, and no mousemove —
    // a customer-facing till sees near-constant idle mouse drift from
    // whoever's standing near it, which would make "5 minutes idle"
    // effectively never fire. Keydown/click/touchstart/scroll are all
    // genuine, deliberate interaction; that's what "not idle" should mean
    // here.
    const events: (keyof WindowEventMap)[] = ['keydown', 'click', 'touchstart', 'scroll'];
    events.forEach((event) => window.addEventListener(event, onActivity, { passive: true, capture: true }));
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    window.addEventListener('pageshow', onReturn);
    document.addEventListener('resume', onReturn);
    checkIdle();

    return () => {
      events.forEach((event) => window.removeEventListener(event, onActivity, { capture: true }));
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onReturn);
      window.removeEventListener('pageshow', onReturn);
      document.removeEventListener('resume', onReturn);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [timeoutMs, lock, persist]);

  return { locked, lock, unlock };
}
