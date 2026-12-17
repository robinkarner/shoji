// Never an older app at a database a newer one already lifted (Los 1.1-W Paket W3, W3-3; N394
// N396). W0-2: Dexie 4 opens a newer database silently (it
// catches the VersionError and opens without a number) and even adds what the old schema misses (schemaPatchMode, a write
// without the upgrade gate's backup). So the web gate reads the native version first (db.ts readNativeVersion) and does not open
// a newer one; an open tab whose database another tab lifts closes it (db.ts watchVersionChange). Pure: the decision and the words.
//
// The data stage of a native version is its tens: Dexie stores version × 10 and raises the number by one for each repair of the
// declared schema at the same version (60 → 61 at stage 6, W0-2), so 61 is still stage 6 – a stricter „> DB_VERSION × 10“ would
// lock a repaired stage-6 database out of the stage-6 app. Every later stage starts at its own tens: Dexie versions here are whole
// numbers (Rezept 7.6, „nächste freie Dexie-Version“; tests/unit/newerData.test.ts checks DB_SCHEMAS).

import { APP_NAME } from '../domain/appName';

/** The data stage of an IndexedDB native version (Dexie: version × 10, plus one per schema repair). */
export function dataStageOfNative(native: number): number {
  return Math.floor(native / 10);
}

/** True when the installed database (native version) belongs to a later data stage than `codeVersion`; none (undefined, 0) → false. */
export function isNewerData(native: number | null | undefined, codeVersion: number): boolean {
  if (native === null || native === undefined || !Number.isFinite(native) || native <= 0) return false;
  return dataStageOfNative(native) > codeVersion;
}

/** The message in place of the app (start and versionchange alike): what happened, why nothing opens, what to do. */
export const NEWER_DATA_TITLE = `Deine Daten sind schon von einer neueren ${APP_NAME}-Version.`;
export const NEWER_DATA_BODY = 'Diese Seite ist älter und öffnet sie nicht, damit nichts verloren geht. Bitte neu laden.';
export const NEWER_DATA_HINT = 'Kommt die Meldung danach wieder, liegt auf dem Server noch die ältere Version – dort zuerst die neuere ausliefern.';
export const NEWER_DATA_RELOAD = 'Neu laden';

/**
 * r14-wn3 (RV-W34-3): another tab lifted the data while this tab still held changes it could not store (refused, or past the
 * bound of watchVersionChange): the message names them under this heading (core/store/unsavedNames.ts), with what to do – each
 * line the record and, where known, what changed („„Fotos sortieren“: erledigt“). R14-WN3-B2: „prüfen und noch einmal ändern“,
 * not „eintragen“ (that read as „create it anew“).
 */
export const NEWER_DATA_UNSAVED_TITLE = 'Nicht gespeichert';
export const NEWER_DATA_UNSAVED_BODY = 'Diese Änderungen konnten vor dem Wechsel nicht mehr gespeichert werden. Bitte nach dem Neuladen prüfen und noch einmal ändern:';
/** Writes still running when the message came (none of them is named): they are most likely lost too. */
export const NEWER_DATA_UNSAVED_PENDING = 'Dazu kamen Änderungen der letzten Sekunden – bitte nach dem Neuladen prüfen.';
