import { describe, expect, it } from 'vitest';

import { ALL_DAY_CELL_LINE, type AllDayMetrics, allDayPads, allDayRow, mostPerDay, TRAY_ROWS_MAX, TRAY_ROWS_SHARE, trayRowsFor } from '@/core/layout/calendarChrome';
import { hourEntryRect } from '@/core/layout/calendarPacking';

// Maße wie im Kalender (DayColumn.tsx, TrayChip.tsx): Chip 32 px (Maus) bzw. 44 px (Touch), Abstand 6 px
const PITCH_MOUSE = 32 + 6;
const PITCH_TOUCH = 44 + 6;
const M: AllDayMetrics = { rowH: 36, rowHTouch: 44, itemH: 26, moreHTouch: 44, padY: 4, gap: 4, stackBelow: 120 };

describe('trayRowsFor – Chip-Reihen der Ablage-Zeile nach Fensterhöhe, nicht nach Inhalt', () => {
  it('Formfaktoren: iPad quer eine Reihe, iPad hoch und 1024 × 768 zwei, hoher Desktop drei', () => {
    expect(trayRowsFor(820, PITCH_TOUCH)).toBe(1);
    expect(trayRowsFor(1180, PITCH_TOUCH)).toBe(2);
    expect(trayRowsFor(768, PITCH_MOUSE)).toBe(2);
    expect(trayRowsFor(1000, PITCH_MOUSE)).toBe(3);
  });

  it('ganze Reihen in TRAY_ROWS_SHARE der Höhe, Grenze genau beim Vielfachen', () => {
    const h2 = (2 * PITCH_MOUSE) / TRAY_ROWS_SHARE;
    expect(trayRowsFor(h2, PITCH_MOUSE)).toBe(2);
    expect(trayRowsFor(h2 - 1, PITCH_MOUSE)).toBe(1);
  });

  it('mindestens eine, höchstens TRAY_ROWS_MAX Reihen; unsinnige Eingaben bleiben im Rahmen', () => {
    expect(trayRowsFor(0, PITCH_MOUSE)).toBe(1);
    expect(trayRowsFor(-50, PITCH_MOUSE)).toBe(1);
    expect(trayRowsFor(5000, PITCH_MOUSE)).toBe(TRAY_ROWS_MAX);
    expect(trayRowsFor(800, 0)).toBe(TRAY_ROWS_MAX);
  });

  it('deterministisch: dieselbe Eingabe, dieselben Reihen', () => {
    expect(trayRowsFor(900, PITCH_TOUCH)).toBe(trayRowsFor(900, PITCH_TOUCH));
  });
});

describe('allDayRow – Höhe der Ganztägig-Zeile unabhängig von der Woche (Blättern ändert das Raster nicht; ohne reserveItems der Höchstfall)', () => {
  const base = { columnWidth: 160, touch: false, expanded: false };

  it('breite Spalten: eine Reihe, Maus 36 px, Touch 44 px – gleich, ob die Woche 0, 2 oder 7 Elemente an einem Tag hat', () => {
    for (const maxItems of [0, 1, 2, 3, 7]) {
      expect(allDayRow({ ...base, maxItems }, M)).toEqual({ open: false, stacked: false, height: 36 });
      expect(allDayRow({ ...base, maxItems, touch: true }, M)).toEqual({ open: false, stacked: false, height: 44 });
    }
  });

  it('schmale Spalten (< 120 px): immer zwei Reihen, die zweite am Touch 44 px (Platz für „+ n weitere“)', () => {
    for (const maxItems of [0, 1, 2, 5]) {
      expect(allDayRow({ ...base, columnWidth: 104, maxItems }, M)).toEqual({ open: false, stacked: true, height: 4 + 26 + 4 + 26 + 4 });
      expect(allDayRow({ ...base, columnWidth: 104, maxItems, touch: true }, M)).toEqual({ open: false, stacked: true, height: 4 + 26 + 4 + 44 + 4 });
    }
    // genau an der Grenze nebeneinander
    expect(allDayRow({ ...base, columnWidth: 120, maxItems: 2 }, M).stacked).toBe(false);
  });

  it('aufgeklappt nur bei mehr als zwei Elementen: alle untereinander', () => {
    expect(allDayRow({ ...base, maxItems: 4, expanded: true }, M)).toEqual({ open: true, stacked: false, height: 2 * 4 + 4 * 26 + 3 * 4 });
    expect(allDayRow({ ...base, columnWidth: 90, maxItems: 3, expanded: true, touch: true }, M)).toEqual({ open: true, stacked: true, height: 2 * 4 + 3 * 26 + 2 * 4 });
    // zwei passen zugeklappt schon: „aufgeklappt“ ohne Wirkung
    expect(allDayRow({ ...base, maxItems: 2, expanded: true }, M)).toEqual({ open: false, stacked: false, height: 36 });
  });
});

describe('allDayRow – zugeklappt nur so viel Platz, wie der Bestand an einem Tag braucht (reserveItems)', () => {
  const phone3 = { columnWidth: 100, touch: true, expanded: false };

  it('Handy 3 Tage (Spalte 100 px, Touch): ohne zwei ganztägige Elemente an einem Tag eine Reihe – 36 statt 82 px', () => {
    for (const reserveItems of [0, 1]) {
      expect(allDayRow({ ...phone3, maxItems: reserveItems, reserveItems }, M)).toEqual({ open: false, stacked: true, height: 36 });
    }
  });

  it('schmale Spalten: zwei Reihen ab zwei Elementen an einem Tag, die zweite am Touch erst bei „+ n weitere“ 44 px', () => {
    expect(allDayRow({ ...phone3, maxItems: 0, reserveItems: 2 }, M).height).toBe(4 + 26 + 4 + 26 + 4);
    expect(allDayRow({ ...phone3, maxItems: 0, reserveItems: 3 }, M).height).toBe(4 + 26 + 4 + 44 + 4);
    expect(allDayRow({ ...phone3, touch: false, maxItems: 0, reserveItems: 5 }, M).height).toBe(4 + 26 + 4 + 26 + 4);
  });

  it('breite Spalten am Touch: 44 px erst, wenn irgendein Tag „+n“ braucht (mehr als zwei), sonst 36 px; Maus immer 36 px', () => {
    const wide = { columnWidth: 160, touch: true, expanded: false };
    expect(allDayRow({ ...wide, maxItems: 2, reserveItems: 2 }, M).height).toBe(36);
    expect(allDayRow({ ...wide, maxItems: 0, reserveItems: 3 }, M).height).toBe(44);
    expect(allDayRow({ ...wide, touch: false, maxItems: 0, reserveItems: 9 }, M).height).toBe(36);
  });

  it('Blättern ändert die Höhe nicht: bei festem Bestand gleich, ob die Woche 0, 1, 2 oder 3 Elemente an einem Tag hat', () => {
    for (const columnWidth of [100, 160]) {
      for (const touch of [false, true]) {
        for (const reserveItems of [0, 1, 2, 3, 6]) {
          const heights = new Set([0, 1, 2, 3, 6].filter((n) => n <= reserveItems).map((maxItems) => allDayRow({ columnWidth, touch, expanded: false, maxItems, reserveItems }, M).height));
          expect(heights.size, `Spalte ${columnWidth}, Touch ${touch}, Bestand ${reserveItems}`).toBe(1);
        }
      }
    }
  });

  it('nichts wird abgeschnitten: ein Bestand unter dem Inhalt der Seite zählt wie die Seite; ohne Angabe gilt der Höchstfall', () => {
    expect(allDayRow({ ...phone3, maxItems: 3, reserveItems: 1 }, M)).toEqual(allDayRow({ ...phone3, maxItems: 3, reserveItems: 3 }, M));
    expect(allDayRow({ ...phone3, maxItems: 0 }, M)).toEqual(allDayRow({ ...phone3, maxItems: 0, reserveItems: 99 }, M));
    // aufgeklappt bleibt es bei allen Elementen des vollsten Tags der Seite
    expect(allDayRow({ ...phone3, maxItems: 4, expanded: true, reserveItems: 9 }, M)).toEqual({ open: true, stacked: true, height: 2 * 4 + 4 * 26 + 3 * 4 });
  });
});

// r14-kw (KE12): the all-day row's items on the lines of the items below them
describe('allDayPads', () => {
  it('„Zeitbereiche“: the sections` padding behind the day`s line; „Stunden“: the hour grid`s blocks (hourEntryRect)', () => {
    for (const line of [1, 1 / 2, 1 / 3]) {
      const width = 163;
      const ranges = allDayPads(line, 4);
      expect(ALL_DAY_CELL_LINE + ranges.left).toBeCloseTo(line + 4, 9);
      expect(ranges.right).toBe(4);
      const hours = allDayPads(line);
      const block = hourEntryRect({ column: 0, columnCount: 1, joint: false }, 480, 540, width, 1, { jointPx: 0, minH: 0 });
      expect(ALL_DAY_CELL_LINE + hours.left).toBeCloseTo(line + block.left, 9);
      expect(width - hours.right).toBeCloseTo(line + block.left + block.width, 9);
    }
  });

  it('on the web (a line of 1 px): 4 and 4, 2 and 3', () => {
    expect(allDayPads(1, 4)).toEqual({ left: 4, right: 4 });
    expect(allDayPads(1)).toEqual({ left: 2, right: 3 });
  });
});

describe('mostPerDay – vollster Tag', () => {
  it('größte Zahl, leer 0', () => {
    expect(mostPerDay([])).toBe(0);
    expect(mostPerDay([0, 2, 1])).toBe(2);
    expect(mostPerDay(new Map([['a', 3], ['b', 1]]).values())).toBe(3);
  });
});
