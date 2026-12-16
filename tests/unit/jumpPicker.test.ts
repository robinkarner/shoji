// The window „Springen zu“ of the week board and the calendar (Paket r14-kw, Auftrag runde14-1.1-marke-1 KE6; R14-HW-G1, R14-HW-G2):
// which quick choices each mode offers, the words under the field, the buttons' grid, and the window's form – as wide as the docked
// window from 590 px, two columns without scrolling on the phone across.

import { describe, expect, it } from 'vitest';

import { JUMP_NEEDED_TEXT, JUMP_UNKNOWN_TEXT, jumpLine, jumpQuick, jumpWords } from '../../src/core/domain/calendarJump';
import { type TypedPreview, typedPreview } from '../../src/core/domain/dateQuery';
import { quickChoices } from '../../src/core/domain/datePick';
import { DATE_CELL_TOUCH, DATE_SHEET_INSET, datePickerFrame, datePickerHeight } from '../../src/core/layout/datePickerFrame';
import { JUMP_CHIP_PAD, JUMP_GAP_MOUSE, JUMP_GAP_TOUCH, JUMP_SHEET_MAX, jumpGrid } from '../../src/core/layout/jumpPicker';
import { textWidth } from '../../src/core/layout/textWidth';

/** Friday, 9 October 2026 (KW 41). */
const TODAY = '2026-10-09';
const plain = (s: string) => s.replace(/ /g, ' ');

const labelsOf = (art: 'jumpWeek' | 'weekOrDay') => quickChoices(art, { today: TODAY }).map((c) => textWidth(c.label, 'medium', 13));
const WEEKS = { labels: labelsOf('jumpWeek'), groups: [5] };
const DAYS = { labels: labelsOf('weekOrDay'), groups: [2, 5] };

describe('the quick choices per mode', () => {
  it('where a week is chosen only weeks; where a day is, Heute and Morgen before them', () => {
    expect(quickChoices(jumpQuick('week'), { today: TODAY }).map((c) => c.label)).toEqual(['Vorige Woche', 'Diese Woche', 'Nächste Woche', 'In 2 Wochen', 'In 4 Wochen']);
    for (const mode of ['day', '3day'] as const) {
      expect(quickChoices(jumpQuick(mode), { today: TODAY }).map((c) => c.label)).toEqual(['Heute', 'Morgen', 'Vorige Woche', 'Diese Woche', 'Nächste Woche', 'In 2 Wochen', 'In 4 Wochen']);
    }
  });

  it('the details` week keeps its seven choices', () => {
    expect(quickChoices('weekOrDay', { today: TODAY })).toHaveLength(7);
  });
});

describe('the words under the field', () => {
  it('a week with its range, the year only where it is not today`s', () => {
    expect(plain(jumpWords({ week: '2026-W52' }, TODAY))).toBe('KW 52 · 21.–27. Dez');
    expect(plain(jumpWords({ week: '2026-W49' }, TODAY))).toBe('KW 49 · 30. Nov – 6. Dez');
    expect(plain(jumpWords({ week: '2028-W05' }, TODAY))).toBe('KW 5 · 31. Jän – 6. Feb 2028');
    expect(plain(jumpWords({ week: '2026-W53' }, TODAY))).toBe('KW 53 · 28. Dez 2026 – 3. Jän 2027');
  });

  it('a day with its week, the year only where it is not today`s', () => {
    expect(jumpWords({ date: TODAY }, TODAY)).toBe('Freitag, 9. Oktober · KW 41');
    expect(jumpWords({ date: '2027-09-30' }, TODAY)).toBe('Do, 30. September 2027 · KW 39');
    expect(jumpWords({ none: true }, TODAY)).toBe('');
  });

  it('never blank: as opened and emptied the shown week or day, typed what Enter takes, else a short reason', () => {
    const shown = { week: '2026-W41' };
    const line = (text: string) => plain(jumpLine(typedPreview(text, { today: TODAY, mode: 'weekOrDay', initial: 'KW 41 2026' }), shown, TODAY));
    expect(line('KW 41 2026')).toBe('KW 41 · 5.–11. Okt');
    expect(line('')).not.toBe('');
    expect(line('kw 46')).toBe('KW 46 · 9.–15. Nov');
    expect(line('15.11.')).toBe('Sonntag, 15. November · KW 46');
    expect(line('xyz')).toBe(JUMP_UNKNOWN_TEXT);
    expect(line('ohne')).toBe(JUMP_NEEDED_TEXT);
    const empty: TypedPreview = { kind: 'empty' };
    expect(plain(jumpLine(empty, shown, TODAY))).toBe('KW 41 · 5.–11. Okt');
    expect(jumpLine({ kind: 'unchanged' }, { value: TODAY, week: '2026-W41' }, TODAY)).toBe('Freitag, 9. Oktober · KW 41');
  });

  it('every line stands in the narrowest form, the 248-px column of the phone across (Inter 13)', () => {
    const room = 248;
    const texts = [JUMP_UNKNOWN_TEXT, JUMP_NEEDED_TEXT, 'Monat fehlt – z. B. 15.11.', '2027 hat die Kalenderwochen 1 bis 52.', 'Den 31.11.2027 gibt es nicht.'];
    for (let w = 1; w <= 53; w += 1) texts.push(jumpWords({ week: `2026-W${String(w).padStart(2, '0')}` }, TODAY));
    for (let m = 1; m <= 12; m += 1) {
      for (let d = 20; d <= 28; d += 1) {
        const day = `-${String(m).padStart(2, '0')}-${d}`;
        texts.push(jumpWords({ date: `2026${day}` }, TODAY), jumpWords({ date: `2027${day}` }, TODAY));
      }
    }
    for (const t of texts) expect(textWidth(t, 'regular', 13), t).toBeLessThanOrEqual(room);
  });
});

describe('jumpGrid', () => {
  it('columns of one width, none narrower than its words; a button alone in its row only where no number of columns avoids it', () => {
    for (const set of [WEEKS, DAYS]) {
      for (const [room, gap] of [[248, JUMP_GAP_TOUCH], [256, JUMP_GAP_MOUSE], [294, JUMP_GAP_TOUCH], [336, JUMP_GAP_TOUCH], [352, JUMP_GAP_TOUCH], [622, JUMP_GAP_TOUCH]] as const) {
        const g = jumpGrid(set.labels, set.groups, room, gap);
        expect(g.columns * g.cell + (g.columns - 1) * gap).toBeCloseTo(room, 6);
        expect(g.cell).toBeGreaterThanOrEqual(Math.max(...set.labels) + 2 * JUMP_CHIP_PAD - 1e-9);
        expect(g.rows.flat()).toEqual(set.labels.map((_, i) => i));
        for (const row of g.rows) if (row.length === 1) expect(set.groups.some((n) => n % 2 === 1)).toBe(true);
      }
    }
  });

  it('the phone and the iPad (352 px): three columns – 3 + 2 weeks, the days in a row of their own', () => {
    expect(jumpGrid(WEEKS.labels, WEEKS.groups, 352, JUMP_GAP_TOUCH)).toMatchObject({ columns: 3, cell: 112, rows: [[0, 1, 2], [3, 4]] });
    expect(jumpGrid(DAYS.labels, DAYS.groups, 352, JUMP_GAP_TOUCH).rows).toEqual([[0, 1], [2, 3, 4], [5, 6]]);
  });

  it('the mouse (256 px) and a 360-px phone (336 px): two columns', () => {
    expect(jumpGrid(WEEKS.labels, WEEKS.groups, 256, JUMP_GAP_MOUSE)).toMatchObject({ columns: 2, cell: 126, rows: [[0, 1], [2, 3], [4]] });
    expect(jumpGrid(WEEKS.labels, WEEKS.groups, 336, JUMP_GAP_TOUCH).columns).toBe(2);
  });

  it('wide (the month folded away across): one row of five', () => {
    expect(jumpGrid(WEEKS.labels, WEEKS.groups, 622, JUMP_GAP_TOUCH).rows).toEqual([[0, 1, 2, 3, 4]]);
  });
});

describe('the window`s form', () => {
  const frame = (viewport: { width: number; height: number }, jump: typeof WEEKS, o: { touch?: boolean; safe?: boolean; month?: boolean; keyboard?: number; anchor?: boolean } = {}) =>
    datePickerFrame({
      viewport,
      touch: o.touch ?? true,
      ...(o.anchor ? { anchor: { x: 20, y: 60, width: 100, height: 34 } } : null),
      ...(o.safe ? { safeBottom: 21, safeSides: { left: 47, right: 47 } } : null),
      keyboard: o.keyboard,
      parts: { field: true, month: o.month ?? true, jump },
    });

  it('the phone across (844 × 390, with and without the notch): two columns, 44-px cells, no scrolling – in both modes', () => {
    for (const jump of [WEEKS, DAYS]) {
      for (const safe of [true, false]) {
        const f = frame({ width: 844, height: 390 }, jump, { safe });
        expect(f).toMatchObject({ kind: 'sheet', scroll: false });
        expect(f.geometry.jump?.across).toBeGreaterThan(0);
        expect(f.geometry.cell).toBe(DATE_CELL_TOUCH);
        expect(f.geometry.kw).toBe(DATE_CELL_TOUCH);
        expect(f.height).toBeLessThanOrEqual(f.room);
        // in the middle between the safe area's sides
        expect(Math.abs(f.left + f.width / 2 - 422)).toBeLessThanOrEqual(0.5);
        expect(f.geometry.width).toBe(f.width);
      }
    }
  });

  it('smaller phones across: the cells give way before anything scrolls (812 × 375, 667 × 375, 800 × 360)', () => {
    for (const [width, height, safe] of [[812, 375, true], [667, 375, false], [800, 360, false], [932, 430, true]] as const) {
      const f = frame({ width, height }, DAYS, { safe });
      expect(f.scroll, `${width} × ${height}`).toBe(false);
      expect(f.geometry.jump?.across, `${width} × ${height}`).toBeGreaterThan(0);
      expect(f.geometry.cell).toBeGreaterThanOrEqual(40);
    }
  });

  // R14-KW-B2: a finger needs its cells – under 40 px the one column scrolls as before (before: the cells shrank to 32)
  it('very low windows across at the touch (740 × 330, 800 × 320, 800 × 300): never a cell under 40 px', () => {
    for (const [width, height] of [[740, 330], [800, 320], [800, 300]] as const) {
      const f = frame({ width, height }, DAYS);
      if (f.geometry.jump?.across) expect(f.geometry.cell, `${width} × ${height}`).toBeGreaterThanOrEqual(40);
      else expect(f.scroll, `${width} × ${height}: one column, it scrolls`).toBe(true);
    }
    expect(frame({ width: 800, height: 320 }, DAYS).geometry.jump?.across, '800 × 320: one column').toBeUndefined();
    // the mouse keeps its 32-px cells
    const mouse = frame({ width: 800, height: 320 }, DAYS, { touch: false });
    if (mouse.geometry.jump?.across) expect(mouse.geometry.cell).toBeGreaterThanOrEqual(32);
  });

  // R14-KW-B3, a known limit: typing in „Tag“ on the phone across (the keyboard 209 px) the window scrolls – the field and the
  // line of words stand whole at its top, the second row of buttons only in part (198 px content, 165 px room). „Woche“ fits.
  it('typing on the phone across in „Tag“: the window scrolls, in „Woche“ it does not', () => {
    expect(frame({ width: 844, height: 390 }, DAYS, { safe: true, month: false, keyboard: 209 }).scroll).toBe(true);
    expect(frame({ width: 844, height: 390 }, WEEKS, { safe: true, month: false, keyboard: 209 }).scroll).toBe(false);
  });

  it('typing on the phone across: the month folds away, the sheet keeps its width, the buttons take it whole', () => {
    const open = frame({ width: 844, height: 390 }, WEEKS, { safe: true });
    const typing = frame({ width: 844, height: 390 }, WEEKS, { safe: true, month: false, keyboard: 209 });
    expect([typing.left, typing.width]).toEqual([open.left, open.width]);
    expect(typing.geometry.jump?.across).toBeUndefined();
    expect(typing.geometry.jump?.grid.rows).toHaveLength(1);
    expect(typing.scroll).toBe(false);
  });

  it('upright below 590 px the whole width as before; from 590 px as wide as the docked window, in the middle', () => {
    for (const width of [360, 390, 440, 589]) expect(frame({ width, height: 844 }, WEEKS)).toMatchObject({ left: DATE_SHEET_INSET, width: width - 2 * DATE_SHEET_INSET });
    for (const width of [590, 744, 767]) {
      const f = frame({ width, height: 1133 }, WEEKS);
      expect(f.width).toBeLessThanOrEqual(JUMP_SHEET_MAX);
      expect(f.width).toBe(376);
      expect(Math.abs(f.left - (width - f.width) / 2)).toBeLessThanOrEqual(0.5);
      expect(f.geometry).toMatchObject({ kw: 44, cell: 44 });
    }
    // with a mouse (a 600-px browser window)
    expect(frame({ width: 600, height: 900 }, WEEKS, { touch: false }).width).toBe(280);
  });

  it('docked it keeps its width; the height counts one line of words and the grid`s rows', () => {
    const mouse = frame({ width: 1440, height: 900 }, WEEKS, { touch: false, anchor: true });
    expect(mouse).toMatchObject({ kind: 'docked', width: 280 });
    // field 40 + 4, words 18 + 8, three rows 28 apart 4 + 8, month 32 + 4 + 20 + 6 × 32
    expect(mouse.height).toBe(22 + 44 + 26 + 92 + 8 + 248);
    const touch = frame({ width: 820, height: 1180 }, WEEKS, { anchor: true });
    expect(touch).toMatchObject({ kind: 'docked', width: 376 });
    expect(touch.height).toBe(22 + 48 + 22 + 88 + 4 + 332);
  });

  it('other date fields are placed as before (no `jump`)', () => {
    const parts = { field: true, quickWidths: [60, 70, 110] };
    const f = datePickerFrame({ viewport: { width: 744, height: 1133 }, touch: true, parts });
    expect(f).toMatchObject({ left: DATE_SHEET_INSET, width: 744 - 2 * DATE_SHEET_INSET });
    expect(f.geometry.jump).toBeUndefined();
    expect(f.height).toBe(datePickerHeight(f.geometry, true, parts));
  });
});
