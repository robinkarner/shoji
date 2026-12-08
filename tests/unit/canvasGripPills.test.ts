// The size pills of a pinboard card (r14-pw, Auftrag runde14-1.0.2-teil-c Paket PW, E27; Robin N214 „Diese schönen
// Verzugssymbole, jeweils rechts und unten“): the pill's place on its edge (pillPlace: in the middle, beside the free middle where a
// connection begins or ends, left out below 10 px), the sides with a connection (edgeSidesOf from facingSides), which card has the
// bottom pill (hasHeightPill) and the bands to pull (gripBands, the free middle left to the arrow). Nachbesserung: the right band
// over the corner square (R14-PW-B3) and up to an item card's circle (bandInnerMax, R14-PW-B1).

import { describe, expect, it } from 'vitest';

import { ARROW_BOTTOM, ARROW_RIGHT, bandInnerMax, CARD_CORNER, freeMiddle, GRIP_BAND, GRIP_PILL, gripBands, gripInset, hasHeightPill, pillPlace, pixelSnap, RING_MIDDLE } from '../../src/core/canvas/cardTap';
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

  it('7 · an item card without a fixed height has no bottom pill; with one it has; a note and a document always; none while written', () => {
    expect([hasHeightPill('item', false, false), hasHeightPill('item', true, false)]).toEqual([false, true]);
    expect([hasHeightPill('note', false, false), hasHeightPill('document', false, false)]).toEqual([true, true]);
    expect([hasHeightPill('note', false, true), hasHeightPill('document', true, true)]).toEqual([false, false]);
  });

  it('8 · an image card: the width pill only (its height follows the picture) – a fixed height brings the bottom one', () => {
    expect(hasHeightPill('image', false, false)).toBe(false);
    expect(hasHeightPill('image', true, false)).toBe(true);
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
