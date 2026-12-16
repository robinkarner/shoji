// Compact calendar blocks after their title (r13-u2, U-E6, requirement 2; core/layout/compactBlock): the width the title wraps
// in, the lines shown (at most six, capped by the collapsed all-day row), the height, and the all-day row's line budget – and the
// consumers that read the same height: a section's fit and landing place (rangeSections), the all-day row (calendarChrome).
// Measures as DayColumn's COMPACT_METRICS and RANGE_SECTION_METRICS.
import { describe, expect, it } from 'vitest';

import { type AllDayMetrics, allDayRow } from '../../src/core/layout/calendarChrome';
import {
  allDayLineBudget,
  type CompactBlockMetrics,
  compactHeight,
  compactLines,
  compactLineWidth,
  compactRows,
  compactShowsTime,
  compactTextWidth,
  compactWraps,
  labelFace,
  NARROW_ROWS_BELOW,
  NARROW_ROWS_MAX,
  NARROW_ROWS_PAD_LEFT,
  NARROW_ROWS_PAD_RIGHT,
} from '../../src/core/layout/compactBlock';
import { compactBlockHeight, type RangeSectionMetrics, rangeDockRect, sectionBox, sectionFit, sectionSlotWidth, sectionTitleCap } from '../../src/core/layout/rangeSections';
import { wrapLineCount } from '../../src/core/layout/textWrap';

const C: CompactBlockMetrics = {
  borderLeft: 3,
  borderRight: 1,
  padX: 8,
  padXNarrow: 5,
  narrowBelow: 84,
  checkboxReserve: 18,
  checkboxMinWidth: 51,
  clipReserve: 16,
  oneLineH: 26,
  titleLine: 16,
  timeLine: 16,
  maxLines: 6,
  minWrapWidth: 60,
};
const S: RangeSectionMetrics = { edge: 1, padX: 4, padTop: 6, padBottom: 4, gap: 4, moreLineH: 18, blockH: 26, timeLineH: 16, titleLineH: 16, dockH: 26, dockMinH: 12, maxColumns: 2 };
const A: AllDayMetrics = { rowH: 36, rowHTouch: 44, itemH: 26, moreHTouch: 44, padY: 4, gap: 4, stackBelow: 120, lineH: 16 };

/** A monospaced stand-in for the canvas (7 px per character) – the rule, not the font. */
const measure = (s: string) => s.length * 7;
const LONG = 'Anrufen bei der Hausverwaltung wegen der Heizung im Stiegenhaus. Danach gleich den Termin beim Zahnarzt auf Montag legen';

describe('compactLineWidth – the line below a compact title (r14-zz, R14-ZZ-G2)', () => {
  it('takes the circle’s column too: borders and paddings alone; the narrow padding, a narrow day’s', () => {
    expect(compactLineWidth(102, C)).toBe(102 - 4 - 16);
    expect(compactLineWidth(102, C)).toBe(compactTextWidth({ width: 102, clip: false }, C) + C.checkboxReserve);
    expect(compactLineWidth(70, C)).toBe(70 - 4 - 10);
    expect(compactLineWidth(49, C)).toBe(49 - 4 - NARROW_ROWS_PAD_LEFT - NARROW_ROWS_PAD_RIGHT);
    expect(compactLineWidth(3, C)).toBe(0);
  });
});

describe('compactTextWidth – the width a compact title wraps in', () => {
  it('slot minus borders 3 + 1, padding 8 + 8 and the checkbox reserve 18', () => {
    expect(compactTextWidth({ width: 160, clip: false }, C)).toBe(160 - 4 - 16 - 18);
  });

  // r14-ka1 (requirement 6; L-78): below 56 px (a day of the week on the phone) 2 px after the edge and 1 px before the right border
  // (Nachbesserung R14-KA1-G2: 3 px either side left „Woh-“ no room) – until then 5 as every narrow slot
  it('narrow slots (under 84 px) take the narrow padding, a narrow day’s (under 56 px) 2 + 1 px; without room for a checkbox there is none', () => {
    expect(compactTextWidth({ width: 70, clip: false }, C)).toBe(70 - 4 - 10 - 18);
    expect(compactTextWidth({ width: 60, clip: false }, C)).toBe(60 - 4 - 10 - 18);
    expect([NARROW_ROWS_PAD_LEFT, NARROW_ROWS_PAD_RIGHT]).toEqual([2, 1]);
    expect(compactTextWidth({ width: 50, clip: false }, C)).toBe(50 - 4 - 3);
  });

  it('a narrow day (slot under 56 px) draws the title in up to two syllable rows and shows no time line (requirement 6)', () => {
    expect(NARROW_ROWS_BELOW).toBe(56);
    expect(NARROW_ROWS_MAX).toBe(2);
    expect(compactRows(40, 30, C)).toBe(true);
    expect(compactRows(60, 30, C)).toBe(false);
    expect(compactRows(40, 0, C)).toBe(false);
    expect(compactRows(40, 70, C)).toBe(false);
    expect(compactShowsTime(true, 40)).toBe(false);
    expect(compactShowsTime(true, 56)).toBe(true);
    expect(compactShowsTime(false, 120)).toBe(false);
  });

  // r14-ks (E22, N236; L-78): the mobile web's resting grip is gone – only the paperclip takes room beside the checkbox
  it('the paperclip takes its room, no grip in any input mode; never below 0', () => {
    expect(compactTextWidth({ width: 160, clip: true }, C)).toBe(160 - 4 - 16 - 18 - 16);
    // r14-ka1 (L-78): under 56 px the paperclip gives way (requirement 6) – a slot narrower than its paddings leaves 0
    expect(compactTextWidth({ width: 2, clip: true }, C)).toBe(0);
    expect(compactTextWidth({ width: 50, clip: true, repeat: true }, C)).toBe(50 - 4 - NARROW_ROWS_PAD_LEFT - NARROW_ROWS_PAD_RIGHT);
  });
});

describe('compactLines and compactHeight – up to six lines, then „…“', () => {
  it('a short title one line (26 px), with a time line 42 px', () => {
    expect(compactLines(1, C)).toBe(1);
    expect(compactHeight(1, false, C)).toBe(26);
    expect(compactHeight(1, true, C)).toBe(42);
  });

  it('a 120-character title: all its lines where they fit, at most six; capped by the row', () => {
    const wide = wrapLineCount(LONG, compactTextWidth({ width: 380, clip: false }, C), measure);
    expect(wide).toBe(3);
    expect(compactLines(wide, C)).toBe(3);
    expect(compactHeight(3, false, C)).toBe(26 + 2 * 16);
    const narrow = wrapLineCount(LONG, compactTextWidth({ width: 120, clip: false }, C), measure);
    expect(narrow).toBeGreaterThan(6);
    expect(compactLines(narrow, C)).toBe(6);
    expect(compactHeight(compactLines(narrow, C), false, C)).toBe(26 + 5 * 16);
    expect(compactLines(narrow, C, 3)).toBe(3);
    expect(compactLines(0, C)).toBe(1);
  });
});

describe('compactWraps – too narrow a block keeps one line', () => {
  it('two items side by side in a week cell (about 37 px of text) do not wrap; a single one (105 px) does', () => {
    expect(compactWraps(compactTextWidth({ width: 69, clip: false }, C), C)).toBe(false);
    expect(compactWraps(compactTextWidth({ width: 143, clip: false }, C), C)).toBe(true);
  });
});

describe('allDayLineBudget – the collapsed all-day row is chrome above the grid', () => {
  it('desktop 900 px: one item may take six lines; a phone with two stacked items about three each', () => {
    expect(allDayLineBudget(900, 1, 0.16, 4, 4, C)).toBe(6);
    expect(allDayLineBudget(844, 2, 0.16, 4, 4, C)).toBe(3);
  });

  it('at least one line, whatever the window', () => {
    expect(allDayLineBudget(200, 2, 0.16, 4, 4, C)).toBe(1);
  });
});

describe('one height for display, fit and landing place (rangeSections)', () => {
  it('compactBlockHeight adds the further title lines; without lines as before (26/42)', () => {
    const plain = { start: undefined, end: undefined };
    const timed = { start: '09:00', end: '10:00' };
    expect(compactBlockHeight(plain, S)).toBe(26);
    expect(compactBlockHeight(timed, S)).toBe(42);
    expect(compactBlockHeight(plain, S, 3)).toBe(58);
    expect(compactBlockHeight(timed, S, 6)).toBe(42 + 80);
    // the same number as the compact block itself
    expect(compactBlockHeight(timed, S, 4)).toBe(compactHeight(4, true, C));
  });

  it('sectionSlotWidth: the slot the title is measured at – one column, from 468 px two', () => {
    expect(sectionSlotWidth(160, 3, S)).toBe(160 - 1 - 8);
    expect(sectionSlotWidth(600, 1, S)).toBe(600 - 1 - 8);
    expect(sectionSlotWidth(600, 2, S)).toBe((600 - 1 - 8 - 4) / 2);
  });

  it('sectionTitleCap: one block takes the section, two or more each half of it (three or more minus „+ n weitere“), at least one line', () => {
    // inner 150 − 10 = 140: one block up to 1 + (140 − 26) / 16 = 8 lines (the card caps at 6), with a time line 7
    expect(sectionTitleCap(150, 1, false, S)).toBe(8);
    expect(sectionTitleCap(150, 1, true, S)).toBe(7);
    // two: (140 − 4) / 2 = 68 → 1 + 2 = 3 lines; three: (140 − 4 − 4 − 18) / 2 = 57 → 2 lines
    expect(sectionTitleCap(150, 2, false, S)).toBe(3);
    expect(sectionTitleCap(150, 3, false, S)).toBe(2);
    // a short section: one line, never less
    expect(sectionTitleCap(70, 3, true, S)).toBe(1);
    // two blocks at their cap fit the section side by side in time: both stand, no „+ n weitere“
    const h = compactBlockHeight({ start: undefined, end: undefined }, S, sectionTitleCap(150, 2, false, S));
    expect(sectionFit([h, h], 1, 140, S)).toBe(2);
  });

  it('long titles: fewer blocks fit, „+ n weitere“ comes earlier', () => {
    const short = [26, 26, 26, 26];
    const long = [26 + 5 * 16, 26, 26, 26];
    expect(sectionFit(short, 1, 140, S)).toBe(4);
    expect(sectionFit(long, 1, 140, S)).toBe(1);
    expect(sectionBox(long, 160, 150, S).fit).toBe(1);
  });

  it('the landing place stands below the tall block and is as tall as the dragged item (dockH)', () => {
    const heights = [26 + 2 * 16];
    const plain = rangeDockRect({ heights, width: 160, sectionHeight: 200 }, S);
    expect(plain.top).toBe(6 + 58 + 4);
    expect(plain.height).toBe(26);
    const tall = rangeDockRect({ heights, width: 160, sectionHeight: 200, dockH: 74 }, S);
    expect(tall.top).toBe(plain.top);
    expect(tall.height).toBe(74);
    // no room for it below: at the bottom of the section, over „+ n weitere“ at most
    const full = rangeDockRect({ heights: [26 + 5 * 16], width: 160, sectionHeight: 150, dockH: 106 }, S);
    expect(full.top + full.height).toBeLessThanOrEqual(150);
  });
});

describe('allDayRow with title lines (calendarChrome)', () => {
  it('the collapsed row grows by the reserved lines, the same in every week; one line as before', () => {
    const o = { columnWidth: 160, maxItems: 1, touch: false, expanded: false, reserveItems: 1 };
    expect(allDayRow(o, A).height).toBe(36);
    expect(allDayRow({ ...o, lines: 3 }, A).height).toBe(36 + 32);
    expect(allDayRow({ ...o, maxItems: 0, lines: 3 }, A).height).toBe(36 + 32);
  });

  it('stacked (narrow columns): both items with the reserved lines; touch keeps 44 px for „+n“', () => {
    expect(allDayRow({ columnWidth: 100, maxItems: 2, touch: false, expanded: false, reserveItems: 2, lines: 2 }, A).height).toBe(8 + 42 + 4 + 42);
    expect(allDayRow({ columnWidth: 160, maxItems: 3, touch: true, expanded: false, reserveItems: 3, lines: 1 }, A).height).toBe(44);
    expect(allDayRow({ columnWidth: 160, maxItems: 3, touch: true, expanded: false, reserveItems: 3, lines: 2 }, A).height).toBe(52);
  });

  it('expanded: the tallest day of the page as measured (openHeight)', () => {
    expect(allDayRow({ columnWidth: 160, maxItems: 3, touch: false, expanded: true, reserveItems: 3, openHeight: 26 + 4 + 58 + 4 + 26 }, A).height).toBe(8 + 118);
    expect(allDayRow({ columnWidth: 160, maxItems: 3, touch: false, expanded: true, reserveItems: 3 }, A).height).toBe(8 + 3 * 26 + 8);
  });
});

describe('labelFace (r13-kd3, KV-14): the label’s name in the block, its symbol only where no line is free', () => {
  it('the name in the meta line (time, range name) or a line of its own; the symbol alone in a one-line block; nothing when narrow', () => {
    expect(labelFace({ label: true, width: 160, metaLine: true, lineRoom: false }, C)).toBe('name');
    expect(labelFace({ label: true, width: 160, metaLine: false, lineRoom: true }, C)).toBe('name');
    expect(labelFace({ label: true, width: 160, metaLine: false, lineRoom: false }, C)).toBe('sign');
    expect(labelFace({ label: true, width: 83, metaLine: true, lineRoom: true }, C), 'narrow: the title takes the room').toBe('none');
    expect(labelFace({ label: false, width: 160, metaLine: true, lineRoom: true }, C)).toBe('none');
    expect(labelFace({ label: true, width: 160, metaLine: true, lineRoom: true, nameFits: false }, C), 'the meta line too short: the symbol').toBe('sign');
    expect(labelFace({ label: true, width: 160, metaLine: false, lineRoom: true, nameFits: false }, C), 'a line of its own holds the name').toBe('name');
  });
});
