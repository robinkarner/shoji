// Seiten des Kalenders (Design-Runde 10): Woche, 3 Tage und Tag blättern als Seiten einer Spur. Jede Seite hat einen festen,
// ganzzahligen Platz (Index) relativ zu einem Ursprung – der Kalender legt die Seiten nebeneinander und verschiebt nur die Spur,
// so bleiben beim Blättern alle Seiten montiert und nichts wird neu aufgebaut. Reines TypeScript, deterministisch.

import { addDays, dateToDays, isoWeekOf, weekDays } from '../domain/isoWeek';
import type { IsoDate } from '../domain/types';

export type PagerMode = 'week' | '3day' | 'day';

/** Tage je Seite = Schrittweite des Blätterns. */
export function pageStep(mode: PagerMode): number {
  return mode === 'week' ? 7 : mode === '3day' ? 3 : 1;
}

/** Erster Tag der Seite, auf der `date` liegt, wenn die Ansicht auf `date` steht (Woche: der Montag, sonst der Tag selbst). */
export function pageFirst(mode: PagerMode, date: IsoDate): IsoDate {
  return mode === 'week' ? weekDays(isoWeekOf(date))[0] : date;
}

/** Die Tage der Seite, die mit `first` beginnt. */
export function pageDatesFrom(mode: PagerMode, first: IsoDate): IsoDate[] {
  if (mode === 'week') return weekDays(isoWeekOf(first));
  if (mode === '3day') return [first, addDays(first, 1), addDays(first, 2)];
  return [first];
}

/** Tage der Seite mit Index `index` relativ zum Ursprung (erster Tag der Seite 0). */
export function pageDates(mode: PagerMode, origin: IsoDate, index: number): IsoDate[] {
  return pageDatesFrom(mode, addDays(origin, index * pageStep(mode)));
}

/**
 * Index der Seite, auf der die Ansicht mit Anker `date` steht. `aligned` = false, wenn die Seite nicht auf das Raster des
 * Ursprungs fällt (3 Tage: „Heute“ mitten in der Spur) – dann braucht der Kalender einen neuen Ursprung.
 */
export function pageIndexOf(mode: PagerMode, origin: IsoDate, date: IsoDate): { index: number; aligned: boolean } {
  const step = pageStep(mode);
  const diff = dateToDays(pageFirst(mode, date)) - dateToDays(origin);
  return { index: Math.round(diff / step), aligned: diff % step === 0 };
}

/**
 * Montierte Seiten: die sichtbare (`settled`) und die Zielseite (`current`, beim Blättern kurz verschieden) samt je einer
 * Nachbarseite. Ohne Bewegung also drei: vor, jetzt, nach.
 */
export function pageWindow(settled: number, current: number): number[] {
  const lo = Math.min(settled, current) - 1;
  const hi = Math.max(settled, current) + 1;
  const out: number[] = [];
  for (let i = lo; i <= hi; i++) out.push(i);
  return out;
}

/**
 * Index der Seite, die `date` enthält (nicht: auf der eine Ansicht mit Anker `date` stünde). Bei 3 Tagen liegt ein Datum
 * mitten in einer Seite – abgerundet, nicht gerundet. Für die Quelle eines Drags, deren Seite montiert bleiben muss.
 */
export function pageOfDate(mode: PagerMode, origin: IsoDate, date: IsoDate): number {
  return Math.floor((dateToDays(date) - dateToDays(origin)) / pageStep(mode));
}

/**
 * Neuer Ursprung, unter dem der Anker auf Seite `keepIndex` liegt (ausgerichtet). Beim Wechsel der Ansicht bleibt so der
 * Stand der Spur (ihr Versatz in Seiten) gültig: die neue Seite erscheint an derselben Stelle, ohne dass die Spur springt.
 */
export function realignOrigin(mode: PagerMode, anchor: IsoDate, keepIndex: number): IsoDate {
  return addDays(pageFirst(mode, anchor), -keepIndex * pageStep(mode));
}

/**
 * Seiten in Stufen (Ansichts- oder Moduswechsel, D15): Stufe 0 nur die aktuelle Seite, Stufe 1 dazu die folgende, ab Stufe 2 das
 * volle Fenster. So kostet der sichtbare Wechsel nur eine Seite; die Nachbarn folgen in eigenen, unterbrechbaren Durchgängen.
 */
export function stagedPages(stage: number, settled: number, current: number): number[] {
  if (stage <= 0) return [current];
  if (stage === 1) return [current, current + 1];
  return pageWindow(settled, current);
}

/** Stufen bis zum vollen Fenster (siehe stagedPages). */
export const PAGE_STAGES = 2;
