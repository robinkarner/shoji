// Pinboard: camera moves, the delete zone's hit, choosing cards and the keys (r12c/p17b requirements 2, 4, 6, 7, 9 „Vitest
// (Hilfslinien-Auswahl, Tastenbefehle, Treffer der Löschfläche)“). Property tests with fast-check, a fixed seed.

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { cameraBesidePanel, cameraShowing, coveredByPanel, nextZoomStep, PANEL_GAP, type PanelSpan, SHOW_MARGIN, zoomAboutCentre, zoomLabel, ZOOM_STEPS } from '../../src/core/canvas/camera';
import { deleteZoneRect, inDeleteZone } from '../../src/core/canvas/deleteZone';
import { type Camera, ZOOM_MAX, ZOOM_MIN } from '../../src/core/canvas/geometry';
import { CARD_MAX_HEIGHT, CARD_SIZES } from '../../src/core/canvas/autoSize';
import { arrowDelta, cardAccessibleName, cardsInRect, MARQUEE_NOTE_MIN_PX, marqueeTouches, noteFromMarquee, pickGuides, readingOrder, rectBetween, selectionAnnouncement, stepInOrder, toggledSelection } from '../../src/core/canvas/selection';
import type { SnapGuide } from '../../src/core/canvas/snapping';
import { canvasKeyboardCommand, emitCanvasCommand, subscribeCanvasCommands } from '../../src/ui/canvas/canvasCommands';

const opts = (n = 300) => ({ numRuns: n, seed: 20261023 });
const coord = fc.double({ min: -20_000, max: 20_000, noNaN: true, noDefaultInfinity: true });
const zoom = fc.double({ min: ZOOM_MIN, max: ZOOM_MAX, noNaN: true, noDefaultInfinity: true });
const size = { width: 1200, height: 800 };
const key = (k: string, more: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...more });

describe('camera moves (requirement 2 „Kamerafahrten“, requirement 6 „Kamera und Leiste“)', () => {
  it('the zoom menu zooms about the centre of the view: the world point in the middle stays', () => {
    fc.assert(
      fc.property(fc.record({ x: coord, y: coord, zoom }), zoom, (cam: Camera, z) => {
        const next = zoomAboutCentre(cam, size, z);
        const before = { x: cam.x + size.width / 2 / cam.zoom, y: cam.y + size.height / 2 / cam.zoom };
        const after = { x: next.x + size.width / 2 / next.zoom, y: next.y + size.height / 2 / next.zoom };
        expect(Math.abs(before.x - after.x)).toBeLessThan(1e-6 * Math.max(1, Math.abs(before.x)));
        expect(Math.abs(before.y - after.y)).toBeLessThan(1e-6 * Math.max(1, Math.abs(before.y)));
      }),
      opts(),
    );
  });

  it('+ and − walk the ladder; between two steps the nearer one in that direction; the ends stay', () => {
    expect(nextZoomStep(1, 1)).toBe(1.25);
    expect(nextZoomStep(1, -1)).toBe(0.8);
    expect(nextZoomStep(0.86, 1)).toBe(1);
    expect(nextZoomStep(0.86, -1)).toBe(0.8);
    expect(nextZoomStep(4, 1)).toBe(4);
    expect(nextZoomStep(0.25, -1)).toBe(0.25);
    // in then out returns to a step
    for (const s of ZOOM_STEPS.slice(1, -1)) expect(nextZoomStep(nextZoomStep(s, 1), -1)).toBe(s);
    expect(zoomLabel(0.862)).toBe('86 %');
    expect(zoomLabel(1)).toBe('100 %');
  });

  it('showing a card: the least move, the card then lies inside the view with the margin; in view already: the same camera', () => {
    const cam = { x: 0, y: 0, zoom: 1 };
    expect(cameraShowing(cam, size, { x: 100, y: 100, width: 200, height: 100 })).toBe(cam);
    fc.assert(
      fc.property(fc.record({ x: coord, y: coord, zoom }), coord, coord, (c: Camera, x, y) => {
        const rect = { x, y, width: 240, height: 120 };
        const next = cameraShowing(c, size, rect);
        const m = SHOW_MARGIN / next.zoom;
        const viewW = size.width / next.zoom;
        const viewH = size.height / next.zoom;
        expect(next.zoom).toBe(c.zoom);
        if (rect.width + 2 * m < viewW) {
          expect(rect.x - m).toBeGreaterThanOrEqual(next.x - 1e-6);
          expect(rect.x + rect.width + m).toBeLessThanOrEqual(next.x + viewW + 1e-6);
        }
        if (rect.height + 2 * m < viewH) {
          expect(rect.y - m).toBeGreaterThanOrEqual(next.y - 1e-6);
          expect(rect.y + rect.height + m).toBeLessThanOrEqual(next.y + viewH + 1e-6);
        }
        // idempotent: shown once, shown again moves nothing
        expect(cameraShowing(next, size, rect)).toBe(next);
      }),
      opts(),
    );
  });

  it('a panel on the left (17b, unchanged): only when more than half is covered; then 24 px right of it, zoom and y unchanged', () => {
    const cam = { x: 0, y: 0, zoom: 1 };
    const panel = { edge: 'left', inner: 320 } as const;
    // 100 of 240 px covered: stays
    expect(coveredByPanel(cam, { x: 220, y: 0, width: 240, height: 80 }, panel)).toBeCloseTo(100 / 240, 9);
    expect(cameraBesidePanel(cam, { x: 220, y: 0, width: 240, height: 80 }, panel)).toBeUndefined();
    // 200 of 240 covered: moves
    const next = cameraBesidePanel(cam, { x: 120, y: 40, width: 240, height: 80 }, panel)!;
    expect(next.zoom).toBe(1);
    expect(next.y).toBe(0);
    expect((120 - next.x) * next.zoom).toBe(panel.inner + PANEL_GAP);
    // a card partly left of the area counts as covered there
    expect(coveredByPanel(cam, { x: -200, y: 0, width: 240, height: 80 }, panel)).toBe(1);
    // at 50 % the gap stays 24 screen px
    const half = { x: 0, y: 0, zoom: 0.5 };
    const n2 = cameraBesidePanel(half, { x: 100, y: 0, width: 240, height: 80 }, panel)!;
    expect((100 - n2.x) * 0.5).toBeCloseTo(panel.inner + PANEL_GAP, 9);
    expect(cameraBesidePanel(cam, { x: 0, y: 0, width: 240, height: 80 }, { edge: 'left', inner: 0 }), 'no panel: nothing').toBeUndefined();
    expect(cameraBesidePanel(cam, { x: 0, y: 0, width: 240, height: 80 }, undefined), 'no panel: nothing').toBeUndefined();
  });

  // Nachbesserung r14-sl1 (R14-SL1-G3): the open panel takes a new stage – the card beside the narrow one (384, card at 408) is 72 px
  // under the wide one (480): with `least` 0 any part under it moves the camera, the card wholly beside it again
  it('a new stage of the open panel (least 0): any covered part moves; a card wholly beside stays', () => {
    const cam = { x: 0, y: 0, zoom: 1 };
    const card = { x: 408, y: 0, width: 300, height: 120 };
    const wide = { edge: 'left', inner: 480 } as const;
    expect(coveredByPanel(cam, card, wide)).toBeCloseTo(72 / 300, 9);
    expect(cameraBesidePanel(cam, card, wide), 'the default half: stays').toBeUndefined();
    const next = cameraBesidePanel(cam, card, wide, PANEL_GAP, 0)!;
    expect((card.x - next.x) * next.zoom, 'its left edge 24 px right of the wide panel').toBe(480 + PANEL_GAP);
    expect(next.y).toBe(0);
    expect(cameraBesidePanel(cam, card, { edge: 'left', inner: 384 }, PANEL_GAP, 0), 'beside the narrow one: nothing').toBeUndefined();
    // on the right: 1440 with the wide panel from 960, a card ending at 1032
    const right = cameraBesidePanel(cam, { x: 732, y: 0, width: 300, height: 120 }, { edge: 'right', inner: 960 }, PANEL_GAP, 0)!;
    expect((732 + 300 - right.x) * right.zoom).toBe(960 - PANEL_GAP);
  });
});

// r13-g7 (G7-E2, Robin N083 V389 „element seitenmenü … bitte rechts“, N095 V408): the pinboard's panel on the right – a surface
// 1440 px wide with the panel's 346 px (inspectorWidthFor at 1440) from x 1094; at the iPad's 1180 its 320 px from 860.
describe('camera beside a panel on the right (r13-g7, G7-E2)', () => {
  const at1440 = { edge: 'right', inner: 1440 - 346 } as const;
  const at1180 = { edge: 'right', inner: 1180 - 320 } as const;
  /** The card's edges on the screen (surface px) under `camera`. */
  const screen = (camera: Camera, r: { x: number; width: number }) => ({ left: (r.x - camera.x) * camera.zoom, right: (r.x + r.width - camera.x) * camera.zoom });

  // [case, camera, card (world), panel, covered share, where it ends: right edge 24 px left of the panel | left edge 24 px from the left | stays]
  const cases: [string, Camera, { x: number; y: number; width: number; height: number }, PanelSpan, number, 'right' | 'left' | 'stays'][] = [
    ['exactly half covered: stays', { x: 0, y: 0, zoom: 1 }, { x: 974, y: 40, width: 240, height: 80 }, at1440, 0.5, 'stays'],
    ['less than half covered: stays', { x: 0, y: 0, zoom: 1 }, { x: 900, y: 40, width: 240, height: 80 }, at1440, 46 / 240, 'stays'],
    ['more than half covered: right edge 24 px left of the panel', { x: 0, y: 0, zoom: 1 }, { x: 1000, y: 40, width: 240, height: 80 }, at1440, 146 / 240, 'right'],
    ['fully covered: right edge 24 px left of the panel', { x: 0, y: 0, zoom: 1 }, { x: 1150, y: 40, width: 240, height: 80 }, at1440, 1, 'right'],
    ['partly beyond the surface on the right: counts as covered there', { x: 0, y: 0, zoom: 1 }, { x: 1380, y: 40, width: 240, height: 80 }, at1440, 1, 'right'],
    ['a part beyond the left edge is not under the panel: stays', { x: 0, y: 0, zoom: 1 }, { x: -200, y: 40, width: 240, height: 80 }, at1440, 0, 'stays'],
    ['zoom 0.67: the gap stays 24 screen px', { x: 100, y: 50, zoom: 0.67 }, { x: 1800, y: 300, width: 360, height: 200 }, at1440, 1, 'right'],
    ['zoom 1.5: the gap stays 24 screen px', { x: 300, y: -20, zoom: 1.5 }, { x: 1050, y: 10, width: 240, height: 80 }, at1440, 1, 'right'],
    ['iPad 1180: a document more than half under the panel', { x: 0, y: 0, zoom: 0.8 }, { x: 900, y: 0, width: 360, height: 160 }, at1180, 148 / 288, 'right'],
    ['a wide card (wider than the room left of the panel less 2 × 24): its left edge 24 px from the left', { x: 0, y: 0, zoom: 1 }, { x: 600, y: 0, width: 900, height: 300 }, at1180, (1500 - 860) / 900, 'left'],
    ['a wide card at zoom 1.5: its left edge 24 px from the left', { x: 0, y: 0, zoom: 1.5 }, { x: 600, y: 0, width: 720, height: 120 }, at1440, (1980 - 1094) / 1080, 'left'],
    ['just narrow enough (room less 2 × 24 exactly): right edge 24 px left of the panel = left edge 24 px from the left', { x: 0, y: 0, zoom: 1 }, { x: 700, y: 0, width: 1046, height: 120 }, at1440, (1746 - 1094) / 1046, 'right'],
  ];

  for (const [name, cam, rect, panel, share, ends] of cases) {
    it(name, () => {
      expect(coveredByPanel(cam, rect, panel)).toBeCloseTo(share, 9);
      const next = cameraBesidePanel(cam, rect, panel);
      if (ends === 'stays') {
        expect(next).toBeUndefined();
        return;
      }
      expect(next).toBeDefined();
      expect(next!.zoom, 'the same zoom').toBe(cam.zoom);
      expect(next!.y, 'nothing moves vertically').toBe(cam.y);
      const s = screen(next!, rect);
      if (ends === 'right') {
        expect(s.right).toBeCloseTo(panel.inner - PANEL_GAP, 9);
        expect(coveredByPanel(next!, rect, panel), 'nothing of it under the panel').toBe(0);
      } else expect(s.left).toBeCloseTo(PANEL_GAP, 9);
    });
  }

  it('freeing is stable: a freed card asks for no second move; a card that fits never ends under the panel or off the left edge', () => {
    fc.assert(
      fc.property(coord, coord, zoom, fc.double({ min: 0, max: 2400, noNaN: true }), fc.integer({ min: 160, max: 960 }), fc.integer({ min: 500, max: 1400 }), (cx, wx, z, sx, w, inner) => {
        const cam = { x: cx, y: 0, zoom: z };
        // a card whose left edge lies at screen x `sx` – mostly towards the panel, at every zoom
        const rect = { x: cx + sx / z, y: wx, width: w, height: 80 };
        const panel = { edge: 'right', inner } as const;
        const next = cameraBesidePanel(cam, rect, panel);
        if (!next) {
          expect(coveredByPanel(cam, rect, panel)).toBeLessThanOrEqual(0.5);
          return;
        }
        const s = screen(next, rect);
        if (w * z <= inner - 2 * PANEL_GAP) {
          expect(s.right).toBeCloseTo(inner - PANEL_GAP, 6);
          expect(s.left).toBeGreaterThanOrEqual(PANEL_GAP - 1e-6);
          expect(cameraBesidePanel(next, rect, panel), 'freed once').toBeUndefined();
        } else expect(s.left).toBeCloseTo(PANEL_GAP, 6);
      }),
      opts(),
    );
  });

  it('no panel, or no room beside it: nothing', () => {
    const cam = { x: 0, y: 0, zoom: 1 };
    const rect = { x: 1200, y: 0, width: 240, height: 80 };
    expect(cameraBesidePanel(cam, rect, undefined)).toBeUndefined();
    expect(cameraBesidePanel(cam, rect, { edge: 'right', inner: 0 })).toBeUndefined();
    expect(cameraBesidePanel(cam, rect, { edge: 'right', inner: -20 })).toBeUndefined();
  });
});

describe('delete zone (requirement 4: „der Treffer ist eine Kernfunktion“)', () => {
  it('the hit agrees with the rectangle the surface draws, edges included', () => {
    fc.assert(
      fc.property(fc.integer({ min: 120, max: 2400 }), fc.integer({ min: 200, max: 1600 }), fc.double({ min: -50, max: 2500, noNaN: true }), fc.double({ min: -50, max: 1700, noNaN: true }), (w, h, x, y) => {
        const r = deleteZoneRect({ width: w, height: h });
        const inside = x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
        expect(inDeleteZone({ x, y }, w, h)).toBe(inside);
      }),
      opts(500),
    );
  });

  it('at most 360 wide, 56 high, 24 above the bottom, centred; no surface no zone', () => {
    expect(deleteZoneRect({ width: 1200, height: 800 })).toEqual({ x: 420, y: 720, width: 360, height: 56 });
    expect(deleteZoneRect({ width: 300, height: 800 }).width).toBe(268);
    expect(inDeleteZone({ x: 600, y: 740 }, 1200, 800)).toBe(true);
    expect(inDeleteZone({ x: 600, y: 700 }, 1200, 800)).toBe(false);
    expect(inDeleteZone({ x: 10, y: 10 }, 0, 0)).toBe(false);
  });
});

describe('choosing cards (requirements 6 to 8)', () => {
  const cards = [
    { id: 'a', x: 0, y: 0, width: 100, height: 50 },
    { id: 'b', x: 200, y: 0, width: 100, height: 50 },
    { id: 'c', x: 0, y: 200, width: 100, height: 50 },
    { id: 'd', x: 400, y: 400, width: 100, height: 50 },
  ];

  it('a marquee takes the cards it touches, whichever way it was drawn', () => {
    expect(cardsInRect(cards, rectBetween({ x: 250, y: 220 }, { x: 50, y: 25 }))).toEqual(['a', 'b', 'c']);
    expect(cardsInRect(cards, rectBetween({ x: 150, y: 100 }, { x: 160, y: 120 }))).toEqual([]);
    expect(cardsInRect(cards, rectBetween({ x: 10, y: 10 }, { x: 10, y: 10 }))).toEqual([]);
  });

  it('r13-pw1 (PW1-E4): the preview’s touch test follows cardsInRect – touching is enough, an edge alone or a point touches nothing', () => {
    expect(marqueeTouches(cards, 250, 220, 50, 25)).toBe(true);
    expect(marqueeTouches(cards, 150, 100, 160, 120)).toBe(false);
    expect(marqueeTouches(cards, 10, 10, 10, 10)).toBe(false);
    expect(marqueeTouches(cards, 100, 60, 200, 190), 'only the edges of a, b and c').toBe(false);
    expect(marqueeTouches([], 0, 0, 500, 500)).toBe(false);
    const c = fc.double({ min: -100, max: 600, noNaN: true, noDefaultInfinity: true });
    fc.assert(
      fc.property(c, c, c, c, (x0, y0, x1, y1) => {
        expect(marqueeTouches(cards, x0, y0, x1, y1)).toBe(cardsInRect(cards, rectBetween({ x: x0, y: y0 }, { x: x1, y: y1 })).length > 0);
      }),
      opts(),
    );
  });

  it('r13-pw1 (PW1-E2, PW1-E3): an empty marquee becomes a note of its size – rounded, at least 160 × 48, at most the write limit (640 of today) wide, from its top-left corner', () => {
    // r14-pw (E28 (2)): the write limit comes in – here the note's limit of today (640)
    const NOTE = CARD_SIZES.note.maxWidth;
    // 300 × 200 px at 100 %, 50 % and 200 % (the least width), whichever way it was drawn
    expect(noteFromMarquee(100, 50, 400, 250, 1, NOTE)).toEqual({ x: 100, y: 50, width: 300, height: 200 });
    expect(noteFromMarquee(400, 250, 100, 50, 1, NOTE)).toEqual({ x: 100, y: 50, width: 300, height: 200 });
    expect(noteFromMarquee(0, 0, 600, 400, 0.5, NOTE)).toEqual({ x: 0, y: 0, width: 600, height: 400 });
    expect(noteFromMarquee(10, 10, 160, 110, 2, NOTE)).toEqual({ x: 10, y: 10, width: 160, height: 100 });
    // too wide and too low: 640 and 48 from the corner; very high: the largest fixed height
    expect(noteFromMarquee(0, 0, 900, 30, 1, NOTE)).toEqual({ x: 0, y: 0, width: 640, height: 48 });
    expect(noteFromMarquee(0, 0, 300, 9000, 1, NOTE)?.height).toBe(CARD_MAX_HEIGHT);
    // under 24 screen px (world × zoom) either way: nothing – at 24 the least size
    expect(MARQUEE_NOTE_MIN_PX).toBe(24);
    expect(noteFromMarquee(0, 0, 20, 20, 1, NOTE)).toBeUndefined();
    expect(noteFromMarquee(0, 0, 23.9, 300, 1, NOTE)).toBeUndefined();
    expect(noteFromMarquee(0, 0, 300, 23.9, 1, NOTE)).toBeUndefined();
    expect(noteFromMarquee(0, 0, 40, 40, 0.5, NOTE), '20 px on the screen').toBeUndefined();
    expect(noteFromMarquee(0, 0, 24, 24, 1, NOTE)).toEqual({ x: 0, y: 0, width: 160, height: 48 });
    expect(noteFromMarquee(0, 0, 12, 12, 2, NOTE)).toEqual({ x: 0, y: 0, width: 160, height: 48 });
    // corner and size each rounded (never onto the 8-px grid), never -0
    expect(noteFromMarquee(-0.4, 10.6, 299.7, 210.4, 1, NOTE)).toEqual({ x: 0, y: 11, width: 300, height: 200 });
    expect(Object.is(noteFromMarquee(-0.4, 0, 300, 200, 1, NOTE)!.x, 0)).toBe(true);
    expect(noteFromMarquee(101, 43, 401, 243, 1, NOTE)).toEqual({ x: 101, y: 43, width: 300, height: 200 });
    // in general: whole world units within the note's limits, the corner the marquee's (± 0.5)
    const z = fc.double({ min: 0.25, max: 4, noNaN: true, noDefaultInfinity: true });
    fc.assert(
      fc.property(coord, coord, coord, coord, z, (x0, y0, x1, y1, zoom) => {
        const note = noteFromMarquee(x0, y0, x1, y1, zoom, NOTE);
        const small = Math.abs(x1 - x0) * zoom < 24 || Math.abs(y1 - y0) * zoom < 24;
        expect(note === undefined).toBe(small);
        if (!note) return;
        for (const v of [note.x, note.y, note.width, note.height]) expect(Number.isInteger(v)).toBe(true);
        expect(note.width).toBeGreaterThanOrEqual(CARD_SIZES.note.minWidth);
        expect(note.width).toBeLessThanOrEqual(CARD_SIZES.note.maxWidth);
        expect(note.height).toBeGreaterThanOrEqual(CARD_SIZES.note.minHeight);
        expect(note.height).toBeLessThanOrEqual(CARD_MAX_HEIGHT);
        expect(Math.abs(note.x - Math.min(x0, x1))).toBeLessThanOrEqual(0.5);
        expect(Math.abs(note.y - Math.min(y0, y1))).toBeLessThanOrEqual(0.5);
      }),
      opts(),
    );
  });

  it('reading order: y, then x; Tab walks it and leaves at the ends', () => {
    const order = readingOrder([cards[3], cards[2], cards[1], cards[0]]);
    expect(order).toEqual(['a', 'b', 'c', 'd']);
    expect(stepInOrder(order, undefined, 1)).toBe('a');
    expect(stepInOrder(order, undefined, -1)).toBe('d');
    expect(stepInOrder(order, 'b', 1)).toBe('c');
    expect(stepInOrder(order, 'b', -1)).toBe('a');
    expect(stepInOrder(order, 'd', 1)).toBeUndefined();
    expect(stepInOrder(order, 'a', -1)).toBeUndefined();
    expect(stepInOrder([], undefined, 1)).toBeUndefined();
  });

  it('Shift and „Auswählen“ add or take out', () => {
    expect(toggledSelection(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggledSelection(['a', 'b'], 'a')).toEqual(['b']);
  });

  it('arrows move by 8, with Shift by 64', () => {
    expect(arrowDelta('ArrowLeft', false)).toEqual({ x: -8, y: 0 });
    expect(arrowDelta('ArrowDown', true)).toEqual({ x: 0, y: 64 });
    expect(arrowDelta('a', false)).toBeUndefined();
  });

  it('guide lines: the first caught guide per axis', () => {
    const g = (axis: 'x' | 'y', at: number): SnapGuide => ({ axis, at, from: 0, to: 10, kind: 'edge' });
    expect(pickGuides([])).toEqual({ v: undefined, h: undefined });
    expect(pickGuides([g('y', 5), g('x', 1), g('x', 2), g('y', 6)])).toEqual({ v: g('x', 1), h: g('y', 5) });
    expect(pickGuides([g('x', 3)])).toEqual({ v: g('x', 3), h: undefined });
  });

  it('names: the card and the live line', () => {
    expect(cardAccessibleName('note', 'Einkauf')).toBe('Notiz: Einkauf');
    expect(cardAccessibleName('document', 'Plan')).toBe('Dokument: Plan');
    expect(cardAccessibleName('item', 'Zahnarzt', 'KW 43')).toBe('Element: Zahnarzt, KW 43');
    expect(cardAccessibleName('item', undefined)).toBe('Element: Ziel gelöscht');
    expect(selectionAnnouncement('note', 'Einkauf', 2, 12)).toBe('Notiz „Einkauf“ ausgewählt, 3 von 12');
    expect(selectionAnnouncement('note', 'Einkauf', 0, 12, 3)).toBe('3 Karten ausgewählt');
    expect(selectionAnnouncement(undefined, undefined, -1, 0, 0)).toBe('Keine Karte ausgewählt');
  });
});

describe('keys (requirement 7, canvasCommands.ts)', () => {
  it('maps the pinboard keys', () => {
    expect(canvasKeyboardCommand(key('n'))).toEqual({ kind: 'newNote' });
    expect(canvasKeyboardCommand(key('N', { shiftKey: true }))).toBeUndefined();
    expect(canvasKeyboardCommand(key('+'))).toEqual({ kind: 'zoom', dir: 1 });
    expect(canvasKeyboardCommand(key('+', { shiftKey: true }))).toEqual({ kind: 'zoom', dir: 1 });
    expect(canvasKeyboardCommand(key('-'))).toEqual({ kind: 'zoom', dir: -1 });
    expect(canvasKeyboardCommand(key('0'))).toEqual({ kind: 'zoom100' });
    expect(canvasKeyboardCommand(key('1'))).toEqual({ kind: 'fit' });
    expect(canvasKeyboardCommand(key('Delete'))).toEqual({ kind: 'remove' });
    expect(canvasKeyboardCommand(key('Backspace'))).toEqual({ kind: 'remove' });
    expect(canvasKeyboardCommand(key('ArrowRight'))).toEqual({ kind: 'nudge', delta: { x: 8, y: 0 } });
    expect(canvasKeyboardCommand(key('ArrowUp', { shiftKey: true }))).toEqual({ kind: 'nudge', delta: { x: 0, y: -64 } });
    expect(canvasKeyboardCommand(key('a', { ctrlKey: true }))).toEqual({ kind: 'selectAll' });
    expect(canvasKeyboardCommand(key('a', { metaKey: true }))).toEqual({ kind: 'selectAll' });
    expect(canvasKeyboardCommand(key('d', { ctrlKey: true }))).toEqual({ kind: 'duplicate' });
    expect(canvasKeyboardCommand(key('c', { ctrlKey: true }))).toEqual({ kind: 'copy' });
    expect(canvasKeyboardCommand(key('v', { ctrlKey: true })), 'paste comes as the paste event').toBeUndefined();
    // r13-gk4 (SPEZ §6.4): P switches the tool „Pfeil“, V goes back to „Auswählen“ – with Shift neither
    expect(canvasKeyboardCommand(key('p'))).toEqual({ kind: 'arrowTool' });
    expect(canvasKeyboardCommand(key('P'))).toEqual({ kind: 'arrowTool' });
    expect(canvasKeyboardCommand(key('v'))).toEqual({ kind: 'selectTool' });
    expect(canvasKeyboardCommand(key('P', { shiftKey: true }))).toBeUndefined();
    expect(canvasKeyboardCommand(key('z', { ctrlKey: true })), 'undo stays global').toBeUndefined();
    expect(canvasKeyboardCommand(key('Enter'))).toEqual({ kind: 'open' });
    expect(canvasKeyboardCommand(key('F10', { shiftKey: true }))).toEqual({ kind: 'menu' });
    expect(canvasKeyboardCommand(key('ContextMenu'))).toEqual({ kind: 'menu' });
    expect(canvasKeyboardCommand(key('Tab'))).toEqual({ kind: 'tab', dir: 1 });
    expect(canvasKeyboardCommand(key('Tab', { shiftKey: true }))).toEqual({ kind: 'tab', dir: -1 });
    expect(canvasKeyboardCommand(key('Escape'))).toEqual({ kind: 'escape' });
    expect(canvasKeyboardCommand(key('n', { altKey: true }))).toBeUndefined();
  });

  it('the last registered pinboard gets the command; without one nothing is handled', () => {
    expect(emitCanvasCommand({ kind: 'fit' })).toBe(false);
    const seen: string[] = [];
    const off1 = subscribeCanvasCommands((c) => (seen.push(`1:${c.kind}`), true));
    const off2 = subscribeCanvasCommands((c) => (seen.push(`2:${c.kind}`), c.kind === 'fit'));
    expect(emitCanvasCommand({ kind: 'fit' })).toBe(true);
    expect(emitCanvasCommand({ kind: 'zoom100' })).toBe(false);
    off2();
    expect(emitCanvasCommand({ kind: 'zoom100' })).toBe(true);
    off1();
    expect(seen).toEqual(['2:fit', '2:zoom100', '1:zoom100']);
  });
});
