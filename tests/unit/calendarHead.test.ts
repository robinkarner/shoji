// r13-gk5 (N195, N198; docs/runde13/n195/SPEZ-N195.md §5.1, §8; Auftrag runde13-release-1.0 Paket GK5 Anf. 1 and 3): the
// quiet switch's geometry and the calendar head's rule in Robin's order – handle, title, week control ⟷ both switches, create
// buttons. What yields in which order (mouse and touch), the 8 px reserve, the 16 px hysteresis, the title's fixed place for the
// widest month and KW 53, one level for every month, beside an overlay (the place group keeps its level, the switches move to the
// overlay) and the table of the order (1920 to 768). Before r13-gk5 the order was tray · switches · title … create · navigation
// (r13-gk2, N187) – its tests went with it.

import { describe, expect, it } from 'vitest';

import { MONTHS_LONG, MONTHS_SHORT } from '../../src/core/domain/isoWeek';
import {
  CALENDAR_HEAD,
  type CalendarHeadInput,
  calendarHeadLevel,
  calendarHeadNeed,
  createPairWidth,
  handleIconInset,
  handleWidth,
  HEAD_HYSTERESIS,
  HEAD_LAST_LEVEL,
  HEAD_LEVELS,
  HEAD_RESERVE,
  HEAD_TEXT,
  headBeside,
  headButtonWidth,
  headControl,
  headMonthWidth,
  headParts,
  headShortYear,
  headSwitchesWidth,
  headSwitchWidth,
  headTitleWidth,
  type HeadLevel,
  monoWidth,
  navGroupWidth,
  navMiddleWidth,
  phoneHeadChevron,
  phoneHeadModes,
  phoneHeadNav,
  phoneHeadNeed,
  phoneInlineNeed,
  phoneTitleWidth,
  placeGroupWidth,
} from '../../src/core/layout/calendarHead';
import { phoneBarInlineFits } from '../../src/core/layout/topbarFit';
import { QUIET_GAP, QUIET_PAD, quietFaceWidth, quietIconFace, quietPadX, quietTrackHeight, quietTrackWidth, quietType } from '../../src/core/layout/segmented';
import { boldReserve, textWidth } from '../../src/core/layout/textWidth';

const mouse: Omit<CalendarHeadInput, 'areaWidth'> = { touch: false };
const touch: Omit<CalendarHeadInput, 'areaWidth'> = { touch: true };
const at = (areaWidth: number, over: Partial<CalendarHeadInput> = {}): CalendarHeadInput => ({ ...mouse, ...over, areaWidth });
/** The free room of a head at its level (width minus need minus the reserve). */
const room = (input: CalendarHeadInput, level: HeadLevel) => input.areaWidth - calendarHeadNeed(input, level) - HEAD_RESERVE;

describe('the quiet switch (SPEZ N187 §4.1)', () => {
  it('track: 2 px padding, 2 px between the faces; heights 34 / 28 with a mouse, 44 where a touch target is wanted', () => {
    expect([QUIET_PAD, QUIET_GAP]).toEqual([2, 2]);
    expect([quietTrackHeight('m', false), quietTrackHeight('s', false), quietTrackHeight('m', true), quietTrackHeight('s', true)]).toEqual([34, 28, 44, 44]);
  });

  it('type and padding: head 14/20 with 12 (touch 14, phone 10), small 13/18 with 10', () => {
    expect(quietType('m')).toEqual({ fontSize: 14, lineHeight: 20 });
    expect(quietType('s')).toEqual({ fontSize: 13, lineHeight: 18 });
    expect([quietPadX('m', false, false), quietPadX('m', true, false), quietPadX('m', true, true), quietPadX('s', false, false), quietPadX('s', true, true)]).toEqual([12, 14, 10, 10, 10]);
  });

  it('a face keeps its label`s semibold width: choosing a segment moves nothing', () => {
    for (const label of [...HEAD_TEXT.views, ...HEAD_TEXT.modes]) expect(quietFaceWidth(label, 'm', 12)).toBe(24 + boldReserve(label, 14));
  });

  it('a bare symbol: a square of the track minus 4 with a mouse, a 44-px face at the touch; the track`s width', () => {
    expect([quietIconFace(34, false), quietIconFace(28, false), quietIconFace(44, true)]).toEqual([30, 24, 44]);
    expect(quietTrackWidth([])).toBe(0);
    expect(quietTrackWidth([30, 30])).toBe(2 + 30 + 2 + 30 + 2);
    expect(quietTrackWidth([44, 44])).toBe(94);
  });
});

describe('the head`s parts (SPEZ-N195 §4)', () => {
  it('surfaces 34 with a mouse, 44 at the touch; the row 56 / 60; gaps 8, 12 between the switches, 24 to the create group', () => {
    expect([headControl(false), headControl(true), CALENDAR_HEAD.rowH, CALENDAR_HEAD.rowHTouch]).toEqual([34, 44, 56, 60]);
    expect([CALENDAR_HEAD.sidePad, CALENDAR_HEAD.gap, CALENDAR_HEAD.switchGap, CALENDAR_HEAD.groupGap, CALENDAR_HEAD.freeMin]).toEqual([16, 8, 12, 24, 16]);
  });

  it('the handle is as wide as two digits need (the Auftrag reckons 55, the table`s digits 57), the same at the touch; never narrower than a square', () => {
    expect(handleWidth(false)).toBe(8 + 16 + 6 + Math.ceil(textWidth('00', 'semibold', 14)) + 8);
    expect(Math.abs(handleWidth(false) - 55)).toBeLessThanOrEqual(2);
    expect(handleWidth(true)).toBeGreaterThanOrEqual(44);
  });

  it('R13-GK5-G3: the handle`s symbol stands where the square „Ablage einklappen“ draws its own; two digits still fit inside, with room on the right', () => {
    for (const touch of [false, true]) {
      // the square centres its 16-px symbol: (34 − 16) / 2 = 9 with a mouse, (44 − 16) / 2 = 14 at the touch
      expect(handleIconInset(touch), `touch ${touch}`).toBe((headControl(touch) - CALENDAR_HEAD.buttonIcon) / 2);
      const content = handleIconInset(touch) + CALENDAR_HEAD.buttonIcon + CALENDAR_HEAD.handleGap + textWidth('00', 'semibold', 14);
      expect(handleWidth(touch) - content, `touch ${touch}: room right of „00“`).toBeGreaterThanOrEqual(2);
    }
    expect(handleIconInset(false)).toBe(9);
  });

  it('the title`s place: KW 53 in mono and the widest of the twelve months – long with the year, short without', () => {
    const longest = Math.max(...MONTHS_LONG.map((m) => textWidth(`${m} 2026`, 'medium', 18)));
    expect(headMonthWidth('long')).toBeGreaterThanOrEqual(longest);
    expect(headMonthWidth('long') - longest).toBeLessThan(4);
    // r14-gl5 (requirement 8, GPV6): the short form holds a short month or the short year of another year („’25“, headShortYear)
    const shortYears = Array.from({ length: 100 }, (_, y) => textWidth(headShortYear(2000 + y), 'medium', 18));
    expect(headMonthWidth('short')).toBe(Math.max(...MONTHS_SHORT.map((m) => textWidth(m, 'medium', 18)), ...shortYears));
    expect(headMonthWidth('short') - Math.max(...MONTHS_SHORT.map((m) => textWidth(m, 'medium', 18)))).toBeLessThan(2);
    expect(headTitleWidth('long', true)).toBe(8 + monoWidth('KW 53', 18) + 10 + headMonthWidth('long') + 10 + 16 + 8);
    expect(headTitleWidth('short', false)).toBe(8 + 54 + 10 + headMonthWidth('short') + 8);
    // the attrappe's 251 for „September 2026“ (GK2's widths): within a few pixels
    expect(Math.abs(headTitleWidth('long', true) - 251)).toBeLessThan(5);
  });

  // r14-gf17 (GF17 requirement 7): the middle is fixed – the estimated „Aktuelle KW“ plus 1 px for the kerning – in every view,
  // so „Heute“ in Tag and 3 Tage moves nothing (before 195 / 215 with the word's own width)
  it('the week control 196 / 216 (middle as wide as „Aktuelle KW“ in every view, as its square 104 / 134); the switches 203 + 12 + 197 (symbol pair 66); create 205 / 76', () => {
    expect(navMiddleWidth()).toBeCloseTo(10 + 16 + 6 + textWidth(HEAD_TEXT.currentWeek, 'semibold', 14) + 10 + 1, 6);
    expect(navGroupWidth(true, false)).toBeCloseTo(34 + 1 + navMiddleWidth() + 1 + 34, 6);
    expect(Math.round(navGroupWidth(true, false))).toBe(196);
    expect(Math.round(navGroupWidth(true, true))).toBe(216);
    expect([navGroupWidth(false, false), navGroupWidth(false, true)]).toEqual([104, 134]);
    // the build measures GK2's switches 205 and 199 (URTEIL-N195 §1: the attrappe draws them 2 to 7 px narrower)
    expect(Math.abs(headSwitchWidth(HEAD_TEXT.views, true, false) - 203)).toBeLessThanOrEqual(3);
    expect(Math.abs(headSwitchWidth(HEAD_TEXT.modes, true, false) - 197)).toBeLessThanOrEqual(3);
    expect(headSwitchWidth(HEAD_TEXT.modes, false, false)).toBe(66);
    expect(headSwitchesWidth(true, false)).toBe(headSwitchWidth(HEAD_TEXT.views, true, false) + 12 + headSwitchWidth(HEAD_TEXT.modes, true, false));
    expect(Math.abs(createPairWidth(true, false) - 205)).toBeLessThanOrEqual(2);
    expect(createPairWidth(false, false)).toBe(76);
    expect(headButtonWidth(undefined, true)).toBe(44);
  });
});

describe('what yields, in order (Anf. 3)', () => {
  // r14-ka2 Nachbesserung (R14-KA2-B2): two levels after the arrow, in the phone's order – with the mouse 6 the mode switch steps
  // into the menu „Ansicht“, 7 the week control's arrows go; at the touch 6 the arrows (the swipe pages, as on the phone), 7 the
  // mode switch
  it('mouse: 1 month short · 2 create symbols · 3 „Aktuelle KW“ symbol · 4 mode as symbols · 5 the arrow · 6 the mode switch into the menu · 7 the week control’s arrows', () => {
    const parts = HEAD_LEVELS.map((l) => headParts(l, false));
    expect(parts.map((p) => p.month)).toEqual(['long', 'short', 'short', 'short', 'short', 'short', 'short', 'short']);
    expect(parts.map((p) => p.create)).toEqual([true, true, true, true, true, true, true, true]);
    expect(parts.map((p) => p.createText)).toEqual([true, true, false, false, false, false, false, false]);
    expect(parts.map((p) => p.navText)).toEqual([true, true, true, false, false, false, false, false]);
    expect(parts.map((p) => p.modeText)).toEqual([true, true, true, true, false, false, false, false]);
    expect(parts.map((p) => p.chevron)).toEqual([true, true, true, true, true, false, false, false]);
    expect(parts.map((p) => p.modes)).toEqual([true, true, true, true, true, true, false, false]);
    expect(parts.map((p) => p.navArrows)).toEqual([true, true, true, true, true, true, true, false]);
  });

  it('touch: 1 the create buttons go (no text, no symbol: the floating pair creates) · 2 month short · 3 · 4 · 5 as with the mouse · 6 the arrows · 7 the mode switch', () => {
    const parts = HEAD_LEVELS.map((l) => headParts(l, true));
    expect(parts.map((p) => p.create)).toEqual([true, false, false, false, false, false, false, false]);
    expect(parts.map((p) => p.createText)).toEqual([true, true, true, true, true, true, true, true]);
    expect(parts.map((p) => p.month)).toEqual(['long', 'long', 'short', 'short', 'short', 'short', 'short', 'short']);
    expect(parts.map((p) => p.navText)).toEqual([true, true, true, false, false, false, false, false]);
    expect(parts.map((p) => p.modeText)).toEqual([true, true, true, true, false, false, false, false]);
    expect(parts.map((p) => p.chevron)).toEqual([true, true, true, true, true, false, false, false]);
    expect(parts.map((p) => p.navArrows)).toEqual([true, true, true, true, true, true, false, false]);
    expect(parts.map((p) => p.modes)).toEqual([true, true, true, true, true, true, true, false]);
  });

  // r14-al2 (E51, SA-K4; N214
  //): one way to create per operation – at the touch the head never shows „+ Aufgabe“ and „Termin“, however wide it is
  it('touch: the head starts at level 1 – no create buttons in any width (E51); the mouse keeps them at level 0', () => {
    for (const w of [768, 820, 1024, 1180, 1366, 1600, 2400, 4000]) {
      const level = calendarHeadLevel(at(w, { touch: true }));
      expect(level, `${w} touch`).toBeGreaterThanOrEqual(1);
      expect(headParts(level, true).create, `${w} touch`).toBe(false);
    }
    expect(headParts(calendarHeadLevel(at(2400)), false).create).toBe(true);
    expect(calendarHeadLevel(at(2400))).toBe(0);
  });

  it('the month is never gone (K7): every level shows it, long or short', () => {
    for (const t of [false, true]) for (const l of HEAD_LEVELS) expect(['long', 'short']).toContain(headParts(l, t).month);
  });

  it('the need of every level: the Auftrag`s figures (mouse 1143 · 1028 · 899 · 808 · 677 · 651, handle + 63; touch 1183 · 954 · 839 · 758 · 647 · 621; r14-ka2 Nachbesserung 6 and 7: mouse 580 · 510, touch 538 · 432) – the build`s reckoning (textWidth, the widest year) within 12 px', () => {
    const want = { mouse: [1143, 1028, 899, 808, 677, 651, 580, 510], touch: [1183, 954, 839, 758, 647, 621, 538, 432] };
    // r14-gl5 (requirement 8, GPV6): a level with the short month holds the short year too – the figures plus that reserve (1.6 px)
    const yearReserve = headMonthWidth('short') - Math.max(...MONTHS_SHORT.map((m) => textWidth(m, 'medium', 18)));
    const plus = (touchy: boolean, l: (typeof HEAD_LEVELS)[number]) => (headParts(l, touchy).month === 'short' ? yearReserve : 0);
    for (const l of HEAD_LEVELS) {
      expect(Math.abs(calendarHeadNeed(mouse, l) - want.mouse[l] - plus(false, l)), `mouse ${l}: ${calendarHeadNeed(mouse, l)}`).toBeLessThan(12);
      expect(Math.abs(calendarHeadNeed(touch, l) - want.touch[l] - plus(true, l)), `touch ${l}: ${calendarHeadNeed(touch, l)}`).toBeLessThan(12);
      expect(calendarHeadNeed({ ...mouse, handle: 4 }, l) - calendarHeadNeed(mouse, l)).toBe(handleWidth(false) + 8);
    }
  });

  it('every level needs less than the one before – mouse and touch, with and without the handle', () => {
    for (const input of [mouse, touch, { ...mouse, handle: 4 }, { ...touch, handle: 12 }]) {
      for (let l = 1; l < HEAD_LEVELS.length; l++) expect(calendarHeadNeed(input, HEAD_LEVELS[l])).toBeLessThan(calendarHeadNeed(input, HEAD_LEVELS[l - 1]));
    }
  });

  it('the need is the sum of the row: padding 16, place group, free room 16, switches, 24 and the create pair, padding 16', () => {
    const p = headParts(0, false);
    const sum = 16 + headTitleWidth(p.month, p.chevron) + 8 + navGroupWidth(true, false) + 16 + headSwitchesWidth(true, false) + 24 + createPairWidth(true, false) + 16;
    expect(calendarHeadNeed(mouse, 0)).toBeCloseTo(sum, 6);
    expect(placeGroupWidth({ touch: false, handle: 3 }, 0)).toBeCloseTo(16 + handleWidth(false) + 8 + headTitleWidth('long', true) + 8 + navGroupWidth(true, false), 6);
  });
});

describe('the table of the order (Anf. 3; a level lower at * is no finding, an overflow always)', () => {
  const cases: { name: string; input: CalendarHeadInput; level: HeadLevel; alt?: HeadLevel; room: number }[] = [
    { name: '1920 tray bar open (1600)', input: at(1600), level: 0, room: 449 },
    { name: '1440 tray bar open (1192)', input: at(1192), level: 0, room: 41 },
    { name: '1440 tray shut, handle', input: at(1440, { handle: 20 }), level: 0, room: 226 },
    { name: '1440 with details and handle (1094)', input: at(1094, { handle: 20 }), level: 2, alt: 3, room: 124 },
    { name: '1366 tray bar open (1118)', input: at(1118), level: 1, room: 82 },
    { name: '1280 tray bar open (1032)', input: at(1032), level: 2, alt: 3, room: 125 },
    { name: '1229 (Robin)', input: at(1229), level: 0, room: 78 },
    { name: '1180 touch', input: at(1180, { touch: true }), level: 1, room: 218 },
    { name: '1024', input: at(1024), level: 2, room: 117 },
    { name: '820 touch', input: at(820, { touch: true }), level: 3, room: 54 },
    { name: '768 mouse', input: at(768), level: 4, room: 83 },
    { name: '768 touch', input: at(768, { touch: true }), level: 3, alt: 4, room: 2 },
  ];
  for (const c of cases) {
    it(`${c.name}: level ${c.level}${c.alt !== undefined ? ` (or ${c.alt})` : ''}, room about ${c.room}`, () => {
      const level = calendarHeadLevel(c.input);
      expect(c.alt !== undefined ? [c.level, c.alt] : [c.level]).toContain(level);
      expect(room(c.input, level)).toBeGreaterThanOrEqual(0);
      // the Auftrag's room comes from GK2's widths; the build's reckoning differs by a few pixels (one source: this rule)
      if (level === c.level) expect(Math.abs(room(c.input, level) - c.room)).toBeLessThan(14);
    });
  }

  it('beside an overlay at 1229 (the details cover 346): the place group keeps level 0, the switches as words do not fit – the mode switch as symbols', () => {
    const input = at(1229, { cover: 346 });
    expect(calendarHeadLevel(input)).toBe(0);
    expect(headBeside(input, 0)).toEqual({ show: 'pair', navText: true, chevron: true });
  });

  // r14-ka2 Nachbesserung (R14-KA2-G1, B7; G5 „Kontextfest“): before a switch steps back the week control shows its symbol
  it('beside an overlay at 1024 with the handle (the drawer, E15): „Aktuelle KW“ as its symbol, both switches stay – the mode switch as symbols', () => {
    const input = at(1024, { handle: 7, cover: 320 });
    const level = calendarHeadLevel(input);
    expect(level).toBe(2);
    expect(headParts(level, false).navText).toBe(true);
    expect(headBeside(input, level)).toEqual({ show: 'pair', navText: false, chevron: true });
  });

  it('beside an overlay at 1180 × 820 with the open bar (the head 932 px): the week control as its symbol and „Tag | 3 Tage | Woche“ alone', () => {
    const input = at(1180 - 248, { touch: true, cover: 320 });
    expect(headBeside(input, calendarHeadLevel(input))).toEqual({ show: 'views', navText: false, chevron: true });
  });

  it('beside an overlay at 820 (500 px): nothing beside the place group – the week control keeps the level`s form', () => {
    const input = at(820, { touch: true, handle: 7, cover: 320 });
    const level = calendarHeadLevel(input);
    expect(headBeside(input, level)).toEqual({ show: 'none', navText: headParts(level, true).navText, chevron: headParts(level, true).chevron });
  });

  // Nachbesserung r14-sl1 (R14-SL1-B1; E17: the overlay 384 px from 768 px on): with none beside it the place group stands whole
  // between its paddings – at 768 the 384 px left were 0.8 px short with the title's open-arrow (the week's arrows stay)
  it('beside the 384-px overlay: 768 touch with the handle – the title without its open-arrow, the place group whole; 820 and 834 keep it', () => {
    const narrowAt = (w: number) => at(w, { touch: true, handle: 4, cover: 384 });
    const level768 = calendarHeadLevel(narrowAt(768));
    const form768 = headBeside(narrowAt(768), level768);
    expect(headParts(level768, true).chevron, 'the level itself shows the open-arrow').toBe(true);
    expect(form768).toEqual({ show: 'none', navText: false, chevron: false });
    expect(placeGroupWidth(narrowAt(768), level768, true, true) + 16, 'with the open-arrow it does not stand whole in 384 px').toBeGreaterThan(384);
    expect(placeGroupWidth(narrowAt(768), level768, form768.navText, form768.chevron) + 16 + HEAD_RESERVE, 'without it: whole, with the reserve').toBeLessThanOrEqual(384);
    expect(headParts(level768, true).navArrows, 'the week’s arrows stay').toBe(true);
    for (const w of [820, 834]) {
      const level = calendarHeadLevel(narrowAt(w));
      expect(headBeside(narrowAt(w), level).chevron, `${w}`).toBe(headParts(level, true).chevron);
    }
  });
});

// r14-bf (Auftrag runde14-1.1-marke-1 Paket BF requirement 2, P05): the open-arrow goes before „Tag | 3 Tage | Woche“ does, and what
// does not stand whole beside the overlay is not shown – at 1024 and 1180 with every width of the panel
describe('beside an overlay: the open-arrow before the view switch, nothing cut (r14-bf, P05)', () => {
  /** The room the shown head takes, from its left edge to its last control, side paddings included (no reserve). */
  const taken = (input: CalendarHeadInput, level: HeadLevel): number => {
    const b = headBeside(input, level);
    const place = placeGroupWidth(input, level, b.navText, b.chevron, b);
    const right = b.show === 'none' ? 0 : CALENDAR_HEAD.freeMin + headSwitchesWidth(b.show === 'switches', input.touch, b.show !== 'views');
    return place + right + CALENDAR_HEAD.sidePad;
  };

  it('1180 × 820 touch, the open bar (248) and the details of 384 px: „Tag | 3 Tage | Woche“ stays – without the open-arrow', () => {
    const input = at(1180 - 248, { touch: true, cover: 384 });
    const level = calendarHeadLevel(input);
    expect(headParts(level, true).chevron, 'the level itself shows the open-arrow').toBe(true);
    expect(headBeside(input, level)).toEqual({ show: 'views', navText: false, chevron: false });
    // with it the row is too wide: this is what was missing
    const withArrow = placeGroupWidth(input, level, false, true) + CALENDAR_HEAD.freeMin + headSwitchesWidth(false, true, false) + CALENDAR_HEAD.sidePad + HEAD_RESERVE;
    expect(withArrow).toBeGreaterThan(932 - 384);
    expect(withArrow - (932 - 384), 'less than the arrow`s 26 px').toBeLessThan(26);
  });

  it('1024 with a mouse and the widest panel (800 of 1024): the week`s arrows go, never a half button', () => {
    const input = at(1024, { handle: 4, cover: 800 });
    const b = headBeside(input, calendarHeadLevel(input));
    expect(b.show).toBe('none');
    expect(b.chevron).toBe(false);
    expect(b.nav).toBe('none');
    expect(b.title, 'the title stands').not.toBe('none');
  });

  for (const w of [1024, 1180]) {
    it(`${w}: with every panel width from 384 to 800, mouse and touch, bar open or shut, nothing reaches under the overlay`, () => {
      for (let cover = 384; cover <= 800; cover += 1) {
        for (const base of [at(w, { handle: 4, cover }), at(w, { handle: 42, cover, touch: true }), at(w - 248, { cover }), at(w - 248, { cover, touch: true })]) {
          const level = calendarHeadLevel(base);
          const b = headBeside(base, level);
          const visible = base.areaWidth - cover;
          // a bar that leaves less than the head`s own paddings holds nothing at all
          if (visible < 2 * CALENDAR_HEAD.sidePad) continue;
          expect(taken(base, level), `${w} cover ${cover} ${JSON.stringify(base)}: ${JSON.stringify(b)}`).toBeLessThanOrEqual(visible);
        }
      }
    });
  }

  it('a wider panel never brings anything back (each step shows the same or less)', () => {
    const rank = { switches: 4, pair: 3, views: 2, none: 1 } as const;
    for (const touch of [false, true]) {
      let last = Infinity;
      for (let cover = 300; cover <= 800; cover += 2) {
        const input = at(1024, { handle: 4, cover, touch });
        const b = headBeside(input, calendarHeadLevel(input));
        const now = rank[b.show];
        expect(now, `touch ${touch} cover ${cover}`).toBeLessThanOrEqual(last);
        last = now;
      }
    }
  });
});

// r14-ka2 Nachbesserung (R14-KA2-B2; N222): beside the open bar (E15) the head is the window
// less the bar – at 820 and 780 in „Tag“ and „3 Tage“ 572 and 532 px; before, the last level (5) needed 636 and the head ran over
describe('beside the open bar: the head from 520 px (r14-ka2 Nachbesserung)', () => {
  it('820 × 1180 beside the bar (572 px): level 6 – the week control without its arrows; nothing over the edge', () => {
    const input = at(820 - 248, { touch: true });
    const level = calendarHeadLevel(input);
    expect(level).toBe(6);
    expect(headParts(level, true)).toMatchObject({ navArrows: false, modes: true });
    expect(room(input, level)).toBeGreaterThanOrEqual(0);
  });

  it('780 × 820 beside the bar (532 px): level 7 – the mode switch in the menu „Ansicht“; nothing over the edge', () => {
    const input = at(780 - 248, { touch: true });
    const level = calendarHeadLevel(input);
    expect(level).toBe(HEAD_LAST_LEVEL);
    expect(headParts(level, true)).toMatchObject({ navArrows: false, modes: false });
    expect(room(input, level)).toBeGreaterThanOrEqual(0);
  });

  it('without the arrows the week control is its middle`s square alone; without the mode switch the view switch alone', () => {
    expect(navGroupWidth(false, true, false)).toBe(44);
    expect(navGroupWidth(false, false, false)).toBe(34);
    expect(headSwitchesWidth(false, true, false)).toBe(headSwitchWidth(HEAD_TEXT.views, true, true));
  });
});

describe('no overflow, one level for all months (Anf. 3)', () => {
  it('from 600 to 1920 in steps of 20, mouse and touch, with and without the handle: the level`s need fits, or the last level', () => {
    for (let w = 600; w <= 1920; w += 20) {
      for (const input of [mouse, touch, { ...mouse, handle: 7 }, { ...touch, handle: 42 }]) {
        const level = calendarHeadLevel({ ...input, areaWidth: w });
        if (w >= 768) expect(calendarHeadNeed(input, level) + HEAD_RESERVE, `${w} ${JSON.stringify(input)}: level ${level}`).toBeLessThanOrEqual(w);
        else if (level < HEAD_LAST_LEVEL) expect(calendarHeadNeed(input, level) + HEAD_RESERVE).toBeLessThanOrEqual(w);
      }
    }
  });

  it('r14-ka2 Nachbesserung: beside the open bar (no handle) from 520 to 767 px in steps of 4 – mouse and touch fit at some level', () => {
    for (let w = 520; w < 768; w += 4) {
      for (const input of [mouse, touch]) {
        const level = calendarHeadLevel({ ...input, areaWidth: w });
        expect(calendarHeadNeed(input, level) + HEAD_RESERVE, `${w} ${JSON.stringify(input)}: level ${level}`).toBeLessThanOrEqual(w);
      }
    }
  });

  it('beside an overlay, 768 to 1327 in steps of 20: what stands fits the visible width (never cut by the overlay`s edge)', () => {
    for (let w = 768; w <= 1327; w += 20) {
      for (const cover of [320, 346, 380]) {
        for (const input of [at(w, { cover }), at(w, { cover, touch: true })]) {
          const level = calendarHeadLevel(input);
          const beside = headBeside(input, level);
          // (r14-bf: the title as it stands – before the view switch goes it gives up its open-arrow)
          const left = placeGroupWidth(input, level, beside.navText, beside.chevron, beside) + CALENDAR_HEAD.freeMin;
          const stands = beside.show === 'none' ? placeGroupWidth(input, level) : left + headSwitchesWidth(beside.show === 'switches', input.touch, beside.show !== 'views') + CALENDAR_HEAD.sidePad;
          if (beside.show !== 'none') expect(stands + HEAD_RESERVE, `${w} cover ${cover}`).toBeLessThanOrEqual(w - cover);
        }
      }
    }
  });

  it('the level does not depend on the shown month, the week or the view: only width and handle are its input', () => {
    // the input has no month, no week: the title`s place is the widest case (R7-E6 a)
    const keys = Object.keys(at(1200, { handle: 3, cover: 0 })).sort();
    expect(keys).toEqual(['areaWidth', 'cover', 'handle', 'touch']);
    expect(calendarHeadLevel(at(1200, { handle: 3 }))).toBe(calendarHeadLevel(at(1200, { handle: 99 })));
  });

  it('a details overlay does not change the level (the place group keeps level and place)', () => {
    for (const w of [768, 820, 1024, 1180, 1229, 1327]) expect(calendarHeadLevel(at(w, { cover: 346 }))).toBe(calendarHeadLevel(at(w)));
  });
});

describe('reserve and hysteresis', () => {
  const need0 = calendarHeadNeed(mouse, 0);

  it('8 px in reserve: the full head needs its width and 8 more', () => {
    expect(calendarHeadLevel(at(Math.ceil(need0 + HEAD_RESERVE)))).toBe(0);
    expect(calendarHeadLevel(at(Math.floor(need0 + HEAD_RESERVE) - 1))).toBe(1);
  });

  it('growing: a richer level comes back only 16 px above its threshold; shrinking: at once', () => {
    const w = Math.ceil(need0 + HEAD_RESERVE);
    expect(calendarHeadLevel(at(w), 1)).toBe(1);
    expect(calendarHeadLevel(at(w + HEAD_HYSTERESIS), 1)).toBe(0);
    expect(calendarHeadLevel(at(w - 2), 0)).toBe(1);
  });

  it('one width, one head: asked without the level shown so far, the answer never depends on the way there', () => {
    for (let w = 640; w <= 1920; w += 7) expect(calendarHeadLevel(at(w))).toBe(calendarHeadLevel(at(w), calendarHeadLevel(at(w))));
  });
});

describe('beside a details overlay (R7-E6 c)', () => {
  it('nothing covers the head: the switches stand in words where the level shows them so', () => {
    expect(headBeside(at(1440), 0).show).toBe('switches');
  });

  it('a level with the mode switch as symbols never shows it in words beside the overlay', () => {
    expect(headBeside(at(1100, { cover: 100 }), 4).show).not.toBe('switches');
  });

  it('too narrow beside the overlay: the switches step back', () => {
    expect(headBeside(at(820, { cover: 600, touch: true }), calendarHeadLevel(at(820, { touch: true }))).show).toBe('none');
  });
});

describe('the phone`s head (SPEZ N187 §4.4 with N198; r14-ka1 E14 with the week)', () => {
  // r14-ka1 (E14, requirement 5; L-78): [Tag | 3 Tage | Woche] – the pair Zeitbereiche | Stunden yields first and stands in the menu
  it('KW 46 ▾ [▣] … [Tag | 3 Tage | Woche] (pair): the title`s place is KW 53; 360 without the arrow, 390 with it', () => {
    expect(HEAD_TEXT.phoneViews).toEqual(['Tag', '3 Tage', 'Woche']);
    expect(phoneTitleWidth(false)).toBe(54);
    expect(phoneTitleWidth(true)).toBe(54 + 10 + 16);
    expect(phoneHeadChevron(389)).toBe(false);
    expect(phoneHeadChevron(390)).toBe(true);
    // without the pair the three views fit the phone; with it they would not
    expect(phoneHeadNeed(false, false, false)).toBeLessThanOrEqual(360 - 8);
    expect(phoneHeadNeed(true, false, false)).toBeLessThanOrEqual(390 - 8);
    expect(phoneHeadNeed(true)).toBeGreaterThan(390);
  });

  it('the pair Zeitbereiche | Stunden stands where it fits beside the three views (590 yes, 390 and 360 no)', () => {
    expect(phoneHeadModes(590, false)).toBe(true);
    expect(phoneHeadModes(390, false)).toBe(false);
    expect(phoneHeadModes(360, false)).toBe(false);
    expect(phoneHeadModes(600, true)).toBe(true);
    expect(phoneHeadNeed(true, false, true) - phoneHeadNeed(true, false, false)).toBe(94 + 6);
  });

  it('with a mouse (K11): ‹ │ ▣ │ › where it fits (600 yes, 390 no); at the touch never', () => {
    expect(phoneHeadNeed(true, true) - phoneHeadNeed(true, false)).toBe(navGroupWidth(false, true) - 44);
    expect(phoneHeadNav(600, true)).toBe(true);
    expect(phoneHeadNav(390, true)).toBe(false);
    expect(phoneHeadNav(600, false)).toBe(false);
  });

  it('across (requirement 7): the calendar`s part of the one row – KW 47 ▾ [▣] … [Tag | 3 Tage | Woche]', () => {
    expect(phoneInlineNeed()).toBe(phoneTitleWidth(true) + 6 + 44 + 16 + headSwitchWidth(HEAD_TEXT.phoneViews, true, true, true));
    // it fits the iPhone across (844 × 390 without the notch's 2 × 47) and the smallest phone across (667)
    expect(phoneBarInlineFits(750, 'Kalender', phoneInlineNeed())).toBe(true);
    expect(phoneBarInlineFits(667, 'Kalender', phoneInlineNeed())).toBe(true);
    expect(phoneBarInlineFits(600, 'Kalender', phoneInlineNeed())).toBe(false);
  });
});
