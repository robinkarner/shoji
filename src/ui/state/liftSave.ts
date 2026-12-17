// The tab's last save when another tab lifts the database (r14-wn3, Auftrag runde14-1.1-web-nacharbeit Paket WN3 requirement 1,
// RV-W34-3; W3-3 in src/core/store/db.ts watchVersionChange): IndexedDB holds the other tab's lift until this tab closes its
// connection, so this tab writes everything it still holds first – the open drafts, the whole write chain (also what is added
// meanwhile) and the writes waiting for „Erneut versuchen“ once more – within VERSIONCHANGE_SAVE_MS. Only then the database closes
// for good. What still could not be stored – refused again, or queued past the bound (it fails at once on the closed database and
// waits as a held write) – the message in place of the app names under „Nicht gespeichert“ (NewerDataBlocked), never dropped
// without a word. Before (W3), the tab closed after 2 s whatever was still queued, and it was lost with the next reload.
// R14-WN3-B1: the document editor's pending text (autosave 500 ms) is an open draft too (DocumentEditor registers its flush), and a
// document text that still fails waits as a draft (unsavedDrafts) and is named like a held write.

import { retryUnsavedWrites, unsavedChangeNames, unsavedWriteCount, writesSettled } from './appStore';
import { saveOpenDrafts } from './openDrafts';

/**
 * After the close the rest of the chain fails at once (closed for good; a refused write is tried once more after WRITE_RETRY_MS)
 * and waits as a held write: this long the message waits for it before it names what waits.
 */
export const AFTER_CLOSE_MS = 3000;

/** Everything the tab holds into the database that is about to be lifted (watchVersionChange bounds it). */
export async function saveBeforeLift(): Promise<void> {
  saveOpenDrafts();
  await writesSettled();
  if (unsavedWriteCount() === 0) return;
  // writes the database refused twice: once more while it is still open (a full or busy database may have let go meanwhile)
  await retryUnsavedWrites();
  await writesSettled();
}

/** What the message names after the close. `pending`: writes still running after AFTER_CLOSE_MS (not named, counted as unknown). */
export interface LiftOutcome {
  unsaved: string[];
  pending: boolean;
}

/**
 * The database is closed for good: waits (at most `waitMs`) until the rest of the chain failed and waits as held writes, then names
 * them (unsavedChangeNames). R14-WN3-B1: first the open drafts once more – what was typed while the tab saved (after its
 * saveOpenDrafts) fails at once on the closed database and is named, instead of failing unnamed when the message unmounts the field.
 */
export async function unsavedAfterLift(waitMs = AFTER_CLOSE_MS): Promise<LiftOutcome> {
  saveOpenDrafts();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settled = await Promise.race([
    writesSettled().then(() => true),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), waitMs);
    }),
  ]);
  clearTimeout(timer);
  return { unsaved: unsavedChangeNames(), pending: !settled };
}
