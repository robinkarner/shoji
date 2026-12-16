// The details' form from „Zeit“ on (r14-dz, Auftrag runde14-1.0.2-teil-d Paket DZ Abnahme (a), E45): the name column as wide as
// the longest name, the names left where the time switch keeps every label whole beside it, else above. Nachbesserung: the rows
// under „Wiederholen“ in the form's grid (subGrid, wideStart), „Ändern …“ beside or under the rule (changePlace), a list's own
// place (rowPlace).

import { describe, expect, it } from 'vitest';

import {
  changePlace,
  EXCEPTIONS_TIGHT_GAP,
  exceptionsLine,
  FORM_GAP,
  formLayout,
  nameColumnWidth,
  rowPlace,
  SUB_GAP,
  SUB_LABEL_W,
  subGrid,
  SWITCH_LABEL_ROOM,
  switchNeed,
  TIME_FORM_NAMES,
  TIME_MODE_LABELS,
  wideStart,
} from '@/core/layout/detailsForm';
import { boldReserve, textWidth } from '@/core/layout/textWidth';

/** The names' size (TYPE.chip) and the switch's (Segmented size 's'). */
const SIZE = 13;
/** The content widths the app lays the details out for (Inspector: panel − 2 × 16, the panel's 1-px edge off; the page without). */
const NARROW = 384 - 32 - 1;
const WIDE = 480 - 32 - 1;
const PHONE = 390 - 32;
const PHONE_SMALL = 360 - 32;

describe('name column (E45: „Breite nach dem längsten Namen“)', () => {
  it('is as wide as the longest name, rounded up – never a fixed 100 px', () => {
    const column = nameColumnWidth(TIME_FORM_NAMES, SIZE);
    const longest = Math.max(...TIME_FORM_NAMES.map((n) => textWidth(n, 'medium', SIZE)));
    expect(column).toBe(Math.ceil(longest));
    expect(column).toBeLessThan(100);
    // „Wiederholen“ is the longest of the rows' names
    expect(Math.ceil(textWidth('Wiederholen', 'medium', SIZE))).toBe(column);
  });

  it('follows the names: a longer name widens it, no names give 0', () => {
    expect(nameColumnWidth([...TIME_FORM_NAMES, 'Wiederholungsregel'], SIZE)).toBeGreaterThan(nameColumnWidth(TIME_FORM_NAMES, SIZE));
    expect(nameColumnWidth([], SIZE)).toBe(0);
  });
});

describe('switch need (every label of „Nur Tag · Zeitbereich · Uhrzeit“ whole)', () => {
  it('three equal cells of the widest label with its room on both sides, the track padding', () => {
    const widest = boldReserve('Zeitbereich', SIZE);
    expect(switchNeed(TIME_MODE_LABELS, SIZE, false)).toBe(3 * (widest + 2 * SWITCH_LABEL_ROOM + 2) + 2);
  });

  it('at the touch every cell at least 44 px', () => {
    expect(switchNeed(['A', 'B'], SIZE, true)).toBe(2 * 44 + 2);
    expect(switchNeed(TIME_MODE_LABELS, SIZE, true)).toBeGreaterThanOrEqual(switchNeed(TIME_MODE_LABELS, SIZE, false));
  });
});

describe('names left or above (E45 „Name darüber, wo der Umschalter sonst kürzen müsste“)', () => {
  const column = nameColumnWidth(TIME_FORM_NAMES, SIZE);
  const need = (touch: boolean) => switchNeed(TIME_MODE_LABELS, SIZE, touch);

  it('the narrow stage (384) and the wide one (480): left, the controls beside the column', () => {
    for (const touch of [false, true]) {
      for (const width of [NARROW, WIDE]) {
        const l = formLayout(width, column, need(touch));
        expect(l.place, `${width} ${touch ? 'Touch' : 'Maus'}`).toBe('left');
        expect(l.indent).toBe(column + FORM_GAP);
        expect(l.control).toBe(width - column - FORM_GAP);
        expect(l.control).toBeGreaterThanOrEqual(need(touch));
      }
    }
  });

  it('the phone at 390: left; at 360: above, the controls the whole width', () => {
    expect(formLayout(PHONE, column, need(true)).place).toBe('left');
    const small = formLayout(PHONE_SMALL, column, need(true));
    expect(small).toEqual({ place: 'above', column, gap: FORM_GAP, control: PHONE_SMALL, indent: 0 });
  });

  it('a column of the two-column panel (about 290 px): above', () => {
    expect(formLayout(290, column, need(false)).place).toBe('above');
  });

  it('the border case: exactly the need beside the column is left, one pixel less above', () => {
    const exact = column + FORM_GAP + need(false);
    expect(formLayout(exact, column, need(false)).place).toBe('left');
    expect(formLayout(exact - 1, column, need(false)).place).toBe('above');
  });
});

describe('the rows under „Wiederholen“ in the form’s grid (Nachbesserung R14-DZ-B1, -G1: one grid for the block)', () => {
  const column = nameColumnWidth(TIME_FORM_NAMES, SIZE);
  const need = switchNeed(TIME_MODE_LABELS, SIZE, false);

  it('names left: a row’s label takes the name column, its control starts at the controls’ edge – in every stage, narrow too', () => {
    for (const width of [NARROW, WIDE, PHONE]) {
      const l = formLayout(width, column, switchNeed(TIME_MODE_LABELS, SIZE, width === PHONE));
      const g = subGrid(l);
      expect(g.label + SUB_GAP, `${width}: the control of a labelled row`).toBe(l.indent);
      expect(g.edge, `${width}: a row without a label`).toBe(l.indent);
      expect(g.room).toBe(l.control);
    }
  });

  it('names above or no form: the rows keep their own column of 52 at the block’s edge (as before r14-dz)', () => {
    expect(subGrid(formLayout(PHONE_SMALL, column, need))).toEqual({ label: SUB_LABEL_W, edge: 0 });
    expect(subGrid(null)).toEqual({ label: SUB_LABEL_W, edge: 0 });
  });

  it('a wide piece at the controls’ edge where it fits there, else at the block’s edge', () => {
    const g = subGrid(formLayout(NARROW, column, need));
    // seven 24-px cells of a routine's grid with a mouse fit beside the column of the narrow stage
    expect(wideStart(g, 7 * 24)).toBe(g.edge);
    // seven 44-px weekdays at the touch (332 px) do not
    expect(wideStart(g, 7 * 44 + 6 * 4)).toBe(0);
    // the border case: exactly the room fits
    expect(wideStart(g, g.room!)).toBe(g.edge);
    expect(wideStart(g, g.room! + 1)).toBe(0);
    // no grid of the form: always the block's edge
    expect(wideStart(subGrid(null), 10)).toBe(0);
  });
});

describe('„Ändern …“ beside or under a routine’s rule (R14-DZ-B3, -G2; Anf. 4 „Nichts bricht um“)', () => {
  it('beside where both fit in one line', () => {
    expect(changePlace(200, 80, 300)).toBe('beside');
    expect(changePlace(214, 80, 300)).toBe('beside');
  });

  it('under the rule where only that keeps the rule in one line (the wide stage 1920: 308 px)', () => {
    expect(changePlace(295, 80, 308)).toBe('below');
    expect(changePlace(308, 80, 308)).toBe('below');
  });

  it('beside where the rule wraps anyway (no row more; the narrow stage: 259 px)', () => {
    expect(changePlace(295, 80, 259)).toBe('beside');
  });
});

// r14-nf (E66, R14-DZ-B5): „+ Datum“ in the line of the last exception
describe('the row „Ausnahmen“ (E66): „+ Datum“ never alone', () => {
  const column = nameColumnWidth(TIME_FORM_NAMES, SIZE);
  /** The narrow stage: 259 px at the controls' edge of a 351-px block; the phone at 360: no column, a 328-px block. */
  const narrow = subGrid(formLayout(NARROW, column, switchNeed(TIME_MODE_LABELS, SIZE, true)));
  const small = subGrid(formLayout(PHONE_SMALL, column, switchNeed(TIME_MODE_LABELS, SIZE, true)));
  const text = (t: string, weight: 'regular' | 'medium' = 'regular') => textWidth(t, weight, SIZE);
  /** RoutineHistory: the chip around a date (padding 8, edge 1, 4 to the × of 12), „+ Datum“ (padding 10, edge 1, + 14, 6). */
  const date = (t: string) => 34 + text(t);
  const add = 42 + text('Datum', 'medium');
  const name = text('Ausnahmen');
  const DATES = ['13.1.2027', '5.2.2027', '17.2.2027', '3.3.2027', '19.3.2027'];
  const entries = (n: number) => (n === 0 ? [text('keine')] : DATES.slice(0, n).map(date));
  const line = (n: number, grid: typeof narrow, block: number) => exceptionsLine(name, entries(n), add, grid, block);

  it('the widths as measured in Chrome (± 1.5 px): name 72.8, dates 90.1 and 88.2, button 82.6', () => {
    for (const [got, real] of [
      [name, 72.8],
      [date('13.1.2027'), 90.1],
      [date('5.2.2027'), 88.2],
      [add, 82.6],
    ]) expect(Math.abs(got - real)).toBeLessThanOrEqual(1.5);
    expect(narrow.room).toBe(259);
  });

  it('351 px block, 259 px at the controls’ edge: 0 and 1 exception in the grid', () => {
    for (const n of [0, 1]) expect(line(n, narrow, NARROW), String(n)).toEqual({ start: 'grid', gap: SUB_GAP, oneLine: true });
  });

  it('351 px: two exceptions do not fit at 259 – the row begins at the block’s edge; a few px short (352), so 4 px between its parts', () => {
    expect(line(2, narrow, NARROW)).toEqual({ start: 'block', gap: EXCEPTIONS_TIGHT_GAP, oneLine: true });
    // the phone at 390 (358 px): the usual gap fits
    expect(line(2, subGrid(formLayout(PHONE, column, switchNeed(TIME_MODE_LABELS, SIZE, true))), PHONE)).toEqual({ start: 'block', gap: SUB_GAP, oneLine: true });
    // the wide stage (355 px at the controls' edge): in the grid again
    expect(line(2, subGrid(formLayout(WIDE, column, switchNeed(TIME_MODE_LABELS, SIZE, false))), WIDE)).toEqual({ start: 'grid', gap: SUB_GAP, oneLine: true });
  });

  it('three and more wrap anyway: all lines at the controls’ edge, the last one takes the button along (R14-NF-G1)', () => {
    const phone = subGrid(formLayout(PHONE, column, switchNeed(TIME_MODE_LABELS, SIZE, true)));
    for (const n of [3, 4, 5]) {
      expect(line(n, narrow, NARROW), `351: ${n}`).toEqual({ start: 'grid', gap: SUB_GAP, oneLine: false });
      expect(line(n, phone, PHONE), `358: ${n}`).toEqual({ start: 'grid', gap: SUB_GAP, oneLine: false });
    }
    // 1920 (399 px, the panel beside the board)
    const middle = subGrid(formLayout(399, column, switchNeed(TIME_MODE_LABELS, SIZE, false)));
    for (const n of [3, 4, 5]) expect(line(n, middle, 399), `399: ${n}`).toEqual({ start: 'grid', gap: SUB_GAP, oneLine: false });
    // the widest stage: three still come into one line from the block's edge on, four and five wrap
    const wide = subGrid(formLayout(WIDE, column, switchNeed(TIME_MODE_LABELS, SIZE, false)));
    expect(line(3, wide, WIDE)).toEqual({ start: 'block', gap: EXCEPTIONS_TIGHT_GAP, oneLine: true });
    for (const n of [4, 5]) expect(line(n, wide, WIDE), `447: ${n}`).toEqual({ start: 'grid', gap: SUB_GAP, oneLine: false });
  });

  it('328 px (the phone at 360, names above): 0 and 1 in one line, 2 and 5 wrap – never in the grid', () => {
    expect(small.room).toBeUndefined();
    expect([0, 1, 2, 5].map((n) => line(n, small, PHONE_SMALL))).toEqual([
      { start: 'block', gap: SUB_GAP, oneLine: true },
      { start: 'block', gap: SUB_GAP, oneLine: true },
      { start: 'block', gap: SUB_GAP, oneLine: false },
      { start: 'block', gap: SUB_GAP, oneLine: false },
    ]);
  });

  it('the borders: exactly the room fits, one px less does not', () => {
    // parts 100 + 50, one gap 6, the estimate’s slack 1
    const grid = (room: number) => ({ label: 86, edge: 92, room });
    expect(exceptionsLine(70, [100], 50, grid(157), 400).start).toBe('grid');
    expect(exceptionsLine(70, [100], 50, grid(156), 400).start).toBe('block');
    expect(exceptionsLine(70, [100], 50, grid(100), 233)).toEqual({ start: 'block', gap: 6, oneLine: true });
    expect(exceptionsLine(70, [100], 50, grid(100), 232)).toEqual({ start: 'block', gap: 4, oneLine: true });
    // even that too narrow: back to the controls' edge (R14-NF-G1)
    expect(exceptionsLine(70, [100], 50, grid(100), 228)).toEqual({ start: 'grid', gap: 6, oneLine: false });
    // outside a form (no block known): wraps
    expect(exceptionsLine(70, [100], 50, subGrid(null), 0)).toEqual({ start: 'block', gap: 6, oneLine: false });
  });
});

describe('a list with its name above where its entries would be cut beside the column (R14-DZ-G3)', () => {
  const column = nameColumnWidth(TIME_FORM_NAMES, SIZE);
  const l = formLayout(NARROW, column, switchNeed(TIME_MODE_LABELS, SIZE, false));

  it('entries whole beside the column: the block’s place', () => {
    expect(rowPlace(l, l.control)).toBe('left');
  });

  it('an entry wider than the controls: this row above', () => {
    expect(rowPlace(l, l.control + 1)).toBe('above');
  });

  it('a block with its names above keeps them above', () => {
    expect(rowPlace(formLayout(PHONE_SMALL, column, switchNeed(TIME_MODE_LABELS, SIZE, true)), 0)).toBe('above');
  });
});
