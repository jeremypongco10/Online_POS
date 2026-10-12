/**
 * How a store reads in every store dropdown: "PUREGOLD DAU (101)".
 * Name first, so typing to search still works by name; the code tells
 * apart branches with similar names and matches what staff call them.
 */
export function storeLabel(s: { name: string; code?: string | null }): string {
  return s.code ? `${s.name} (${s.code})` : s.name;
}
