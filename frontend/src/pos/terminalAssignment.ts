/**
 * Which branch and POS terminal THIS computer is. Kept in the browser,
 * per device: two tills at one branch are two computers, and each should
 * open on its own terminal (its own cash drawer, its own readings) — not
 * on whichever terminal happens to be listed first.
 *
 * Set from Settings → Terminal Setup, and also whenever a cashier picks
 * a different branch/terminal from the POS's account menu.
 */
const KEY = 'pos.terminalAssignment';

export interface TerminalAssignment {
  storeId: number | null;
  registerId: number | null;
}

export function getTerminalAssignment(): TerminalAssignment {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { storeId: null, registerId: null };
    const parsed = JSON.parse(raw) as Partial<TerminalAssignment>;
    return { storeId: Number(parsed.storeId) || null, registerId: Number(parsed.registerId) || null };
  } catch {
    return { storeId: null, registerId: null };
  }
}

export function setTerminalAssignment(next: Partial<TerminalAssignment>): void {
  try {
    const merged = { ...getTerminalAssignment(), ...next };
    localStorage.setItem(KEY, JSON.stringify(merged));
  } catch {
    // Blocked storage: the POS still works, it just falls back to the first terminal.
  }
}

export function clearTerminalAssignment(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
