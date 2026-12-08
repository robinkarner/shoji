// The KW cell of a board row (core/layout/kwLabel; r14-gf15, Auftrag runde14-1.0.1 Paket GF15 requirements 1 and 2; Systemanalyse
// K19, F-10, Überläufe 1): the range in the first stage that fits one line of the cell, else the first that stacks on two whole-date
// lines; the row at least as tall as the cell then (RowModel.minHeight). Every week of 2020 to 2027 (with KW 53) in the wide (88 px)
// and the narrow (56 px) KW column. r14-wt (E37): the KW number's size (kwLabelSize) at the end.

import { describe, expect, it, vi } from 'vitest';

import { isoWeeksInYear, NBSP, weekRangeForms, weekRangeOneForm, widestNamedStage } from '../../src/core/domain/isoWeek';
import type { IsoWeek } from '../../src/core/domain/types';
import { computeBoardLayout } from '../../src/core/layout/boardLayout';
import { boardMetricsFor, BOARD_METRICS } from '../../src/core/layout/breakpoints';
import { DENSITY } from '../../src/core/layout/density';
import {
  KW_LABEL_LINE,
  KW_LABEL_SIZE,
  KW_LABEL_SIZE_BEFORE,
  KW_LABEL_SIZE_NARROW,
  KW_NARROW_BELOW,
  KW_RANGE_LINE,
  KW_RANGE_SIZE,
  kwCellHeight,
  kwLabelSize,
  kwLabelWidth,
  kwRangeLabel,
  kwRowMinHeight,
  kwTextWidth,
  stackedText,
} from '../../src/core/layout/kwLabel';
import { layoutRow, moveItemInRows, type RowModel } from '../../src/core/layout/relayoutWorklet';
import { textWidth } from '../../src/core/layout/textWidth';
import { LINE, TYPE } from '../../src/ui/theme/tokens';

// tokens.ts reads Platform from react-native (font fallbacks), which Node cannot load; Vitest hoists vi.mock above the imports
vi.mock('react-native', () => ({
  Platform: { OS: 'web', select: (o: Record<string, unknown>) => o.web ?? o.default },
}));

const plain = (s: string) => s.replaceAll(NBSP, ' ');
const width = (s: string) => textWidth(s, 'medium', KW_RANGE_SIZE);

function allWeeks(): IsoWeek[] {
  const out: IsoWeek[] = [];
  for (let year = 2020; year <= 2027; year++) for (let w = 1; w <= isoWeeksInYear(year); w++) out.push(`${year}-W${String(w).padStart(2, '0')}`);
  return out;
}

describe('kwRangeLabel (r14-gf15)', () => {
  it('the cell draws the range in the tokens it reckons with', () => {
    expect(KW_RANGE_SIZE).toBe(TYPE.eyebrow);
    expect(KW_RANGE_LINE).toBe(LINE.eyebrow);
    expect(KW_LABEL_LINE).toBe(LINE.cardTitle);
    expect(kwTextWidth(88)).toBe(72);
    expect(kwTextWidth(56)).toBe(48);
  });

  it('wide column (88 px): the names as before – inside a month one line, across months and years two lines broken after the dash', () => {
    expect([plain(kwRangeLabel('2026-W41', 88).text), kwRangeLabel('2026-W41', 88).lines]).toEqual(['5.–11. Okt', 1]);
    expect([plain(kwRangeLabel('2026-W47', 88).text), kwRangeLabel('2026-W47', 88).lines]).toEqual(['16.–22. Nov', 1]);
    expect([plain(kwRangeLabel('2026-W49', 88).text), kwRangeLabel('2026-W49', 88).lines]).toEqual(['30. Nov –\n6. Dez', 2]);
    expect([plain(kwRangeLabel('2026-W53', 88).text), kwRangeLabel('2026-W53', 88).lines]).toEqual(['28. Dez –\n3. Jän 2027', 2]);
    expect([plain(kwRangeLabel('2027-W01', 88).text), kwRangeLabel('2027-W01', 88).lines]).toEqual(['4.–10. Jän', 1]);
  });

  it('narrow column (56 px): every week alike as two whole dates – never a bare „16.–“, even where one line would do', () => {
    expect([plain(kwRangeLabel('2026-W45', 56).text), kwRangeLabel('2026-W45', 56).lines]).toEqual(['2.11.–\n8.11.', 2]);
    expect([plain(kwRangeLabel('2026-W47', 56).text), kwRangeLabel('2026-W47', 56).lines]).toEqual(['16.11.–\n22.11.', 2]);
    expect([plain(kwRangeLabel('2026-W49', 56).text), kwRangeLabel('2026-W49', 56).lines]).toEqual(['30.11.–\n6.12.', 2]);
    expect([plain(kwRangeLabel('2026-W53', 56).text), kwRangeLabel('2026-W53', 56).lines]).toEqual(['28.12.–\n3.1.27', 2]);
    // „4.1.–10.1.“ would fit one line – the column keeps its one shape
    expect([plain(kwRangeLabel('2027-W01', 56).text), kwRangeLabel('2027-W01', 56).lines]).toEqual(['4.1.–\n10.1.', 2]);
    expect(stackedText(`30.${NBSP}Nov${NBSP}– 6.${NBSP}Dez`)).toBe(`30.${NBSP}Nov${NBSP}–\n6.${NBSP}Dez`);
    expect(stackedText('30.11.–6.12.')).toBe('30.11.–\n6.12.');
  });

  it('R14-GF15-G2, B3: the phone title – one form for every ordinary week at one width, the turn of a year keeps its year', () => {
    const w = (t: string) => width(t);
    const widest = widestNamedStage(w);
    // names where the widest named stage fits: every ordinary week has letters
    for (const week of allWeeks()) {
      const yearTurn = weekRangeForms(week).length === 4;
      const roomy = weekRangeOneForm(week, (t) => w(t) <= widest + 1, true);
      const tight = weekRangeOneForm(week, (t) => w(t) <= 80, false);
      if (yearTurn) {
        // the year never goes: „28.12.–3.1.27“ at the least
        expect(plain(tight), week).toMatch(/\d{2}$/);
        continue;
      }
      expect(roomy, `${week}: names`).toMatch(/\p{L}/u);
      expect(tight, `${week}: numbers`).not.toMatch(/\p{L}/u);
    }
    expect(plain(weekRangeOneForm('2026-W53', () => false, false))).toBe('28.12.–3.1.27');
  });

  it('R14-GF15-B2: at 56 px no week names a month – also the weeks from Monday 31 July („31.7.–“ / „6.8.“, not „31. Jul –“)', () => {
    for (const week of allWeeks()) expect(kwRangeLabel(week, 56).text, `56 ${week}`).not.toMatch(/\p{L}/u);
    expect(plain(kwRangeLabel('2023-W31', 56).text)).toBe('31.7.–\n6.8.');
    expect(plain(kwRangeLabel('2028-W31', 56).text)).toBe('31.7.–\n6.8.');
  });

  it('every week 2020–2027 at 56 and 88 px: the first stage that fits – one line within the room (wide), or two whole dates each within it', () => {
    for (const kw of [56, 88]) {
      const room = kwTextWidth(kw) - 1;
      let two = 0;
      for (const week of allWeeks()) {
        const r = kwRangeLabel(week, kw);
        const forms = weekRangeForms(week);
        const at = forms.findIndex((f) => f.text === r.text || stackedText(f.text) === r.text);
        const form = forms[at];
        expect(form, `${kw} ${week}: a stage of the week`).toBeDefined();
        // the wide column: no earlier stage fits in one line (the rule takes the first that fits); it keeps the names
        if (kw === 88) {
          for (const earlier of forms.slice(0, at)) expect(width(earlier.text), `${kw} ${week}: ${plain(earlier.text)} would fit`).toBeGreaterThan(room);
          expect(at, `${kw} ${week}`).toBeLessThanOrEqual(1);
          if (!week.endsWith('W53') && !week.endsWith('W52') && !week.endsWith('W01')) expect(at, `${kw} ${week}`).toBe(0);
        }
        if (r.lines === 1) {
          expect(kw, `${week}: one line only in the wide column`).toBe(88);
          expect(width(r.text), `${kw} ${week}: ${plain(r.text)}`).toBeLessThanOrEqual(room);
        } else {
          two += 1;
          expect(form!.stacks, `${kw} ${week}: two lines only for a stacking stage`).toBe(true);
          const lines = r.text.split('\n');
          expect(lines, `${kw} ${week}`).toHaveLength(2);
          for (const line of lines) expect(width(line), `${kw} ${week}: „${plain(line)}“`).toBeLessThanOrEqual(room);
          // the first line names the start's month: „30. Nov –“ or „30.11.–“
          expect(lines[0], `${kw} ${week}`).toMatch(/^\d+\.(\d+\.| [A-ZÄ][a-zä]+)/);
          // and a line never begins with the dash
          expect(lines[1].startsWith('–'), `${kw} ${week}`).toBe(false);
        }
      }
      // the wide column: two lines for the weeks across two months (or years); the narrow one: every week
      const acrossMonths = allWeeks().filter((w) => weekRangeForms(w)[0].stacks).length;
      expect(two).toBe(kw === 88 ? acrossMonths : allWeeks().length);
    }
  });

  it('the row is as tall as its KW cell needs: a floor only where the range takes two lines', () => {
    // comfortable (touch): 8 + 12 + 18 + 2 + 2 × 16 + 8 = 80 > 72; one line 64 ≤ 72
    expect(kwCellHeight(2, 'comfortable')).toBe(80);
    expect(kwCellHeight(1, 'comfortable')).toBe(64);
    expect(kwCellHeight(2, 'compact')).toBe(74);
    expect(kwRowMinHeight('2026-W53', 88, 'comfortable')).toBe(80);
    expect(kwRowMinHeight('2026-W53', 88, 'compact')).toBe(74);
    expect(kwRowMinHeight('2026-W49', 88, 'compact')).toBe(74);
    expect(kwRowMinHeight('2026-W47', 88, 'compact')).toBe(0);
    expect(kwRowMinHeight('2026-W47', 56, 'comfortable')).toBe(80);
    expect(DENSITY.comfortable.rowMinHeight).toBeLessThan(80);
  });
});

describe('the KW floor in the layout (RowModel.minHeight)', () => {
  const weeks: IsoWeek[] = ['2026-W51', '2026-W52', '2026-W53', '2027-W01'];
  const input = (narrow: boolean) => ({
    viewportWidth: narrow ? 820 : 1440,
    viewportHeight: 900,
    inspectorWidth: 0,
    density: (narrow ? 'comfortable' : 'compact') as 'comfortable' | 'compact',
    settings: { stdColumnWidth: 320, maxSubColumns: 2 as const },
    columns: [{ id: 'a' }, { id: 'b' }],
    weeks: weeks.map((week) => ({ week, cells: {} })),
    metrics: narrow ? boardMetricsFor(820, true) : BOARD_METRICS,
  });

  it('empty rows at the turn of the year: each at least its KW cell, the others at the density’s least height', () => {
    const wide = computeBoardLayout(input(false));
    expect(wide.rows.map((r) => r.height)).toEqual([64, 64, 74, 64]);
    expect(wide.models.map((m) => m.minHeight)).toEqual([undefined, undefined, 74, undefined]);
    const narrow = computeBoardLayout(input(true));
    for (const [i, row] of narrow.rows.entries()) {
      expect(row.height, row.week).toBeGreaterThanOrEqual(kwCellHeight(kwRangeLabel(weeks[i], 56).lines, 'comfortable'));
    }
    expect(narrow.rows.find((r) => r.week === '2026-W53')!.height).toBe(80);
  });

  it('a drag keeps the floor: moveItemInRows carries it, layoutRow honours it and a taller cell still wins', () => {
    const p = { columnWidth: 300, maxSubColumns: 2, rowMinHeight: 64, cardGap: 8 };
    const rows: RowModel[] = [
      { week: '2026-W53', minHeight: 74, cells: [{ columnId: 'a', itemIds: ['x'], heights: [32] }, { columnId: 'b', itemIds: [], heights: [] }] },
      { week: '2027-W01', cells: [{ columnId: 'a', itemIds: [], heights: [] }, { columnId: 'b', itemIds: [], heights: [] }] },
    ];
    const moved = moveItemInRows(rows, { itemId: 'x', height: 32, fromWeek: '2026-W53', fromColumnId: 'a', toWeek: '2027-W01', toColumnId: 'b', toIndex: 0 });
    expect(moved[0].minHeight).toBe(74);
    expect(moved[1].minHeight).toBeUndefined();
    expect(layoutRow(moved[0], p).height).toBe(74);
    const tall = { ...rows[0], cells: [{ columnId: 'a', itemIds: ['x', 'y'], heights: [60, 60] }, rows[0].cells[1]] };
    expect(layoutRow(tall, p).height).toBeGreaterThan(74);
  });
});

// r14-wt (Auftrag runde14-1.0.2-teil-d Paket WT, E37; Robin N267, N271 „A mit großer KW-Nummer“): the KW number 16 px semibold
// where the column has room for the widest label with the today dot beside it, else at the size it had before – never cut; its
// line stays 18 px, so no row changes its height (the floors above are the values from before r14-wt).
describe('kwLabelSize (r14-wt, E37)', () => {
  it('the sizes are the type scale’s: 16 the KW number’s own step, 13 and 14 the sizes before', () => {
    expect(KW_LABEL_SIZE).toBe(TYPE.kwNumber);
    expect(KW_LABEL_SIZE).toBe(16);
    expect(KW_LABEL_SIZE_NARROW).toBe(TYPE.chip);
    expect(KW_LABEL_SIZE_BEFORE).toBe(TYPE.control);
    // the line keeps LINE.cardTitle: no row changes its height (kwCellHeight above)
    expect(KW_LABEL_LINE).toBe(18);
  });

  it('wide column (88 px): „KW 53 •“ at 16 px fits its 72 px – 16; narrow (56 px): it would take 57 of 48 px – 13 as before', () => {
    // JetBrains Mono advances 0.6 em per glyph: five glyphs at 16 px are 48 px, gap and dot 6 + 6 (narrow 3 + 6)
    expect(kwLabelWidth(16, 88)).toBe(60);
    expect(kwLabelWidth(16, 56)).toBe(57);
    expect(kwLabelSize(88)).toBe(16);
    expect(kwLabelSize(56)).toBe(13);
  });

  it('never cut: at every KW width from 40 to 120 px the chosen size with its dot fits the room – 16 wherever it fits', () => {
    for (let w = 40; w <= 120; w++) {
      const size = kwLabelSize(w);
      if (kwLabelWidth(KW_LABEL_SIZE, w) <= kwTextWidth(w)) expect(size, `${w} px`).toBe(KW_LABEL_SIZE);
      else expect(size, `${w} px`).toBe(w < KW_NARROW_BELOW ? KW_LABEL_SIZE_NARROW : KW_LABEL_SIZE_BEFORE);
      // the two widths the board has (BOARD_METRICS, boardMetricsFor): the chosen size fits there
      if (w === 56 || w === 88) expect(kwLabelWidth(size, w), `${w} px`).toBeLessThanOrEqual(kwTextWidth(w) + 1e-9);
    }
    expect(boardMetricsFor(820, true).kwWidth).toBe(56);
    expect(BOARD_METRICS.kwWidth).toBe(88);
  });
});
