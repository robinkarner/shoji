// Kaltstart-Marken und DB-Schreibzeit (Plan §0 C, §3.2 P0-Gate, §10.1 Zeilen 6–7; Befunde kaltstart-und-ladezeit,
// db-schreibzeit-drop). Reines Modul ohne React, RN und Reanimated: der Store (appStore.ts) und der Start (StoreBoot,
// _layout) dürfen es importieren, ohne die Vitest-Läufe des Stores an Reanimated zu binden. perfProbe.ts hängt die
// DB-Zeit an die passende Drag-Messung und gibt den Kaltstart in den Export.
//
// Marken zählen nur beim ersten Setzen (Neuladen nach Seed oder Import ist kein Kaltstart). Kosten: eine Zahl je Marke,
// je Schreibzugriff ein Funktionsaufruf – darum immer aktiv, auch ohne HUD.

import { coldStartFromMarks, type ColdStartMark, type ColdStartReport } from './perfStats';

const marks: Partial<Record<ColdStartMark, number>> = {};
let loadedItems: number | null = null;
let lastWrite: { ms: number; at: number } | null = null;
const dbListeners = new Set<(ms: number, at: number) => void>();

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/** Marke setzen (performance.now() auf JS); `items` bei 'dataLoaded' = Zahl der geladenen Elemente. */
export function markColdStart(mark: ColdStartMark, items?: number, at: number = nowMs()): void {
  if (marks[mark] !== undefined) return;
  marks[mark] = at;
  if (mark === 'dataLoaded' && items !== undefined && Number.isFinite(items)) loadedItems = items;
}

/** Kaltstart-Bericht; im Web beginnt performance.now() mit der Navigation, nativ ist der Ursprung unbekannt. */
export function coldStartReport(originIsNavigation: boolean = typeof document !== 'undefined'): ColdStartReport {
  return coldStartFromMarks(marks, loadedItems, originIsNavigation);
}

/** Dauer eines DB-Schreibzugriffs beim Drop (ms, gemessen um repository.applyPatches); `at` = Date.now(). */
export function recordDbWrite(ms: number, at: number = Date.now()): void {
  if (!Number.isFinite(ms) || ms < 0) return;
  lastWrite = { ms, at };
  for (const fn of dbListeners) fn(ms, at);
}

export function lastDbWrite(): { ms: number; at: number } | null {
  return lastWrite;
}

/** Benachrichtigung je Schreibzugriff (perfProbe ordnet ihn der letzten Drag-Messung zu); liefert die Abmeldung. */
export function onDbWrite(fn: (ms: number, at: number) => void): () => void {
  dbListeners.add(fn);
  return () => {
    dbListeners.delete(fn);
  };
}

/** Nur für Tests: alle Marken und den letzten Schreibzugriff vergessen. */
export function resetPerfMarks(): void {
  for (const k of Object.keys(marks) as ColdStartMark[]) delete marks[k];
  loadedItems = null;
  lastWrite = null;
}
