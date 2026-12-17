// The size pills of a pinboard card (r14-pw, Auftrag runde14-1.0.2-teil-c Paket PW, E27; N214
//): the pill's place on its edge (pillPlace: in the middle, beside the free middle where a
// connection begins or ends, left out below 10 px), the sides with a connection (edgeSidesOf from facingSides), which card has the
// bottom pill (hasHeightPill) and the bands to pull (gripBands, the free middle left to the arrow). Nachbesserung: the right band
// over the corner square (R14-PW-B3) and up to an item card's circle (bandInnerMax, R14-PW-B1).

import { describe, expect, it } from 'vitest';

import { ESTIMATE } from '../../src/core/canvas/autoSize';
import { ARROW_BOTTOM, ARROW_RIGHT, bandInnerMax, CARD_CORNER, freeMiddle, GRIP_BAND, GRIP_LEAST, GRIP_PILL, gripBands, gripInset, hasHeightPill, onCardControls, pillPlace, pixelSnap, RING_MIDDLE, sizeChanged, TOOLBAR_EDGE, TOOLBAR_GAP, TOOLBAR_GAP_LEAST, TOOLBAR_IMAGE_WEIGHT, toolbarClamp, toolbarRoom, toolbarSide, writeBandInset } from '../../src/core/canvas/cardTap';
import { edgeSidesOf, SIDE_BOTTOM, SIDE_LEFT, SIDE_RIGHT, SIDE_TOP } from '../../src/core/canvas/edges';
import type { Rect } from '../../src/core/canvas/geometry';
import { CARD_CHECKBOX_RIGHT } from '../../src/core/layout/cardCheckbox';

/** RADIUS.card of the theme (world units): the ring's arc at the corner – the straight part ends `corner × zoom` before each end. */
const CORNER = 8;
const L = GRIP_PILL.long;

describe('pillPlace (E27, requirement 1)', () => {
  it('the form of before GK4: 6 thick, 24 long, 28 at the touch, 32 under the mouse; on the ring’s middle line (2 px out)', () => {
    expect([GRIP_PILL.thick, GRIP_PILL.long, GRIP_PILL.longTouch, GRIP_PILL.hover]).toEqual([6, 24, 28, 32]);
    expect([GRIP_PILL.free, GRIP_PILL.gap, GRIP_PILL.least]).toEqual([16, 4, 10]);
    expect(RING_MIDDLE).toBe(2);
  });

  it('1 · without a connection: in the middle of the edge', () => {
    expect(pillPlace(100, 1, CORNER, false, L)).toEqual({ start: 38, length: 24, room: 32 });
    expect(pillPlace(240, 1, CORNER, false, L)).toMatchObject({ start: 108, length: 24 });
  });

  it('2 · a connection ends at the right edge: beside the free middle (± 16), 4 px after it towards the corner, cut at the arc', () => {
    // „Wer fährt mit?“ of the mock-up: 93 high at 100 % – from 66.5 to the straight part's end 85
    const p = pillPlace(93, 1, CORNER, true, L);
    expect(p.start).toBe(93 / 2 + 16 + 4);
    expect(p.length).toBeCloseTo(85 - 66.5, 5);
    expect(p.start - 93 / 2).toBeGreaterThanOrEqual(GRIP_PILL.free + GRIP_PILL.gap);
    // a high card: the whole 24 beside the middle
    expect(pillPlace(300, 1, CORNER, true, L)).toEqual({ start: 170, length: 24, room: 122 });
  });

  it('3 · a connection begins at the bottom edge: the bottom pill beside its middle (towards the bottom-right corner)', () => {
    expect(pillPlace(240, 1, CORNER, true, L)).toEqual({ start: 140, length: 24, room: 92 });
  });

  it('4 · two connections (right and bottom): both pills beside', () => {
    const a: Rect = { x: 0, y: 0, width: 240, height: 120 };
    const rects: Record<string, Rect> = { a, right: { x: 500, y: 0, width: 200, height: 100 }, below: { x: 0, y: 400, width: 200, height: 100 } };
    const sides = edgeSidesOf(
      [
        { fromCardId: 'right', toCardId: 'a' },
        { fromCardId: 'a', toCardId: 'below' },
      ],
      (id) => rects[id],
    ).get('a')!;
    expect(sides & ARROW_RIGHT).toBe(ARROW_RIGHT);
    expect(sides & ARROW_BOTTOM).toBe(ARROW_BOTTOM);
    expect(pillPlace(120, 1, CORNER, (sides & ARROW_RIGHT) !== 0, L)).toMatchObject({ start: 80, length: 24 });
    expect(pillPlace(240, 1, CORNER, (sides & ARROW_BOTTOM) !== 0, L)).toMatchObject({ start: 140, length: 24 });
  });

  it('5 · a short edge with a connection: under 10 px of room the pill is left out (the band stays)', () => {
    // a note of one line (48) at 84 % (iPad across): 40.3 px, its middle 20.2 – the pill would begin at 40.2, past the arc
    const short = pillPlace(48 * 0.84, 0.84, CORNER, true, GRIP_PILL.longTouch);
    expect(short).toMatchObject({ length: 0, room: 0 });
    expect(short.start).toBeCloseTo(40.16, 5);
    // an item card of 58 at 100 %: 1 px of room → left out; 70: 7 px → left out; 80: 12 px → shown shortened
    expect(pillPlace(58, 1, CORNER, true, L).length).toBe(0);
    expect(pillPlace(70, 1, CORNER, true, L).length).toBe(0);
    expect(pillPlace(80, 1, CORNER, true, L).length).toBeCloseTo(12, 5);
  });

  it('6 · zoom 0.84: the pill keeps its screen size, the arc shrinks with the zoom', () => {
    const middle = pillPlace(240 * 0.84, 0.84, CORNER, false, GRIP_PILL.longTouch);
    expect(middle.start).toBeCloseTo(100.8 - 14, 5);
    expect(middle.length).toBeCloseTo(28, 5);
    expect(middle.room, 'the mouse’s 32 in the middle').toBe(32);
    const beside = pillPlace(300 * 0.84, 0.84, CORNER, true, GRIP_PILL.longTouch);
    expect(beside.start).toBeCloseTo(126 + 20, 5);
    expect(beside.length).toBeCloseTo(28, 5);
  });

  // r14-gl6 (Grund E27, N237, N378): the bottom
  // pill stays while the card is written – before (r13-u3) none while written; writing no longer enters the rule
  it('7 · an item card without a fixed height has no bottom pill; with one it has; a note and a document always, also while written', () => {
    expect([hasHeightPill('item', false), hasHeightPill('item', true)]).toEqual([false, true]);
    expect([hasHeightPill('note', false), hasHeightPill('document', false)]).toEqual([true, true]);
    expect([hasHeightPill('note', true), hasHeightPill('document', true)]).toEqual([true, true]);
    expect(hasHeightPill.length, 'no „writing“ parameter any more').toBe(2);
  });

  it('8 · an image card: the width pill only (its height follows the picture) – a fixed height brings the bottom one', () => {
    expect(hasHeightPill('image', false)).toBe(false);
    expect(hasHeightPill('image', true)).toBe(true);
    expect(pillPlace(240, 1, CORNER, false, L)).toMatchObject({ start: 108, length: 24 });
  });

  it('9 · a tiny edge without a connection: the pill whole in the middle, as before GK4 (only beside the middle is it cut)', () => {
    expect(pillPlace(30, 1, CORNER, false, L)).toEqual({ start: 3, length: 24, room: 32 });
    // a note of one line at 25 %: 12 px – the pill stands over the edge's ends as before GK4
    expect(pillPlace(48 * 0.25, 0.25, CORNER, false, L)).toEqual({ start: -6, length: 24, room: 32 });
  });
});

describe('edgeSidesOf (E27: the sides with a connection, facingSides)', () => {
  const rects: Record<string, Rect> = {
    a: { x: 0, y: 0, width: 200, height: 100 },
    right: { x: 400, y: 0, width: 200, height: 100 },
    below: { x: 0, y: 300, width: 200, height: 100 },
    near: { x: 205, y: 0, width: 200, height: 100 },
  };
  const of = (id: string) => rects[id];

  it('both ends get their side; direction does not matter', () => {
    const s = edgeSidesOf([{ fromCardId: 'a', toCardId: 'right' }], of);
    expect(s.get('a')).toBe(1 << SIDE_RIGHT);
    expect(s.get('right')).toBe(1 << SIDE_LEFT);
    const t = edgeSidesOf([{ fromCardId: 'below', toCardId: 'a' }], of);
    expect(t.get('a')).toBe(1 << SIDE_BOTTOM);
    expect(t.get('below')).toBe(1 << SIDE_TOP);
    expect(ARROW_RIGHT).toBe(1 << SIDE_RIGHT);
    expect(ARROW_BOTTOM).toBe(1 << SIDE_BOTTOM);
  });

  it('a connection drawn as nothing (cards closer than 12), to itself or to a card not drawn gives none', () => {
    expect(edgeSidesOf([{ fromCardId: 'a', toCardId: 'near' }], of).size).toBe(0);
    expect(edgeSidesOf([{ fromCardId: 'a', toCardId: 'a' }], of).size).toBe(0);
    expect(edgeSidesOf([{ fromCardId: 'a', toCardId: 'gone' }], of).size).toBe(0);
  });

  it('the sides follow the places (a neighbour moved below: right → bottom)', () => {
    const moved: Record<string, Rect> = { ...rects, right: { x: 0, y: 400, width: 200, height: 100 } };
    expect(edgeSidesOf([{ fromCardId: 'right', toCardId: 'a' }], (id) => moved[id]).get('a')).toBe(1 << SIDE_BOTTOM);
  });
});

const NONE = Number.POSITIVE_INFINITY;

describe('gripBands (E27, requirement 2): the whole edge, the free middle of a side with a connection left to the arrow', () => {
  // R14-PW-B3 (L-78; überholt: „the right band ends where the bottom one begins“): the right band runs on over the square below the
  // bottom-right corner, the bottom band ends before it as before
  // R14-PW-B6 (L-78; überholt: „without a bottom grip the same“): without a bottom band the right one ends at the card's bottom edge
  it('a mouse’s 12 px, 6 inside; the right band over the corner square, the bottom one before it; without a bottom grip to the edge', () => {
    const g = gripBands(200, 100, GRIP_BAND.mouse, true, 0, NONE);
    expect([g.insetR, g.insetB]).toEqual([6, 6]);
    expect(g.right).toEqual({ a: 106, bFrom: 106, bTo: 106 });
    expect(g.bottom).toEqual({ a: 194, bFrom: 194, bTo: 194 });
    expect(gripBands(200, 100, GRIP_BAND.mouse, false, 0, NONE).right.a).toBe(100);
    expect(gripBands(200, 100, GRIP_BAND.mouse, false, 0, NONE).bottom).toEqual({ a: 0, bFrom: 0, bTo: 0 });
  });

  it('R14-PW-G3: at the touch the free middle gives way where the pill would be short or left out – „Wer fährt mit?“ at 820t', () => {
    // RADIUS.card of the theme (tokens.ts cannot load here: it imports react-native) – the same 8 as CORNER above
    expect(CARD_CORNER).toBe(CORNER);
    expect([GRIP_PILL.freeTouchLeast, GRIP_PILL.touchShown]).toEqual([8, 16]);
    // the note of the mock-up's scene, 82.5 world units high, at 80 %: 66 px – before ± 16 left 6.6 px, under 10, no pill
    const edge = 82.5 * 0.8;
    const arc = CARD_CORNER * 0.8;
    expect(pillPlace(edge, 0.8, CARD_CORNER, true, GRIP_PILL.longTouch).length).toBe(0);
    const free = freeMiddle(edge, arc, true);
    expect(free).toBe(GRIP_PILL.freeTouchLeast);
    const p = pillPlace(edge, 0.8, CARD_CORNER, true, GRIP_PILL.longTouch, free);
    expect(p.length).toBeGreaterThanOrEqual(14);
    expect(p.start).toBeCloseTo(edge / 2 + 8 + GRIP_PILL.gap, 5);
    // the band's second piece begins where the pill may: the pill lies on it
    const g = gripBands(240 * 0.8, edge, GRIP_BAND.touch, true, ARROW_RIGHT, NONE, arc);
    expect(g.right.bFrom).toBeLessThanOrEqual(p.start);
    // a long edge keeps ± 16, the mouse always
    expect(freeMiddle(120, arc, true)).toBe(GRIP_PILL.free);
    expect(freeMiddle(edge, arc, false)).toBe(GRIP_PILL.free);
    // in between it gives way just so far that 16 px of pill stand
    const mid = freeMiddle(80, arc, true);
    expect(mid).toBeGreaterThan(8);
    expect(mid).toBeLessThan(16);
    expect(pillPlace(80, 0.8, CARD_CORNER, true, GRIP_PILL.longTouch, mid).length).toBeCloseTo(GRIP_PILL.touchShown, 5);
  });

  it('R14-PW-G2: pixelSnap moves a line to the nearest whole device pixel', () => {
    expect(pixelSnap(609.5, 1)).toBe(0.5);
    expect(pixelSnap(612.25, 1)).toBe(-0.25);
    expect(pixelSnap(612.25, 2)).toBe(0.25);
    expect(pixelSnap(612.5, 2)).toBe(0);
    expect(pixelSnap(100, 1.25)).toBeCloseTo(0, 9);
    expect(pixelSnap(100.3, 0)).toBeCloseTo(-0.3, 9);
  });

  it('R14-PW-B6: a short item card without a bottom band at the touch: the right band 44 long, at most 1 px below the card', () => {
    // 1180 × 820 (84 %): it-4-col-1-0 of the start seed, 43.7 px high – before the band reached to 76 px (33 below the card)
    const h = 52 * 0.84;
    const g = gripBands(220 * 0.84, h, GRIP_BAND.touch, false, 0, bandInnerMax(true, 0.84));
    expect(g.right.a).toBe(GRIP_BAND.touch);
    expect(g.right.a - h).toBeLessThanOrEqual(1);
    // a higher card: the band ends at its bottom edge
    expect(gripBands(220 * 0.84, 120 * 0.84, GRIP_BAND.touch, false, 0, NONE).right.a).toBeCloseTo(120 * 0.84, 5);
    // with a connection at the right the piece after the free middle ends there too
    expect(gripBands(220 * 0.84, 120 * 0.84, GRIP_BAND.touch, false, ARROW_RIGHT, NONE).right.bTo).toBeCloseTo(120 * 0.84, 5);
  });

  it('a connection at the right: two pieces, the middle ± 16 free; at the bottom likewise', () => {
    expect(gripBands(200, 100, GRIP_BAND.mouse, true, ARROW_RIGHT, NONE).right).toEqual({ a: 34, bFrom: 66, bTo: 106 });
    expect(gripBands(200, 100, GRIP_BAND.mouse, true, ARROW_BOTTOM, NONE).bottom).toEqual({ a: 84, bFrom: 116, bTo: 194 });
    // touch 44 at 84 % on a note of one line (40.3 px high): 10 px inside (a quarter); the piece after the free middle runs on over
    // the corner square (before R14-PW-B3 it was empty). Sammelrunde Los 1.0.2-C (R14-PW-G3, L-78; überholt: a 4.16, bFrom 36.16):
    // at the touch the free middle gives way to ± 8 on so short an edge (freeMiddle)
    const t = gripBands(240 * 0.84, 48 * 0.84, GRIP_BAND.touch, true, ARROW_RIGHT, NONE, CARD_CORNER * 0.84);
    expect(t.insetB).toBeCloseTo(10.08, 5);
    expect(t.right.a).toBeCloseTo(48 * 0.84 / 2 - GRIP_PILL.freeTouchLeast, 5);
    expect(t.right.bFrom).toBeCloseTo(48 * 0.84 / 2 + GRIP_PILL.freeTouchLeast, 5);
    expect(t.right.bTo).toBeCloseTo(48 * 0.84 - 10.08 + 44, 5);
  });

  it('R14-PW-B3: at the touch the right band of a note of one line is at least 44 long along its edge (820 and 1180 touch)', () => {
    // 820 × 1180 (80 %): a note 240 × 48 → 192 × 38.4 – before 28.8 long, now 72.8; 1180 × 820 (84 %): 40.3 → 74.2
    for (const z of [0.8, 0.84, 0.6, 0.25]) {
      const g = gripBands(240 * z, 48 * z, GRIP_BAND.touch, true, 0, NONE);
      expect(g.right.a, `zoom ${z}`).toBeGreaterThanOrEqual(GRIP_BAND.touch);
      expect(g.right.a).toBeCloseTo(48 * z - gripInset(GRIP_BAND.touch, 48 * z) + GRIP_BAND.touch, 5);
      // the bottom band still ends where the corner square begins
      expect(g.bottom.a).toBeCloseTo(240 * z - g.insetR, 5);
    }
  });

  it('R14-PW-B1: an item card’s right band reaches into the card only up to its drawn circle (17 world units in), 44 wide all the same', () => {
    expect(CARD_CHECKBOX_RIGHT).toBe(17);
    expect(bandInnerMax(false, 0.84)).toBe(NONE);
    expect(bandInnerMax(true, 0.84)).toBeCloseTo(14.28, 5);
    // 1180 × 820 (84 %): an item card 220 × 52 → 184.8 × 43.7; the band 14.3 inside (before 22, over the circle's right half) and
    // 29.7 outside – the pill's middle (2 out) lies in it, the circle (14.3 to 31.1 in) does not
    const g = gripBands(220 * 0.84, 52 * 0.84, GRIP_BAND.touch, false, 0, bandInnerMax(true, 0.84));
    expect(g.insetR).toBeCloseTo(14.28, 5);
    expect(gripBands(220 * 0.84, 52 * 0.84, GRIP_BAND.touch, false, 0, NONE).insetR).toBe(22);
    // with a mouse at 100 % the band (6 in) never reaches the circle (17 in): unchanged
    expect(gripBands(220, 52, GRIP_BAND.mouse, false, 0, bandInnerMax(true, 1)).insetR).toBe(6);
    // the bottom band of an item card with a fixed height keeps its inset (it lies below the checkbox)
    expect(gripBands(220 * 0.84, 120 * 0.84, GRIP_BAND.touch, true, 0, bandInnerMax(true, 0.84)).insetB).toBe(22);
  });
});

describe('r14-gl6 (G-E16, PW-8): the bands while a card is written at the touch, the least way, a pull without a net change', () => {
  it('writeBandInset: at the touch while written the card’s padding × zoom, else no bound', () => {
    expect(ESTIMATE.padding).toBe(12);
    expect([writeBandInset(true, true, 0.5), writeBandInset(true, true, 1), writeBandInset(true, true, 2)]).toEqual([6, 12, 24]);
    expect([writeBandInset(false, true, 1), writeBandInset(true, false, 1)]).toEqual([NONE, NONE]);
  });

  it('the bands reach at most the padding × zoom into a written card at the touch, never deeper than before (zoom 0.5, 1, 2)', () => {
    for (const [z, inset] of [
      [0.5, 6],
      [1, 12],
      [2, 22],
    ] as const) {
      const g = gripBands(240 * z, 100 * z, GRIP_BAND.touch, true, 0, NONE, CORNER * z, writeBandInset(true, true, z));
      expect([g.insetR, g.insetB], `zoom ${z}`).toEqual([inset, inset]);
      const before = gripBands(240 * z, 100 * z, GRIP_BAND.touch, true, 0, NONE, CORNER * z);
      expect(g.insetB).toBeLessThanOrEqual(before.insetB);
      // shortened inside, never further out (R13-U3-B11: a neighbour's near edge beside the written note stays the neighbour's)
      expect([g.thickR - g.insetR, g.thickB - g.insetB], `zoom ${z}: as far out as before`).toEqual([before.thickR - before.insetR, before.thickB - before.insetB]);
      expect(g.right.a, `zoom ${z}: the right band ends below where it did`).toBe(before.right.a);
    }
    // not written: as before – the whole band thick
    const rest = gripBands(240, 100, GRIP_BAND.touch, true, 0, NONE, CORNER);
    expect([rest.insetB, rest.thickR, rest.thickB]).toEqual([22, 44, 44]);
  });

  it('onCardControls: a press 25 px beside a written note at the touch is not its band (it reaches out 22 px, as not written)', () => {
    const r: Rect = { x: 0, y: 0, width: 240, height: 100 };
    const c = { band: GRIP_BAND.touch, heightGrip: true, arrows: 0, circle: false, menu: 0, chip: 0, writing: true };
    expect(onCardControls(240 + 20, 50, r, 1, c)).toBe(true);
    expect(onCardControls(240 + 25, 50, r, 1, c)).toBe(false);
    expect(onCardControls(120, 100 + 25, r, 1, c)).toBe(false);
  });

  it('onCardControls: a press 15 px inside the bottom edge of a written note at the touch is the card’s, not the band’s', () => {
    const r: Rect = { x: 0, y: 0, width: 240, height: 100 };
    const c = { band: GRIP_BAND.touch, heightGrip: true, arrows: 0, circle: false, menu: 0, chip: 0 };
    expect(onCardControls(120, 85, r, 1, c)).toBe(true);
    expect(onCardControls(120, 85, r, 1, { ...c, writing: true })).toBe(false);
    expect(onCardControls(120, 95, r, 1, { ...c, writing: true })).toBe(true);
  });

  it('GRIP_LEAST: a pull starts after 5 px with the mouse (beyond the 4 px of a click, GP4), 8 px at the touch; the reset double tap takes up to 10 px', () => {
    expect([GRIP_LEAST.mouse, GRIP_LEAST.touch, GRIP_LEAST.resetSlop]).toEqual([5, 8, 10]);
    // the jiggle of the Gebrauchsprobe (2,1), (3,−1), (1,2) and Windows' click slop of 4 px on one axis never reach the mouse's least way
    for (const [dx, dy] of [[2, 1], [3, -1], [1, 2], [4, 0], [0, 4], [3, 3]]) expect(Math.hypot(dx, dy)).toBeLessThan(GRIP_LEAST.mouse);
  });

  it('toolbarClamp (Teil L, PW-13; Nachbesserung): at least 6 px below the area’s top, its right end 6 px before the area’s right edge', () => {
    expect(TOOLBAR_EDGE).toBe(6);
    // room above the card: it stays
    expect(toolbarClamp({ left: 300, top: 40, width: 280, areaWidth: 1440 })).toEqual({ dx: 0, dy: 0 });
    // the card at the area's top (its toolbar 46 px above): docked 6 below the top
    expect(toolbarClamp({ left: 300, top: -46, width: 280, areaWidth: 1440 })).toEqual({ dx: 0, dy: 52 });
    // at the right edge: left so its right end is at 1440 − 6
    expect(toolbarClamp({ left: 1300, top: 40, width: 280, areaWidth: 1440 }).dx).toBe(1440 - 6 - 280 - 1300);
    // left of the area: back to its left edge
    expect(toolbarClamp({ left: -30, top: 40, width: 280, areaWidth: 1440 }).dx).toBe(30);
    // no area known (a face outside the pinboard): it stays
    expect(toolbarClamp({ left: -30, top: -46, width: 280, areaWidth: 0 })).toEqual({ dx: 0, dy: 0 });
  });

  it('toolbarSide (R14-GL6-B11): a toolbar wider than the card takes the side where it covers less of its neighbours', () => {
    // the note of Z3 at 820t (318..558, top 328) with the touch's toolbar (390 × 48, gap 8)
    const note = { x: 318, y: 328, width: 240, height: 100 };
    const doc = { x: 607, y: 80, width: 300, height: 450, weight: 1 };
    const image = { x: -40, y: 80, width: 310, height: 238, weight: TOOLBAR_IMAGE_WEIGHT };
    // the document on the right only: right end at the card's right edge (it would cover 101 px of the document's text)
    expect(toolbarSide(note, 390, 48, 8, [doc])).toBe('right');
    // with the image on the left as well: about as much of each – the image's edge costs half, the toolbar goes over it
    expect(toolbarSide(note, 390, 48, 8, [doc, image])).toBe('right');
    // two texts covered alike (101 px each): it stays left (a tie)
    expect(toolbarSide(note, 390, 48, 8, [doc, { ...image, weight: 1, x: -41, height: 260 }])).toBe('left');
    // a toolbar no wider than the card, or nothing beside it: left as before
    expect(toolbarSide({ ...note, width: 400 }, 390, 48, 8, [doc])).toBe('left');
    expect(toolbarSide(note, 390, 48, 8, [])).toBe('left');
    // a neighbour outside the toolbar's band (below the card's top) does not count
    expect(toolbarSide(note, 390, 48, 8, [{ ...doc, y: 330 }])).toBe('left');
  });

  it('toolbarClamp (R14-GL6-G4): never below the card – a card near the area’s top keeps it docked at the top, however high it is', () => {
    const at = (cardTop: number, h: number) => toolbarClamp({ left: 40, top: cardTop - TOOLBAR_GAP - h, width: 400, areaWidth: 1180 });
    // the touch's toolbar (52 high) above a card 38 px below the area's top: docked 6 below the top, not under the card's bottom
    expect(at(38, 52).dy).toBe(TOOLBAR_EDGE - (38 - TOOLBAR_GAP - 52));
    // room above the card: it stays where it is
    expect(at(120, 52).dy).toBe(0);
  });

  it('toolbarRoom (R14-GL6-G1, G2): the toolbar at the area’s edge and 6 to 8 px above the card – the mouse’s fits a card at 48', () => {
    expect([TOOLBAR_GAP, TOOLBAR_GAP_LEAST]).toEqual([8, 6]);
    // the mouse's toolbar (36): a card 48 px below the area's top (the pinboard opened at 100 %) keeps it above, 6 from the card
    expect(toolbarRoom(36)).toBe(48);
    const top = 48 - TOOLBAR_GAP - 36;
    expect(48 - (top + toolbarClamp({ left: 0, top, width: 300, areaWidth: 1180 }).dy + 36)).toBe(TOOLBAR_GAP_LEAST);
    // the touch's (52): 64 – a card at 48 needs the camera to make 16 px of room (cameraWithToolbarRoom)
    expect(toolbarRoom(52)).toBe(64);
  });

  it('sizeChanged: the same grid width and less than 2 world px of height is no change (PW-7)', () => {
    expect(sizeChanged(240, 100, 243, 100)).toBe(false);
    expect(sizeChanged(240, 100, 240, 101.5)).toBe(false);
    expect(sizeChanged(240, 100, 252, 100)).toBe(true);
    expect(sizeChanged(240, 100, 240, 102)).toBe(true);
    expect(sizeChanged(240, 100, 240, 98)).toBe(true);
  });

  it('sizeChanged with the least way (GP4, GP-21): a release less than it away on both axes is a click, not a pull', () => {
    // the mouse at 100 %: a jiggle of (4, 4) crossed the 5 px on the diagonal, the release 2 px below the press – nothing written
    expect(sizeChanged(240, 48, 240, 50, GRIP_LEAST.mouse)).toBe(false);
    expect(sizeChanged(240, 48, 240, 52, GRIP_LEAST.mouse)).toBe(false);
    // 5 px and more is a pull
    expect(sizeChanged(240, 48, 240, 53, GRIP_LEAST.mouse)).toBe(true);
    // at 200 % the same 4 screen px are 2 world px: still a click
    expect(sizeChanged(240, 48, 240, 50, GRIP_LEAST.mouse / 2)).toBe(false);
    // the width: a pull of 16 world px to the next grid widths writes, 4 does not
    expect(sizeChanged(240, 48, 256, 48, GRIP_LEAST.mouse)).toBe(true);
    expect(sizeChanged(240, 48, 244, 48, GRIP_LEAST.mouse)).toBe(false);
  });
});
