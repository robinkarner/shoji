// r14-ak (Auftrag runde14-1.0.2-teil-d Paket AK, E62, Abnahme (a); N283, N214; R14-AL2-B1, -G1, -B6, -B7, -B8): the one form of
// the chosen place in the calendar – the ring (its free stretch, what it fills, whether its place stands in it), the bar's one size
// (156 to 240 px, two rows, the column's name whole) and its side (the first that covers no element). The scenes: every ring width
// the calendar has, each with a free area, a range with a block, „Ganztägig“ empty and full, „Stunden“ 15 min before a block, the
// last day, the lower edge, a stretch of 5 px, a ring half under the window's edge. Überholt durch E62: die Prüfungen der achtzehn
// Formen (SPOT_FORMS, spotLayout).

import { describe, expect, it } from 'vitest';

import {
  breakAfterSlash,
  rangePlaceTop,
  SPOT_BAR,
  SPOT_CLEAR,
  SPOT_LINE,
  SPOT_PAD,
  SPOT_RING,
  SPOT_RING_MIN,
  SPOT_SIDE,
  SPOT_SMALL,
  spotBarPlace,
  spotBarSize,
  spotFree,
  spotLineHeight,
  type SpotRect,
  spotRing,
  type SpotRing,
  spotRingFirst,
  spotRingWordings,
  type SpotSpan,
  spotWords,
  wrapLines,
} from '../../src/core/layout/createSpot';

const words = (text: string) => spotWords(text, 'semibold');
const column = (name: string) => spotWords(name, 'medium');
const ring = (over: Partial<Parameters<typeof spotRing>[0]>): SpotRing => spotRing({ width: 162.6, place: words('Nachmittag'), anchor: 300, area: { top: 0, bottom: 2000 }, ...over });
const overlaps = (a: SpotSpan, b: SpotSpan) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.01;
const crosses = (a: SpotRect, b: SpotRect, tol = 0.5) => overlaps(a, b) && Math.min(a.right, b.right) - Math.max(a.left, b.left) > tol && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > tol;

describe('spotRing – the ring of the place (E62)', () => {
  it('as high as its place needs: 30 px for one line, 18 for each further one', () => {
    expect(ring({})).toMatchObject({ top: 300, height: 30, placeLines: 1, placeTop: SPOT_RING + SPOT_PAD });
    // „Nachmittagsschicht“ in the iPad upright's day (108 px): two lines
    expect(ring({ width: 108, place: words('Nachmittagsschicht') })).toMatchObject({ height: 48, placeLines: 2 });
    expect(spotLineHeight()).toBe(2 * (SPOT_RING + SPOT_PAD) + SPOT_LINE);
    expect(spotLineHeight(3)).toBe(66);
  });
  it('in its free stretch at the press, at most as high as it; the place only where it fits whole', () => {
    const area = { top: 0, bottom: 200 };
    const block = { top: 6, bottom: 48 };
    const r = ring({ area, busy: [block], anchor: 0, at: 60 });
    expect(r).toMatchObject({ top: 50, height: 30, placeLines: 1 });
    // a stretch of 24 px: the ring 24, the place in it with less air
    expect(ring({ area: { top: 0, bottom: 76 }, busy: [block], at: 60 })).toMatchObject({ top: 50, height: 24, placeLines: 1, placeSmall: false });
  });
  it('R14-AK-G3: a lower stretch holds the place on the smaller line, from 16 px; below that only the bar names it', () => {
    const block = { top: 6, bottom: 48 };
    const low = (h: number) => ring({ area: { top: 0, bottom: 52 + h }, busy: [block], at: 60 });
    expect(low(20)).toMatchObject({ top: 50, height: 20, placeLines: 1, placeSmall: true });
    // 16 px: 12 between the edges, the ink (from 2.6 px of its 14-px line) right in them
    expect(low(16)).toMatchObject({ height: 16, placeLines: 1, placeSmall: true, placeTop: SPOT_RING - 2 });
    expect(low(15)).toMatchObject({ height: 15, placeLines: 0 });
    // a name that needs two lines stands whole or not at all (E62 „wenn er ganz … passt“)
    expect(ring({ area: { top: 0, bottom: 76 }, busy: [block], at: 60, place: words('Vormittag konzentriert, ohne Besprechung') })).toMatchObject({ height: 24, placeLines: 0 });
    // too wide for the line at 13 px, not at 12
    const wide = words('Nachmittags');
    const inner = wide[0].width - 2;
    expect(ring({ width: inner + 2 * (SPOT_SIDE + SPOT_RING + SPOT_PAD), place: wide, area: { top: 0, bottom: 72 }, busy: [block], at: 60 })).toMatchObject({ placeLines: 1, placeSmall: true });
  });
  it('R14-AK-G3: the place stands in the first free stretch that holds it, not only at the very head', () => {
    // „Tag“ at 1440: an element reaches 5 px into the ring from above
    const r = ring({ width: 1144, place: words('13:00'), anchor: 832, slot: 64, busy: [{ top: 700, bottom: 837 }] });
    expect(r).toMatchObject({ top: 832, height: 64, placeLines: 1, placeSmall: false });
    expect(r.placeTop).toBe(7 + SPOT_PAD);
  });
  it('R14-AK-G1: over an element the edge is quiet, full where the place is free; without one full all round', () => {
    const block = { top: 14 * 64, bottom: 15 * 64 };
    const r = ring({ place: words('13:45'), anchor: 14 * 64 - 16, slot: 64, busy: [block] });
    expect(r.edges).toEqual([{ top: 14 * 64 - 16, bottom: 14 * 64 }]);
    expect(ring({}).edges).toEqual([]);
    expect(ring({ place: words('14:00'), anchor: 14 * 64, slot: 64, busy: [{ top: 12 * 64, bottom: 13 * 64 }] }).edges).toEqual([]);
    // nothing free under it: the full edge – a chosen place is never only quiet
    expect(ring({ place: words('14:00'), anchor: 14 * 64, slot: 64, busy: [{ top: 13 * 64, bottom: 16 * 64 }] }).edges).toEqual([]);
  });
  it('R14-AK-B2: the ring never jumps into a stretch under the window’s edge – it stands at the press then', () => {
    // 844 across: the 5 px above the first block of „Abend“, whose free stretch begins under the window (390)
    const area = { top: 240, bottom: 400 };
    const block = { top: 246, bottom: 296 };
    expect(ring({ area, busy: [block], at: 242, anchor: 240 }).top).toBe(298);
    // Sammelrunde Los 1.0.2-D (R14-AK-G2, L-78: until then 12 px at the press): the whole range, nothing of it under the window's edge jumps
    const r = ring({ area, busy: [block], at: 242, anchor: 240, seen: { top: 0, bottom: 260 } });
    expect(r).toMatchObject({ top: 240, height: 160, cell: true });
    // 4 px of a stretch in sight are enough to show it
    expect(ring({ area, busy: [block], at: 242, anchor: 240, seen: { top: 0, bottom: 302 } })).toMatchObject({ top: 298, cell: false });
    // a block tight at the edge leaves no stretch at all: the whole range too
    expect(ring({ area, busy: [{ top: 243, bottom: 296 }], at: 250, anchor: 240, seen: { top: 0, bottom: 260 } })).toMatchObject({ top: 240, height: 160, cell: true });
  });
  // Sammelrunde Los 1.0.2-D (R14-AK-G2, L-78: until then a ring of 12 px, a line under the element)
  it('a stretch lower than 12 px: the ring frames the whole cell – quiet along its elements, full where it is free, no lower edge left out', () => {
    // 844 across, Saturday's „Vormittag“: „Wocheneinkauf“ 6–64 of 74 px, 6 px free under it
    const r = ring({ width: 112.8, area: { top: 0, bottom: 74 }, busy: [{ top: 6, bottom: 64 }], at: 70 });
    expect(r).toMatchObject({ top: 0, height: 74, cell: true, openFoot: false, placeLines: 0 });
    expect(r.edges).toEqual([
      { top: 0, bottom: 6 },
      { top: 64, bottom: 74 },
    ]);
    // what is free holds a press in it (the view shows no tone there)
    expect(r.fills).toEqual([
      { top: 2, bottom: 4 },
      { top: 66, bottom: 72 },
    ]);
    // 12 px free: a ring of its own again
    expect(ring({ width: 112.8, area: { top: 0, bottom: 80 }, busy: [{ top: 6, bottom: 64 }], at: 72 })).toMatchObject({ top: 66, height: 12, cell: false });
    // an all-day row whose height is not known yet keeps the least ring
    expect(ring({ area: { top: 0, bottom: Number.POSITIVE_INFINITY }, busy: [{ top: 2, bottom: Number.POSITIVE_INFINITY }], at: 1, anchor: 0 })).toMatchObject({ height: SPOT_RING_MIN, cell: false });
  });
  it('the air above a list’s first block (6 px) is no stretch: the ring stands in the free one', () => {
    const r = ring({ area: { top: 100, bottom: 300 }, busy: [{ top: 106, bottom: 148 }], anchor: 100, at: 102 });
    expect(r.top).toBe(150);
  });
  it('an area without a free stretch: the whole cell, nothing filled, the full edge', () => {
    const r = ring({ area: { top: 0, bottom: 36 }, busy: [{ top: 0, bottom: 36 }], anchor: 0, at: 30 });
    expect(r).toMatchObject({ top: 0, height: 36, cell: true, fills: [], edges: [], placeLines: 0 });
  });
  it('R14-AK-B7: the lower edge is left out while it lies on an element, and stays at a free stretch', () => {
    const block = { top: 14 * 64, bottom: 15 * 64 };
    const before = ring({ place: words('13:45'), anchor: 14 * 64 - 16, slot: 64, busy: [block] });
    expect(before).toMatchObject({ openFoot: true, cell: false });
    // the element ends inside the ring: its foot is free again
    const short = { top: 14 * 64, bottom: 14 * 64 + 24 };
    expect(ring({ place: words('13:45'), anchor: 14 * 64 - 16, slot: 64, busy: [short] }).openFoot).toBe(false);
    // an element at the head only
    expect(ring({ place: words('13:00'), anchor: 832, slot: 64, busy: [{ top: 700, bottom: 837 }] }).openFoot).toBe(false);
    // nothing free under it: the full ring – a chosen place is never only two sides
    expect(ring({ place: words('14:00'), anchor: 14 * 64, slot: 64, busy: [{ top: 13 * 64, bottom: 16 * 64 }] }).openFoot).toBe(false);
    expect(ring({}).openFoot).toBe(false);
  });
  it('R14-AK-B6: a clock time stands in the middle of its strip (the ink of its digits, ± 0.5 px)', () => {
    // 15 min before a block: 16 px at 64 px per hour, 14 px at 56
    for (const perHour of [64, 56]) {
      const strip = perHour / 4;
      const r = ring({ place: words('13:45'), anchor: 14 * perHour - strip, slot: perHour, busy: [{ top: 14 * perHour, bottom: 15 * perHour }] });
      expect(r).toMatchObject({ placeLines: 1, placeSmall: true });
      const inkTop = r.placeTop + SPOT_SMALL.digitsFrom;
      const over = inkTop - SPOT_RING;
      const under = strip - (inkTop + SPOT_SMALL.digits);
      expect(Math.abs(over - under), `${perHour} px per hour: over ${over}, under ${under}`).toBeLessThanOrEqual(0.5);
      expect(Math.min(over, under)).toBeGreaterThanOrEqual(1);
    }
    // a word keeps its 12 px of ink: its descenders are drawn
    expect(words('14:00')[0].digits).toBe(true);
    expect(words('Nachmittag')[0].digits).toBe(false);
  });
  it('„Stunden“: exactly the default duration; over a block only the edge, the place in the free head', () => {
    const slot = 64;
    expect(ring({ place: words('14:00'), anchor: 14 * 64, slot })).toMatchObject({ top: 14 * 64, height: 64, placeLines: 1 });
    // 13:45 before a block from 14:00: 16 px free at the head (14 at 56 px per hour) – „13:45“ on the smaller line (R14-AK-G1)
    const block = { top: 14 * 64, bottom: 15 * 64 };
    const r = ring({ place: words('13:45'), anchor: 14 * 64 - 16, slot, busy: [block] });
    expect(r).toMatchObject({ top: 14 * 64 - 16, height: 64, placeLines: 1, placeSmall: true });
    expect(r.placeTop + 14, 'its line ends at the block').toBeLessThanOrEqual(16 + 0.5);
    expect(r.fills).toEqual([{ top: 14 * 64 - 16, bottom: 14 * 64 - SPOT_CLEAR }]);
    expect(ring({ place: words('13:45'), anchor: 14 * 56 - 14, slot: 56, busy: [{ top: 14 * 56, bottom: 15 * 56 }] })).toMatchObject({ placeLines: 1, placeSmall: true, placeTop: 1 });
    // 30 min free: the place stands in them
    expect(ring({ place: words('13:30'), anchor: 13.5 * 64, slot, busy: [block] })).toMatchObject({ placeLines: 1, placeSmall: false });
    // a block at the head, free below: the place stands under it
    expect(ring({ place: words('13:45'), anchor: 14 * 64 + 40, slot, busy: [block] })).toMatchObject({ placeLines: 1, placeTop: 24 + SPOT_CLEAR + SPOT_PAD });
  });
  it('R14-GL3-G1: one rule at every width – one line, else the words over the time without the dot, else the time', () => {
    // the ring's words are regular since r14-gl3 (CreateSpotPreview)
    const wordings = spotRingWordings('Neuer Eintrag', '13:45', 'Neuer Eintrag · 13:45', 'regular');
    expect(wordings.map((w) => w.wording)).toEqual(['oneLine', 'twoLines', 'time']);
    const places = wordings.map((w) => w.choice);
    const said = (r: { place: number }) => wordings[r.place]?.wording;
    // a free hour (no element): the iPad across (1180, 7 days, 156 px) and the desktop (1440, 161 px) say all in one line
    const hour = { anchor: 13.75 * 64, area: { top: 0, bottom: 24 * 64 }, slot: 64 };
    expect(said(spotRingFirst({ ...hour, width: 161 }, places))).toBe('oneLine');
    expect(spotRingFirst({ ...hour, width: 161 }, places).ring.placeLines).toBe(1);
    // the iPad upright (820, 107 px): all of it does not stand in one line – „Neuer Eintrag“ over „13:45“, two lines, no dot
    const upright = spotRingFirst({ ...hour, width: 107 }, places);
    expect(spotRing({ ...hour, width: 107, place: places[0].words }).placeLines, 'one line does not hold all').not.toBe(1);
    expect(said(upright)).toBe('twoLines');
    expect(upright.ring.placeLines).toBe(2);
    // the 15-min strip before a block in the same day (one line): the clock time, as before r14-gl3
    const block = { top: 14 * 64, bottom: 15 * 64 };
    const strip = { anchor: 14 * 64 - 16, area: { top: 0, bottom: 24 * 64 }, slot: 64, busy: [block] };
    const short = spotRingFirst({ ...strip, width: 107 }, places);
    expect(said(short)).toBe('time');
    expect(short.ring).toMatchObject({ placeLines: 1, placeSmall: true });
    expect(short.ring).toEqual(spotRing({ ...strip, width: 107, place: places[short.place].words }));
    // where one line holds all of it (1440, 161 px), the strip says all
    expect(said(spotRingFirst({ ...strip, width: 161 }, places))).toBe('oneLine');
    // the phone's week (49 px): the clock time, as before r14-gl3; narrower still nothing – the first one's ring without text
    expect(said(spotRingFirst({ ...strip, width: 49 }, places))).toBe('time');
    const none = spotRingFirst({ ...strip, width: 30 }, places);
    expect(none.place).toBe(-1);
    expect(none.ring).toEqual(spotRing({ ...strip, width: 30, place: places[0].words }));
    // without a time (a range, the all-day row): the words, as many lines as the ring holds
    expect(spotRingWordings('Neuer Eintrag', undefined, 'Neuer Eintrag', 'regular').map((w) => w.wording)).toEqual(['words']);
  });
  it('R14-GL3-G1: a word marked `line` begins a line of its own', () => {
    const two = [...spotWords('Neuer Eintrag', 'regular'), { ...spotWords('13:45', 'regular')[0], space: false, line: true }];
    expect(wrapLines(two, 400)).toBe(2);
    expect(wrapLines(spotWords('Neuer Eintrag 13:45', 'regular'), 400)).toBe(1);
  });
  it('a day too narrow for the place (the phone’s week, 49 px): the place only in the bar’s name', () => {
    expect(ring({ width: 49 })).toMatchObject({ height: 30, placeLines: 0 });
    // a clock time fits on the smaller line (32.4 of 33 px, R14-AK-G3)
    expect(ring({ width: 49, place: words('14:00') })).toMatchObject({ placeLines: 1, placeSmall: true });
    expect(ring({ width: 48, place: words('14:00') }).placeLines).toBe(0);
  });
  it('the free stretches keep 2 px from the elements and the area’s edges', () => {
    expect(spotFree({ top: 0, bottom: 100 }, [{ top: 20, bottom: 40 }])).toEqual([
      { top: 2, bottom: 18 },
      { top: 42, bottom: 98 },
    ]);
  });
  it('rangePlaceTop: the press in the middle of the place’s line, kept inside the range', () => {
    expect(rangePlaceTop(300, 200, 200, 40)).toBe(280);
    expect(rangePlaceTop(205, 200, 200, 40)).toBe(200);
    expect(rangePlaceTop(399, 200, 200, 40)).toBe(360);
    expect(rangePlaceTop(215, 200, 30, 40)).toBe(200);
  });
});

describe('spotBarSize – one size everywhere (E62)', () => {
  it('as wide as the ring, 156 to 240 px, mouse and touch alike; 59 px high with the mouse, 91 at the touch', () => {
    for (const w of [45, 98, 104, 110, 120, 134, 156]) expect(spotBarSize(w, w % 2 === 0, column('Arbeit')).width, `${w}`).toBe(SPOT_BAR.min);
    expect(spotBarSize(158.6, false, column('Arbeit'))).toEqual({ width: 158.6, height: 59, row: 28, pickRow: 28, pickPad: 3, pickLines: 1 });
    expect(spotBarSize(158.6, true, column('Arbeit'))).toEqual({ width: 158.6, height: 91, row: 44, pickRow: 44, pickPad: 4, pickLines: 1 });
    expect(spotBarSize(230, false, column('Arbeit')).width).toBe(230);
    expect(spotBarSize(1140, false, column('Arbeit')).width).toBe(SPOT_BAR.max);
  });
  it('the column’s name is never cut: its row grows with its lines (42 / 44 px for two, 60 / 62 for three)', () => {
    // 109 px for the name at 156; at 1440 (158.6) „Familie & Freunde“ stands on one line (R14-AK-B4: 59 high, was 73)
    expect(spotBarSize(158.6, false, column('Familie & Freunde'))).toMatchObject({ pickLines: 1, height: 59 });
    expect(spotBarSize(104, false, column('Familie & Freunde'))).toMatchObject({ pickLines: 2, pickRow: 42, height: 73 });
    expect(spotBarSize(104, true, column('Familie & Freunde'))).toMatchObject({ pickLines: 2, pickRow: 44, height: 91 });
    const three = column('Verein, Nachbarschaft und Garten Nord');
    expect(spotBarSize(104, false, three)).toMatchObject({ pickLines: 3, pickRow: 60, height: 91 });
    expect(spotBarSize(104, true, three)).toMatchObject({ pickLines: 3, pickRow: 62, height: 109 });
    expect(spotBarSize(240, false, column('Familie & Freunde')).pickLines).toBe(1);
  });
  it('R14-AL2-B8: the name breaks after „/“ before a letter – there only', () => {
    expect(breakAfterSlash('Interessen/Projekte', '|')).toBe('Interessen/|Projekte');
    expect(breakAfterSlash('A / B', '|')).toBe('A / B');
    expect(breakAfterSlash('24/7', '|')).toBe('24/7');
    expect(breakAfterSlash('Haus/', '|')).toBe('Haus/');
    const parts = column('Interessen/Projekte');
    expect(parts.map((w) => w.space)).toEqual([true, false]);
    // two lines in 108 px, and on one line where both fit – without a space between them
    expect(wrapLines(parts, 108)).toBe(2);
    expect(wrapLines(parts, parts[0].width + parts[1].width + 0.1)).toBe(1);
  });
});

describe('spotBarPlace – the side (E62)', () => {
  const room: SpotRect = { left: 8, top: 162, right: 1432, bottom: 892 };
  const at: SpotRect = { left: 600, right: 758.6, top: 400, bottom: 430 };
  const bar = { width: 158.6, height: 59 };
  const el = (top: number, bottom: number, left = 604, right = 752): SpotRect => ({ left, right, top, bottom });
  it('under, over, right, left: the first that covers nothing', () => {
    expect(spotBarPlace({ ring: at, bar, room, own: [] })).toEqual({ left: 600, top: 434, side: 'below', stage: 1 });
    expect(spotBarPlace({ ring: at, bar, room, own: [el(440, 470)] })).toEqual({ left: 600, top: 337, side: 'above', stage: 1 });
    expect(spotBarPlace({ ring: at, bar, room, own: [el(440, 470), el(350, 380)] })).toMatchObject({ left: 762.6, top: 400, side: 'right', stage: 1 });
    const right = el(390, 480, 770, 920);
    expect(spotBarPlace({ ring: at, bar, room, own: [el(440, 470), el(350, 380)], near: [right] })).toMatchObject({ left: 437.4, side: 'left', stage: 1 });
  });
  it('else none of its own day, then only whole ones there, then the least cut', () => {
    const near = [el(380, 500, 440, 590), el(380, 500, 770, 920), el(380, 500, 604, 752)];
    expect(spotBarPlace({ ring: at, bar, room, own: [], near })).toMatchObject({ side: 'below', stage: 2 });
    const day: SpotRect = { left: 8, right: 1432, top: 162, bottom: 892 };
    const wide: SpotRect = { ...at, left: 8, right: 1432 };
    expect(spotBarPlace({ ring: wide, bar, room: day, own: [el(436, 462, 12, 150), el(350, 600, 12, 150)] }).stage).toBe(4);
    expect(spotBarPlace({ ring: wide, bar, room: day, own: [el(440, 470, 12, 150), el(330, 390, 12, 150)] })).toMatchObject({ side: 'below', stage: 3 });
    expect(spotBarPlace({ ring: wide, bar, room: day, own: [el(480, 600, 12, 150), el(300, 345, 12, 150)] })).toMatchObject({ side: 'above', stage: 4 });
  });
  it('at the right edge only so far to the left that 8 px stay; beside, level with the ring, kept in the room', () => {
    expect(spotBarPlace({ ring: { ...at, left: 1330, right: 1428 }, bar: { width: 156, height: 59 }, room, own: [] })).toMatchObject({ left: 1276, side: 'below' });
    expect(spotBarPlace({ ring: { ...at, top: 862, bottom: 892 }, bar, room, own: [el(780, 855)] })).toMatchObject({ side: 'right', top: 833 });
  });
  it('R14-AK-B2: a ring down in the safe area – the bar right over it, its foot at the room’s, not beside it aslant', () => {
    // iPhone 390 with 34 px under the room: the ring 820–838, the room ends at 802
    const low: SpotRect = { left: 162, right: 272, top: 819.75, bottom: 838 };
    const phone: SpotRect = { left: 8, right: 382, top: 162, bottom: 802 };
    expect(spotBarPlace({ ring: low, bar: { width: 156, height: 91 }, room: phone, own: [] })).toEqual({ left: 162, top: 711, side: 'above', stage: 1 });
    // its top at the room's foot: no gap beyond the 4 px
    expect(spotBarPlace({ ring: { ...low, top: 800, bottom: 830 }, bar: { width: 156, height: 91 }, room: phone, own: [] })).toMatchObject({ top: 705, side: 'above' });
  });
  it('another column: the side and the edge at the ring stay, the other edge moves', () => {
    const high = { width: 158.6, height: 73 };
    expect(spotBarPlace({ ring: at, bar: high, room, own: [], keep: 'above' })).toEqual({ left: 600, top: 323, side: 'above', stage: 1 });
    // over a neighbour's element it stays; R14-AK-B4: one of its own day it would touch anew – it leaves, unless no side does better
    expect(spotBarPlace({ ring: at, bar: high, room, own: [], near: [el(500, 520, 700, 860)], keep: 'below' })).toMatchObject({ top: 434, side: 'below', stage: 2 });
    expect(spotBarPlace({ ring: at, bar: high, room, own: [el(500, 520)], keep: 'below' })).toMatchObject({ side: 'above', stage: 1 });
    const narrow: SpotRect = { ...room, left: 596, right: 762 };
    expect(spotBarPlace({ ring: at, bar: high, room: narrow, own: [el(500, 520), el(300, 330)], keep: 'above' })).toMatchObject({ side: 'above', stage: 4 });
    // a side that no longer fits the room is left
    expect(spotBarPlace({ ring: { ...at, top: 200, bottom: 230 }, bar: high, room, own: [], keep: 'above' }).side).toBe('below');
  });
  it('a room lower than the bar: as under the ring, kept in the room', () => {
    expect(spotBarPlace({ ring: { ...at, top: 170, bottom: 190 }, bar, room: { ...room, bottom: 210 }, own: [] })).toMatchObject({ top: 162, side: 'below' });
  });
});

// ── every format, every place ──

interface Format {
  name: string;
  w: number;
  h: number;
  touch: boolean;
  /** The foot of the day heads, the all-day row's foot. */
  top: number;
  bodyTop: number;
  x0: number;
  day: number;
  days: number;
  safe?: { left: number; right: number; bottom: number };
  /** No element of its own day may be touched (the week from 768 px, 844 across) / cut (the phone's three days). */
  must?: 'untouched' | 'uncut';
}

/** Ring widths 45, 98, 104, 110, 120, 134, 158.6, 230, 1140 (Auftrag AK, Abnahme (a)) in the windows they stand in. */
const FORMATS: readonly Format[] = [
  { name: '390 Woche', w: 390, h: 844, touch: true, top: 162, bodyTop: 260, x0: 45, day: 49, days: 7 },
  { name: '844 quer', w: 844, h: 390, touch: true, top: 89, bodyTop: 125, x0: 91, day: 102, days: 7, safe: { left: 47, right: 47, bottom: 21 }, must: 'untouched' },
  { name: '820t', w: 820, h: 1180, touch: true, top: 170, bodyTop: 284, x0: 44, day: 108, days: 7, must: 'untouched' },
  { name: '390', w: 390, h: 844, touch: true, top: 162, bodyTop: 260, x0: 45, day: 114, days: 3, must: 'uncut' },
  { name: '1180t', w: 1180, h: 820, touch: true, top: 170, bodyTop: 238, x0: 292, day: 124, days: 7, must: 'untouched' },
  { name: '1024', w: 1024, h: 768, touch: false, top: 162, bodyTop: 230, x0: 36, day: 138, days: 7, must: 'untouched' },
  { name: '1440', w: 1440, h: 900, touch: false, top: 162, bodyTop: 230, x0: 284, day: 162.6, days: 7, must: 'untouched' },
  { name: '1920', w: 1920, h: 1080, touch: false, top: 162, bodyTop: 230, x0: 284, day: 234, days: 7, must: 'untouched' },
  { name: '1440 Tag', w: 1440, h: 900, touch: false, top: 162, bodyTop: 230, x0: 284, day: 1144, days: 1 },
];

/** One press: the day, the area, its elements (window px, top and bottom) and what the ring stands in. */
interface Scene {
  name: string;
  /** The day (from the left; default a middle one). */
  dayIndex?: number;
  area: SpotSpan;
  /** Window px; also those outside the area. */
  els: readonly (readonly [number, number])[];
  at: number;
  slot?: number;
}

/** The nine places in a format: „Vormittag“ from the body's top, 170 px (74 at 844 across), „Nachmittag“ under it. */
function scenesOf(f: Format): Scene[] {
  const low = f.h < 500;
  const b = f.bodyTop + 4;
  const end = b + (low ? 74 : 170);
  const el = low ? 58 : 42;
  const morning: [number, number] = [b + 6, b + 6 + el];
  const allDay: SpotSpan = { top: f.top, bottom: f.bodyTop };
  const full: [number, number] = low ? [f.top + 5, f.bodyTop - 5] : [f.top + 4, f.top + 4 + (f.bodyTop - f.top > 90 ? 58 : 26)];
  const body: SpotSpan = { top: f.bodyTop - 400, bottom: f.bodyTop - 400 + 24 * 64 };
  const block = f.bodyTop + (low ? 110 : 200);
  return [
    { name: 'Bereich frei', area: { top: end + 4, bottom: end + (low ? 70 : 170) }, els: [morning], at: end + 40 },
    { name: 'Bereich mit Block', area: { top: b, bottom: end }, els: [morning], at: end - 4 },
    { name: 'Ganztägig leer', area: allDay, els: [morning], at: f.bodyTop },
    { name: 'Ganztägig belegt', area: allDay, els: [full, morning], at: f.bodyTop },
    { name: 'Stunden 15 min vor einem Block', area: body, els: [full, [block, block + 64]], at: block - 16, slot: 64 },
    { name: 'letzter Tag', dayIndex: f.days - 1, area: { top: end + 4, bottom: end + (low ? 70 : 170) }, els: [full], at: end + 30 },
    { name: 'unterer Rand', area: { top: f.h - 90, bottom: f.h - 8 }, els: [morning], at: f.h - 20 },
    { name: 'freies Stück 5 px', area: { top: b, bottom: b + 6 + el + 9 }, els: [morning], at: b + 6 + el + 6 },
    { name: 'Ring halb unter dem Fensterrand', area: body, els: [full], at: f.h - 32, slot: 64 },
  ];
}

describe('every ring width and place (E62, Abnahme (a))', () => {
  const counted: string[] = [];
  for (const f of FORMATS) {
    it(`${f.name}, Ring ${f.day - 2 * SPOT_SIDE} px: fills no element, the bar whole in the room${f.must ? (f.must === 'untouched' ? ', no element of its day touched' : ', none cut') : ''}`, () => {
      for (const s of scenesOf(f)) {
        const day = s.dayIndex ?? Math.floor((f.days - 1) / 2);
        const left = f.x0 + day * f.day;
        const own: SpotRect[] = s.els.map(([top, bottom]) => ({ left: left + 4, right: left + f.day - 4, top, bottom }));
        // the neighbours hold a block at the same height, so the bar's first stage is not always free
        const near: SpotRect[] = [-1, 1].filter((d) => day + d >= 0 && day + d < f.days).map((d) => ({ left: left + d * f.day + 4, right: left + (d + 1) * f.day - 4, top: s.at + 60, bottom: s.at + 102 }));
        const r = spotRing({ width: f.day, place: words(s.slot ? '14:00' : 'Nachmittag'), anchor: s.slot ? s.at : rangePlaceTop(s.at, s.area.top, s.area.bottom - s.area.top, spotLineHeight()), at: s.at, area: s.area, busy: own, slot: s.slot });
        for (const fill of r.fills) for (const e of own) expect(overlaps(fill, e), `${f.name} ${s.name}: Fläche über einem Element`).toBe(false);
        if (s.slot) expect(r.height, `${s.name}: Standarddauer`).toBe(s.slot);
        else expect(r.top >= s.area.top && r.top + r.height <= s.area.bottom, `${s.name}: im Bereich`).toBe(true);
        const allDay = s.area.bottom === f.bodyTop;
        const room: SpotRect = { left: (f.safe?.left ?? 0) + 8, right: f.w - (f.safe?.right ?? 0) - 8, top: f.top, bottom: f.h - (f.safe?.bottom ?? 0) - 8 };
        const seen: SpotRect = { left: left + SPOT_SIDE, right: left + f.day - SPOT_SIDE, top: Math.max(r.top, allDay ? f.top : f.bodyTop), bottom: Math.min(r.top + r.height, allDay ? f.bodyTop : f.h) };
        const size = spotBarSize(f.day - 2 * SPOT_SIDE, f.touch, column('Arbeit'));
        const p = spotBarPlace({ ring: seen, bar: size, room, own, near });
        const box: SpotRect = { left: p.left, top: p.top, right: p.left + size.width, bottom: p.top + size.height };
        const where = `${f.name} ${s.name} (${p.side}, Stufe ${p.stage})`;
        expect(box.left >= room.left - 0.5 && box.right <= room.right + 0.5 && box.top >= room.top - 0.5 && box.bottom <= room.bottom + 0.5, `${where}: im Raum`).toBe(true);
        expect(crosses(box, seen), `${where}: nicht auf dem Ring`).toBe(false);
        const touched = own.filter((e) => crosses(box, e));
        if (f.must === 'untouched') expect(touched, `${where}: kein Element des eigenen Tags berührt`).toEqual([]);
        if (f.must === 'uncut') expect(p.stage, `${where}: kein Element halb gedeckt`).toBeLessThan(4);
        if (p.stage >= 3) counted.push(where);
      }
    });
  }
  it('the cases of stage 3 and 4 (named in the proof r14-ak, „Zahlen“)', () => {
    // the phone's middle day of three: no room beside it, the block right under the row is covered whole
    expect(counted).toEqual(['390 Ganztägig leer (below, Stufe 3)', '390 Ganztägig belegt (below, Stufe 3)']);
  });
});
