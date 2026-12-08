// Höhe der Zonen über dem Kalender-Raster (Runde 11c, Messung r11b): Ablage-Zeile oben und Ganztägig-Zeile hängen nicht am
// Inhalt der angezeigten Woche. Blättern ändert damit die Höhe des Rasters nicht (wie Google Kalender: das Raster bleibt stehen,
// nur die Tage wechseln). Vorher wuchs die Ablage-Zeile mit den Chips der Woche (eine bis drei Reihen) und die Ganztägig-Zeile mit
// „+n“ am Touch bzw. gestapelten Elementen – am iPad quer war der Tageskörper je Woche 352, 360 oder 408 px hoch, und jeder Wechsel
// rechnete alle Bänder neu (ein synchroner Render aller Seiten, ≈ 65 ms je Schritt).
//
// Nur ausdrückliche Bedienung ändert die Höhe noch: „+ n weitere“ klappt die Ablage bzw. die Ganztägig-Zeile auf (Blättern klappt
// beide wieder zu), Fenstergröße, Ablage ein/aus. Die Ganztägig-Zeile hält zudem nur so viel frei, wie der Bestand an einem Tag
// braucht (Nachbesserung 11c: am Handy in 3 Tagen sonst immer 82 statt 36 px) – das ändert sich mit Drop oder Löschen, nie beim
// Blättern. Reines TypeScript, deterministisch.

/** Anteil der Fensterhöhe, den die Chip-Reihen der Ablage-Zeile höchstens belegen. */
export const TRAY_ROWS_SHARE = 0.12;
/** Höchstens so viele Reihen, dann „+ n weitere“ (Plan §6.4). */
export const TRAY_ROWS_MAX = 3;

/**
 * Reihen, die die Ablage-Zeile für Chips freihält – unabhängig davon, wie viele Chips die Woche hat: so viele ganze Reihen, wie in
 * TRAY_ROWS_SHARE der Fensterhöhe passen, mindestens eine, höchstens TRAY_ROWS_MAX. `rowPitch` = Chip-Höhe + Abstand.
 * Beispiele: iPad quer 820 px (Touch, 44 + 6) eine Reihe, iPad hoch 1180 px zwei, Desktop 1440 × 1000 (Maus, 32 + 6) drei.
 */
export function trayRowsFor(windowHeight: number, rowPitch: number): number {
  const fit = Math.floor((Math.max(0, windowHeight) * TRAY_ROWS_SHARE) / Math.max(1, rowPitch));
  return Math.max(1, Math.min(TRAY_ROWS_MAX, fit));
}

/** Maße der Ganztägig-Zeile (DayColumn.tsx liefert sie aus den Tokens). */
export interface AllDayMetrics {
  /** Eine Reihe mit der Maus (zwei Elemente nebeneinander und „+n“). */
  rowH: number;
  /** Eine Reihe am Touch: so hoch wie das 44-px-Ziel „+n“ – in jeder Woche, sobald irgendein Tag des Bestands „+n“ braucht. */
  rowHTouch: number;
  /** Ein kompaktes Element (gestapelt bzw. aufgeklappt). */
  itemH: number;
  /** Zweite Reihe gestapelt am Touch: dort steht ggf. „+ n weitere“ als 44-px-Ziel. */
  moreHTouch: number;
  padY: number;
  gap: number;
  /** Unter dieser Spaltenbreite stehen die Elemente untereinander. */
  stackBelow: number;
  /** r13-u2: one more title line of an item whose title wraps (U-E6); without it every item has one line. */
  lineH?: number;
}

export interface AllDayRowInput {
  columnWidth: number;
  /** Höchste Zahl ganztägiger Elemente an einem Tag der Seite – zählt nur aufgeklappt. */
  maxItems: number;
  touch: boolean;
  /** „+ n weitere“ gewählt. */
  expanded: boolean;
  /**
   * Höchste Zahl ganztägiger Elemente an einem Tag im ganzen Bestand, den der Kalender zeigen kann (alle Wochen, nicht nur die
   * angezeigte): so viel hält die zugeklappte Zeile frei. Blättern ändert den Wert nicht, nur Änderungen am Bestand (Drop,
   * Löschen, Erledigte bzw. Spalten ein-/ausblenden). Ohne Angabe gilt der Höchstfall (Platz für „+ n weitere“). Kleiner als
   * `maxItems` zählt `maxItems` – nichts wird abgeschnitten.
   */
  reserveItems?: number;
  /**
   * r13-u2 (U-E6, requirement 2): title lines the collapsed row holds per item – the most an all-day title of the stock takes at
   * its width, capped by the row's budget (compactBlock allDayLineBudget). Like `reserveItems` it hangs on the stock, not on the
   * week shown: paging never changes the row. Default 1.
   */
  lines?: number;
  /** r13-u2: the tallest expanded day of the page – its items one below the other with their gaps (without the row's padding). */
  openHeight?: number;
}

export interface AllDayRow {
  /** Aufgeklappt: alle Elemente untereinander. */
  open: boolean;
  /** Schmale Spalte: bis zwei Reihen untereinander statt nebeneinander. */
  stacked: boolean;
  height: number;
}

/**
 * Form und Höhe der Ganztägig-Zeile, gleich für alle Tage (die Zeile ist eine Reihe über alle Spalten und Seiten der Spur).
 * Zugeklappt hängt die Höhe an Spaltenbreite, Eingabeart und dem Bestand (`reserveItems`), nicht an der angezeigten Woche: eine
 * Reihe (36 px; am Touch 44 px, sobald irgendein Tag „+n“ braucht), in schmalen Spalten zwei Reihen, sobald irgendein Tag zwei
 * Elemente hat (die zweite am Touch 44 px, sobald einer „+ n weitere“ braucht). Am Handy in 3 Tagen hält die Zeile so ohne
 * mehrere ganztägige Elemente an einem Tag 36 statt 82 px frei. Aufgeklappt (nur bei mehr als zwei Elementen an einem Tag der
 * Seite) alle untereinander.
 */
export function allDayRow(o: AllDayRowInput, m: AllDayMetrics): AllDayRow {
  const stacked = o.columnWidth < m.stackBelow;
  const open = o.expanded && o.maxItems > 2;
  if (open) return { open, stacked, height: 2 * m.padY + (o.openHeight ?? o.maxItems * m.itemH + (o.maxItems - 1) * m.gap) };
  const reserve = Math.max(o.maxItems, o.reserveItems ?? Number.POSITIVE_INFINITY);
  // r13-u2: an item with more title lines is that much taller (the row grows with it, the same for every day and page)
  const extra = (Math.max(1, Math.floor(o.lines ?? 1)) - 1) * (m.lineH ?? 0);
  const itemH = m.itemH + extra;
  // „+n“ bzw. „+ n weitere“ gibt es erst ab drei Elementen an einem Tag; am Touch ist es ein 44-px-Ziel
  const moreTouch = o.touch && reserve > 2;
  if (stacked && reserve >= 2) return { open, stacked, height: 2 * m.padY + itemH + m.gap + (moreTouch ? m.moreHTouch : itemH) };
  return { open, stacked, height: moreTouch ? Math.max(m.rowHTouch, m.rowH + extra) : m.rowH + extra };
}

/** The left line of a day's cell in the all-day row, px. */
export const ALL_DAY_CELL_LINE = 1;

/**
 * r14-kw (KE12): the padding inside a day's cell of the all-day row (behind its own line, ALL_DAY_CELL_LINE), so its items begin and end
 * on the same lines as the items below them. `line` – the day body's left line; `ranges` – the sections' padding in „Zeitbereiche“;
 * absent = „Stunden“ (calendarPacking hourEntryRect: 2 px after the line, the width less 6).
 */
export function allDayPads(line: number, ranges?: number): { left: number; right: number } {
  if (ranges !== undefined) return { left: ranges + line - ALL_DAY_CELL_LINE, right: ranges };
  return { left: 2 + line - ALL_DAY_CELL_LINE, right: 4 - line };
}

/**
 * Höchste Zahl ganztägiger Elemente an einem Tag (`reserveItems` für allDayRow): `perDay` liefert je Tag die Zahl seiner
 * ganztägigen Elemente. Leer: 0.
 */
export function mostPerDay(perDay: Iterable<number>): number {
  let most = 0;
  for (const n of perDay) if (n > most) most = n;
  return most;
}
