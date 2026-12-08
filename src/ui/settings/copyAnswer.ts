// The answer of a copy button on the sync pages (r14-gf17, Auftrag runde14-1.0.1 Paket GF17 requirement 4; Gleichheit F-9): the
// web copies and says „Kopiert“ (or „Nicht kopiert“); the app shares („Teilen …“, platform/clipboard COPY_WORDS) and says nothing –
// the share sheet was the answer, a dismissed one is no failure.

import { COPY_WORDS } from '@/platform/clipboard';

/** The button's label: `rest` until pressed (and always in the app), then „Kopiert“ or, failed, `failed` (else `rest` again). */
export function copyAnswer(result: boolean | undefined, rest: string, failed?: string): string {
  if (!COPY_WORDS.answers || result === undefined) return rest;
  return result ? 'Kopiert' : (failed ?? rest);
}

/** The setter for a copy's result – in the app none is kept (no „Kopiert“, no failure line under a dismissed sheet). */
export function answered(set: (ok: boolean) => void): (ok: boolean) => void {
  return (ok) => {
    if (COPY_WORDS.answers) set(ok);
  };
}
