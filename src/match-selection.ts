/**
 * match-selection.ts - hand one chosen stick from the "My sticks" screen to the Match screen.
 * The selection is read once. Opening Match from the nav leaves it empty.
 */

export interface MatchSelection {
  role: 'creditor' | 'debtor';
  recordHash: Uint8Array;
}

let pending: MatchSelection | null = null;

export function selectStickForMatch(selection: MatchSelection): void {
  pending = { role: selection.role, recordHash: Uint8Array.from(selection.recordHash) };
}

/** Return the pending selection and clear it. */
export function takeMatchSelection(): MatchSelection | null {
  const selection = pending;
  pending = null;
  return selection;
}
