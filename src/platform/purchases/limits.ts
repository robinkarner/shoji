// Free-Grenzen (Konzept §17, Plan §8.5, §13 „Free kappt Spalten (4) und Zeitbereiche (2)“) als reine Daten und Prüffunktionen.
// Regeln aus Konzept §17: Nie hinter Pro stehen Datenexport (JSON, ICS), Sicherheit und Undo. Bei Pro-Ende wird nichts
// gelöscht — über der Grenze bleibt alles lesbar und erledigbar, nur Neuanlegen ist gesperrt; Sync pausiert.
// Reines TypeScript ohne React Native, damit Vitest die Grenzen prüfen kann (tests/unit/limits.test.ts).

import { MAX_COLUMNS } from '@/core/domain/columns';

export type Tier = 'free' | 'pro';

export interface TierLimits {
  columns: number;
  timeRanges: number;
  documentsPerItem: number;
  sync: boolean;
  /** Systemkalender und graue Fremdtermin-Ebene (Stufe 2/4); ICS-Export gibt es in beiden. */
  systemCalendar: boolean;
  monthView: boolean;
  /** Dokumentenablage als Ordnerstruktur Kategorie/Jahr/KW/Aufgabe. */
  documentFolder: boolean;
}

export const FREE_LIMITS: TierLimits = {
  columns: 4,
  timeRanges: 2,
  documentsPerItem: 1,
  sync: false,
  systemCalendar: false,
  monthView: false,
  documentFolder: false,
};

/**
 * Pinboards in Free (C-E5 d, r12c/p17a): one pinboard, 50 cards – constants only, nothing checks them yet (Pro ends nothing:
 * the rules above apply once they are active).
 */
// proposal, unconfirmed (E-08d/E-09e, BR-9)
export const FREE_CANVAS_LIMITS = { canvases: 1, canvasCards: 50 } as const;

/** Pro: „unbegrenzt“ — die Spaltenzahl kappt trotzdem die Layout-Entscheidung 5 (MAX_COLUMNS). */
export const PRO_LIMITS: TierLimits = {
  columns: Infinity,
  timeRanges: Infinity,
  documentsPerItem: Infinity,
  sync: true,
  systemCalendar: true,
  monthView: true,
  documentFolder: true,
};

export function limitsFor(tier: Tier): TierLimits {
  return tier === 'pro' ? PRO_LIMITS : FREE_LIMITS;
}

/** Noch eine Spalte anlegen? Free bis 4, Pro bis MAX_COLUMNS (Entscheidung 5). */
export function canAddColumn(tier: Tier, columnCount: number): boolean {
  return columnCount < Math.min(limitsFor(tier).columns, MAX_COLUMNS);
}

export function canAddTimeRange(tier: Tier, timeRangeCount: number): boolean {
  return timeRangeCount < limitsFor(tier).timeRanges;
}

/** Noch ein Dokument an diese Aufgabe hängen? (Free: eines je Aufgabe.) */
export function canAddDocument(tier: Tier, documentsOnItem: number): boolean {
  return documentsOnItem < limitsFor(tier).documentsPerItem;
}

export function canSync(tier: Tier): boolean {
  return limitsFor(tier).sync;
}

export type LimitKind = 'columns' | 'timeRanges' | 'documentsPerItem' | 'sync';

export interface UsageCounts {
  columns: number;
  timeRanges: number;
  /** Höchste Dokumentzahl an einer einzelnen Aufgabe. */
  maxDocumentsPerItem: number;
  /** Sync ist eingerichtet. */
  syncEnabled?: boolean;
}

/** Welche Grenzen der Bestand überschreitet (nach Pro-Ende): dort ist Neuanlegen gesperrt, alles andere bleibt. */
export function overLimit(tier: Tier, usage: UsageCounts): LimitKind[] {
  const l = limitsFor(tier);
  const out: LimitKind[] = [];
  if (usage.columns > l.columns) out.push('columns');
  if (usage.timeRanges > l.timeRanges) out.push('timeRanges');
  if (usage.maxDocumentsPerItem > l.documentsPerItem) out.push('documentsPerItem');
  if (usage.syncEnabled && !l.sync) out.push('sync');
  return out;
}

/** Paywall-Überschrift genau mit dem Nutzen an der Grenze (Konzept §17 „Was die Umwandlung hebt“). */
export const LIMIT_HEADLINES: Record<LimitKind, string> = {
  columns: `Mehr als ${FREE_LIMITS.columns} Spalten – mit Pro`,
  timeRanges: `Mehr als ${FREE_LIMITS.timeRanges} Zeitbereiche – mit Pro`,
  documentsPerItem: 'Mehrere Dokumente je Aufgabe – mit Pro',
  sync: 'Auf dem Handy weitermachen – mit Pro',
};
