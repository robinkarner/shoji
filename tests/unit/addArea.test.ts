// r14-al1 (E47; N283, N224 zu Frage 6): the chosen free area of the board – its key, the compartment a tap hits, and the place
// of the two buttons, which must hit and show in every cell, a flat one too (core/layout/addArea.ts).

import { describe, expect, it } from 'vitest';

import { ADD_BUTTON_FACE, addAreaKey, addFieldBox, AREA_RING, areaInCell, areaSlotId, freeAreaSection, parseAreaKey } from '@/core/layout/addArea';
import { ADD_FIELD_H, CELL_FOOTER_ADD, CELL_FOOTER_ADD_TOUCH, CELL_PADDING } from '@/core/layout/cellColumns';
import { deleteZoneRect } from '@/core/layout/geometry';

/** The week's line at a row's foot (WeekRow WEEK_JOINT_PX, r14-wt). */
const WEEK_JOINT = 2;

describe('addAreaKey, areaInCell, areaSlotId', () => {
  it('names a cell as its key and a compartment below it', () => {
    expect(addAreaKey('2026-W48', 'sp-sport')).toBe('2026-W48/sp-sport');
    expect(addAreaKey('2026-W48', 'sp-arbeit', 'mi')).toBe('2026-W48/sp-arbeit/mi');
  });
  it('lies in its own cell only – never in a cell whose key it merely starts with', () => {
    expect(areaInCell('2026-W48/a', '2026-W48/a')).toBe(true);
    expect(areaInCell('2026-W48/a/s1', '2026-W48/a')).toBe(true);
    expect(areaInCell('2026-W48/ab', '2026-W48/a')).toBe(false);
    expect(areaInCell('2026-W48/b', '2026-W48/a')).toBe(false);
    expect(areaInCell('', '2026-W48/a')).toBe(false);
    expect(areaInCell('2026-W48/a', '')).toBe(false);
  });
  it('gives the compartment of a chosen area in its cell, none for the cell itself or elsewhere', () => {
    expect(areaSlotId('2026-W48/a/s1', '2026-W48/a')).toBe('s1');
    expect(areaSlotId('2026-W48/a', '2026-W48/a')).toBeUndefined();
    expect(areaSlotId('2026-W48/b/s1', '2026-W48/a')).toBeUndefined();
  });
  // r14-gl9 (GL9 requirement 1): a character typed at the chosen area creates at its place
  it('reads the place back from a key: week, column, compartment; nothing from an empty or broken key', () => {
    expect(parseAreaKey(addAreaKey('2026-W48', 'sp-sport'))).toEqual({ week: '2026-W48', columnId: 'sp-sport' });
    expect(parseAreaKey(addAreaKey('2026-W48', 'sp-arbeit', 'mi'))).toEqual({ week: '2026-W48', columnId: 'sp-arbeit', slotId: 'mi' });
    expect(parseAreaKey('')).toBeUndefined();
    expect(parseAreaKey('2026-W48')).toBeUndefined();
    expect(parseAreaKey('2026-W48/')).toBeUndefined();
    expect(parseAreaKey('2026-W48/a/')).toBeUndefined();
    expect(parseAreaKey('/a')).toBeUndefined();
  });
});

describe('freeAreaSection', () => {
  const ys = [8, 60, 84];
  const hs = [48, 20, 20];
  it('a tap in a frame (its narrow row too, edges included) chooses that compartment', () => {
    expect(freeAreaSection(8, ys, hs)).toBe(0);
    expect(freeAreaSection(56, ys, hs)).toBe(0);
    expect(freeAreaSection(70, ys, hs)).toBe(1);
    expect(freeAreaSection(104, ys, hs)).toBe(2);
  });
  it('anywhere else – above, between, below the frames – the cell itself', () => {
    expect(freeAreaSection(4, ys, hs)).toBe(-1);
    expect(freeAreaSection(58, ys, hs)).toBe(-1);
    expect(freeAreaSection(140, ys, hs)).toBe(-1);
    expect(freeAreaSection(10, [], [])).toBe(-1);
  });
});

// Anforderung 1 (E47 „Die Trefferfläche ist die ganze freie Fläche … auch in einer flachen Zelle (mindestens 44 px hoch am Touch,
// ohne die Zeile zu erhöhen: die Trefferfläche darf in die Lücke reichen)“): in a row's tallest cell only the foot is free – the
// room under its last card is the foot zone the board lays out (CELL_FOOTER_ADD[_TOUCH]) plus the cell's padding
describe('addFieldBox in a flat cell (the row’s tallest)', () => {
  for (const touch of [false, true]) {
    const name = touch ? 'touch' : 'mouse';
    const room = (touch ? CELL_FOOTER_ADD_TOUCH : CELL_FOOTER_ADD) + CELL_PADDING;
    const box = addFieldBox(touch);
    const boxTop = box.bottom + box.hitH;
    const faceTop = box.bottom + box.faceBottom + box.faceH;
    it(`${name}: the target is the buttons' height (28 with the mouse, 44 at the touch) and reaches at most into the gap below`, () => {
      expect(box.hitH).toBe(touch ? 44 : ADD_BUTTON_FACE.mouse);
      expect(box.hitH).toBeGreaterThanOrEqual(touch ? 44 : 28);
      expect(box.bottom).toBeGreaterThanOrEqual(-1);
    });
    it(`${name}: neither target nor face covers the last card above`, () => {
      expect(boxTop).toBeLessThanOrEqual(room);
      expect(faceTop).toBeLessThanOrEqual(room - 2);
    });
    it(`${name}: the face stays above the chosen area's ring and the week's line, with air`, () => {
      const ringInner = WEEK_JOINT + AREA_RING.inset + AREA_RING.width;
      expect(box.bottom + box.faceBottom).toBeGreaterThanOrEqual(ringInner + 2);
    });
    it(`${name}: the drag's delete zone stays where its hit test is (geometry deleteZoneRect)`, () => {
      const cell = { x: 0, y: 0, w: 200, h: 120 };
      const zone = deleteZoneRect(cell, touch ? 44 : ADD_FIELD_H);
      // the strip ADD_FIELD_H with its foot CELL_PADDING above the row's foot, inside the box
      const stripFoot = cell.h - (box.bottom + box.stripBottom);
      expect(stripFoot).toBe(cell.h - CELL_PADDING);
      expect(zone.y + zone.h - (touch ? (44 - ADD_FIELD_H) / 2 : 0)).toBe(stripFoot);
    });
  }
});
