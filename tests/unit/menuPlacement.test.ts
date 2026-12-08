import { describe, expect, it } from 'vitest';

import { bottomIslandsReach } from '../../src/core/canvas/islands';
import { type AnchorRect, cutMenuHeight, elementWithButton, MENU_BELOW_MIN, MENU_EDGE, MENU_GAP, menuRoomOf, placeMenuAtAnchor, placeMenuAtElement, placeMenuAtPoint, placeMenuInRoom, placeSubmenu, sheetSpan, SUBMENU_OVERLAP, submenuWidthFor } from '../../src/core/layout/menuPlacement';

/** How far two rectangles overlap (px along the shorter of both directions; 0 = apart or touching). */
function overlap(a: AnchorRect, b: AnchorRect): number {
  const x = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const y = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return x > 0 && y > 0 ? Math.min(x, y) : 0;
}

/** Whether a rectangle lies in the window at least `edge` from every edge. */
function inside(r: AnchorRect, vp: { width: number; height: number }, edge = MENU_EDGE): boolean {
  return r.x >= edge && r.y >= edge && r.x + r.width <= vp.width - edge && r.y + r.height <= vp.height - edge;
}

// r14-mf (E24, Auftrag runde14-1.0.2-teil-c Paket MF requirement 2 and 4 (a)): a menu at an element – under, over, beside on the
// side with more room, never on it; only where none of them holds it, clamped
describe('placeMenuAtElement (E24: under, over, beside, never on the element)', () => {
  const desk = { width: 1440, height: 900 };
  const menu = { width: 288, height: 600 };
  const rect = (spot: { left: number; top: number }, m = menu): AnchorRect => ({ x: spot.left, y: spot.top, width: m.width, height: m.height });

  it('room below: under the element, `gap` below it, its right edge flush with the element`s', () => {
    const el = { x: 600, y: 50, width: 220, height: 100 };
    expect(placeMenuAtElement(el, menu, desk)).toEqual({ left: 600 + 220 - 288, top: 150 + MENU_GAP, side: 'below' });
  });

  it('exactly fitting below (the edge counted) stays below', () => {
    const el = { x: 600, y: 900 - MENU_EDGE - 600 - MENU_GAP - 100, width: 220, height: 100 };
    expect(placeMenuAtElement(el, menu, desk).side).toBe('below');
    // 1 px lower it fits neither below nor above: beside it (more room on the right)
    expect(placeMenuAtElement({ ...el, y: el.y + 1 }, menu, desk).side).toBe('right');
  });

  it('room only above: over the element, `gap` above it', () => {
    const el = { x: 600, y: 700, width: 220, height: 100 };
    expect(placeMenuAtElement(el, menu, desk)).toEqual({ left: 532, top: 700 - MENU_GAP - 600, side: 'above' });
  });

  // Nachbesserung (R14-MF-G2, the mock-up): beside the element the menu stands centred on it, kept in the window (before: its top
  // level with the element's)
  it('neither below nor above: beside it on the side with more room (left), centred on the element as far as the window lets it', () => {
    const el = { x: 1000, y: 200, width: 220, height: 100 };
    // centred: 250 − 300 = −50 – as high as the window lets it
    expect(placeMenuAtElement(el, menu, desk)).toEqual({ left: 1000 - MENU_GAP - 288, top: MENU_EDGE, side: 'left' });
    // lower on the page: centred on the element (450 − 300)
    expect(placeMenuAtElement({ ...el, y: 400 }, menu, desk)).toEqual({ left: 708, top: 150, side: 'left' });
    // low: as high as the window needs it (its bottom 8 px above the window's)
    expect(placeMenuAtElement({ ...el, y: 700, height: 90 }, { width: 288, height: 800 }, desk)).toEqual({ left: 708, top: 900 - MENU_EDGE - 800, side: 'left' });
  });

  it('neither below nor above: beside it on the side with more room (right), centred on it', () => {
    const el = { x: 200, y: 400, width: 220, height: 100 };
    expect(placeMenuAtElement(el, menu, desk)).toEqual({ left: 420 + MENU_GAP, top: 150, side: 'right' });
  });

  it('element at the left edge of the window: on its right; at the right edge: on its left', () => {
    expect(placeMenuAtElement({ x: 0, y: 400, width: 200, height: 100 }, menu, desk)).toMatchObject({ left: 200 + MENU_GAP, side: 'right' });
    expect(placeMenuAtElement({ x: 1240, y: 400, width: 200, height: 100 }, menu, desk)).toMatchObject({ left: 1240 - MENU_GAP - 288, side: 'left' });
  });

  it('element beyond the right edge: under it, flush as far as the window lets it', () => {
    expect(placeMenuAtElement({ x: 1300, y: 50, width: 200, height: 100 }, menu, desk)).toEqual({ left: 1440 - MENU_EDGE - 288, top: 154, side: 'below' });
  });

  it('element at the top edge (and partly above it): under it, never above the window`s edge', () => {
    expect(placeMenuAtElement({ x: 600, y: 0, width: 220, height: 100 }, menu, desk)).toMatchObject({ top: 104, side: 'below' });
    expect(placeMenuAtElement({ x: 600, y: -96, width: 220, height: 100 }, menu, desk)).toMatchObject({ top: MENU_EDGE, side: 'below' });
  });

  it('element at the bottom edge: over it', () => {
    expect(placeMenuAtElement({ x: 600, y: 800, width: 220, height: 100 }, menu, desk)).toMatchObject({ top: 800 - MENU_GAP - 600, side: 'above' });
  });

  it('beside near the window`s top or bottom: kept in the window, still beside', () => {
    const high = placeMenuAtElement({ x: 1000, y: 40, width: 220, height: 860 - 40 - 8 }, menu, desk);
    expect(high).toMatchObject({ left: 708, side: 'left' });
    expect(inside(rect(high), desk)).toBe(true);
  });

  it('no side holds it (a phone, a wide element): clamped, at least MENU_EDGE from every edge, on the side with more room', () => {
    const phone = { width: 390, height: 844 };
    const tall = { width: 288, height: 700 };
    const low = placeMenuAtElement({ x: 40, y: 300, width: 310, height: 120 }, tall, phone);
    expect(low).toEqual({ left: 62, top: 844 - 700 - MENU_EDGE, side: 'clamped' });
    expect(inside(rect(low, tall), phone)).toBe(true);
    // more room above the element: as high as it goes
    const high = placeMenuAtElement({ x: 40, y: 500, width: 310, height: 120 }, tall, phone);
    expect(high).toMatchObject({ top: MENU_EDGE, side: 'clamped' });
  });

  it('the menu covers the element in no case but the clamped one, and stays in the window (every place of a grid)', () => {
    let clamped = 0;
    for (const vp of [desk, { width: 820, height: 1180 }, { width: 1180, height: 820 }, { width: 390, height: 844 }]) {
      for (const m of [menu, { width: 288, height: 300 }, { width: 288, height: 804 }]) {
        for (let x = -40; x <= vp.width; x += 60) {
          for (let y = -40; y <= vp.height; y += 60) {
            for (const [w, h] of [[220, 60], [480, 240], [120, 600]]) {
              const el = { x, y, width: w, height: h };
              const spot = placeMenuAtElement(el, m, vp);
              const r = rect(spot, m);
              if (m.height + 2 * MENU_EDGE <= vp.height) expect(inside(r, vp), JSON.stringify({ vp, m, el, spot })).toBe(true);
              if (spot.side === 'clamped') clamped++;
              else expect(overlap(r, el), JSON.stringify({ vp, m, el, spot })).toBe(0);
            }
          }
        }
      }
    }
    expect(clamped, 'the grid meets the clamped case too').toBeGreaterThan(0);
  });
});

describe('placeMenuInRoom with an element (r14-mf, E24: cut and scrolled rather than on the element)', () => {
  it('elementWithButton: the card with its ring and the „⋯“ above its corner – one rectangle that holds both', () => {
    // the card at (100, 200) 220 × 100, its ring 3 px out, the „⋯“ 28 × 28 above the top-right corner, 7 px above the ring
    expect(elementWithButton({ x: 100, y: 200, width: 220, height: 100 }, { x: 292, y: 162, width: 28, height: 28 }, 3)).toEqual({ x: 97, y: 162, width: 226, height: 141 });
  });

  it('fits whole somewhere: the place of placeMenuAtElement, its own height', () => {
    const el = { x: 600, y: 50, width: 220, height: 100 };
    expect(placeMenuInRoom({ element: el }, { width: 288, height: 600 }, { width: 1440, height: 900 })).toEqual({ left: 532, top: 154, side: 'below', height: 600 });
  });

  it('a phone (390 × 844), a menu of 900 px: in the larger room under the element, cut to it – the element stays free', () => {
    const el = { x: 40, y: 100, width: 310, height: 120 };
    const spot = placeMenuInRoom({ element: el }, { width: 288, height: 900 }, { width: 390, height: 844 });
    expect(spot).toEqual({ left: 62, top: 224, side: 'below', height: 844 - MENU_EDGE - 224 });
    expect(overlap({ x: spot.left, y: spot.top, width: 288, height: spot.height }, el)).toBe(0);
  });

  it('larger room over the element: cut to the room above it', () => {
    const el = { x: 40, y: 600, width: 310, height: 120 };
    expect(placeMenuInRoom({ element: el }, { width: 288, height: 900 }, { width: 390, height: 844 })).toEqual({ left: 62, top: MENU_EDGE, side: 'above', height: 600 - MENU_GAP - MENU_EDGE });
  });

  it('taller than the window with room beside the element: beside it, the window`s height less both edges', () => {
    const el = { x: 300, y: 300, width: 220, height: 100 };
    expect(placeMenuInRoom({ element: el }, { width: 288, height: 900 }, { width: 1180, height: 820 })).toEqual({ left: 524, top: MENU_EDGE, side: 'right', height: 820 - 2 * MENU_EDGE });
  });

  // Sammelrunde Los 1.0.2-D (R14-MA1-G3): „Auf Pinnwand legen …“ was cut and „Löschen“ out of sight although the menu fits the phone
  it('the phone (`whole`): a menu the room can hold moves up from under its element until it is whole', () => {
    const vp = { width: 390, height: 844 };
    const room = { top: 61, free: 844 };
    const menu = { width: 288, height: 675 };
    const top = 844 - MENU_EDGE - 675;
    for (const y of [140, 200, 320, 420, 700]) {
      const el = { x: 16, y, width: 358, height: 60 };
      const cut = placeMenuInRoom({ element: el, room }, menu, vp);
      expect(cut.height, `cut before, y ${y}`).toBeLessThan(675);
      const spot = placeMenuInRoom({ element: el, room }, menu, vp, { whole: true });
      expect(spot, `y ${y}`).toMatchObject({ height: 675, side: 'clamped' });
      // under its element as far as the window's bottom edge lets it, never under the head bar
      expect(spot.top, `y ${y}`).toBe(Math.max(room.top + MENU_EDGE, Math.min(y + 60 + MENU_GAP, top)));
    }
  });

  it('`whole` changes nothing where the menu fits beside its element, and a menu taller than the room is cut as before', () => {
    const vp = { width: 390, height: 844 };
    const room = { top: 61, free: 844 };
    const el = { x: 16, y: 100, width: 358, height: 60 };
    for (const height of [300, 600, 900]) {
      const menu = { width: 288, height };
      const plain = placeMenuInRoom({ element: el, room }, menu, vp);
      if (height !== 600 || plain.height === 600) expect(placeMenuInRoom({ element: el, room }, menu, vp, { whole: true }), `${height} px`).toEqual(plain);
    }
  });

  it('`whole` above the bottom bars (the pinboard`s tools) where it fits there, else down to the window`s edge', () => {
    const vp = { width: 390, height: 844 };
    const room = { top: 61, free: 774 };
    const el = { x: 40, y: 200, width: 310, height: 160 };
    expect(placeMenuInRoom({ element: el, room }, { width: 288, height: 600 }, vp, { whole: true })).toMatchObject({ top: 774 - MENU_EDGE - 600, height: 600 });
    expect(placeMenuInRoom({ element: el, room }, { width: 288, height: 720 }, vp, { whole: true })).toMatchObject({ top: 844 - MENU_EDGE - 720, height: 720 });
  });

  it('under three touch rows of room around it: clamped', () => {
    const el = { x: 20, y: 100, width: 350, height: 650 };
    const vp = { width: 390, height: 844 };
    expect(MENU_BELOW_MIN).toBe(132);
    expect(placeMenuInRoom({ element: el }, { width: 288, height: 700 }, vp)).toMatchObject({ side: 'clamped', height: 700 });
  });

  it('inside the safe area: the element in window coordinates, the menu off the notch', () => {
    const across = { width: 844, height: 390 };
    const safe = { top: 0, left: 47, right: 47, bottom: 21 };
    const el = { x: 200, y: 100, width: 200, height: 100 };
    const spot = placeMenuInRoom({ element: el }, { width: 288, height: 300 }, across, { safe });
    expect(spot.side).toBe('right');
    expect(spot.left).toBe(400 + MENU_GAP);
    // centred on the element as far as the room lets it (R14-MF-G2): at its top edge, above the home indicator
    expect(spot.top).toBe(MENU_EDGE);
    expect(spot.top + spot.height).toBeLessThanOrEqual(390 - 21 - MENU_EDGE);
  });
});

// r14-mf Nachbesserung (R14-MF-G1, R14-MF-G2, R14-MF-B1; Robin N222 „nicht robust in jedem Format“): the room of a menu at an
// element – under the head bar (it stays free in every width), above the pinboard's tools island where the menu fits there
describe('placeMenuAtElement in its room (R14-MF-G1/-G2/-B1: the head bar free, above the tools island where it fits)', () => {
  // 1440 × 900 with the mouse: the head bar 57 high, the tools island 838–884 (16 from the bottom edge, 46 high)
  const desk = { width: 1440, height: 900 };
  const room = menuRoomOf({ x: 0, y: 57, width: 1440, height: 843 }, bottomIslandsReach(false));
  const tall = { width: 288, height: 640 };

  it('menuRoomOf and bottomIslandsReach: the content`s top under the head bar, the tools island`s top', () => {
    expect(bottomIslandsReach(false)).toBe(16 + 46);
    expect(bottomIslandsReach(true, 20)).toBe(16 + 20 + 54);
    expect(room).toEqual({ top: 57, free: 900 - 62 });
  });

  it('1440, the card high on the right (the picture of R14-MF-G2): beside it, centred, kept under the head bar – the island free', () => {
    const card = { x: 1139, y: 225, width: 227, height: 100 };
    const spot = placeMenuAtElement(card, tall, desk, MENU_GAP, MENU_EDGE, room);
    expect(spot).toEqual({ left: 1139 - MENU_GAP - 288, top: 57 + MENU_EDGE, side: 'left' });
    expect(spot.top + tall.height).toBeLessThanOrEqual(room.free - MENU_EDGE);
    // without the room it would be the same place here: centred it rises to the window's edge – into the head bar
    expect(placeMenuAtElement(card, tall, desk).top).toBe(MENU_EDGE);
  });

  it('a card low on the page: beside it, centred, but ending 8 px above the tools island', () => {
    const spot = placeMenuAtElement({ x: 1000, y: 700, width: 220, height: 100 }, tall, desk, MENU_GAP, MENU_EDGE, room);
    expect(spot).toEqual({ left: 708, top: 900 - 62 - MENU_EDGE - 640, side: 'left' });
  });

  it('fits under the element only down to the window`s edge: the order runs in the room above the island first – over the element', () => {
    const card = { x: 600, y: 450, width: 220, height: 100 };
    const menu = { width: 288, height: 300 };
    expect(placeMenuAtElement(card, menu, desk)).toMatchObject({ top: 554, side: 'below' });
    expect(placeMenuAtElement(card, menu, desk, MENU_GAP, MENU_EDGE, room)).toEqual({ left: 532, top: 450 - MENU_GAP - 300, side: 'above' });
  });

  it('too tall for the room above the island: down to the window`s edge, still under the head bar', () => {
    const spot = placeMenuAtElement({ x: 1139, y: 225, width: 227, height: 100 }, { width: 288, height: 800 }, desk, MENU_GAP, MENU_EDGE, room);
    expect(spot).toEqual({ left: 847, top: 57 + MENU_EDGE, side: 'left' });
    expect(spot.top + 800).toBeLessThanOrEqual(900 - MENU_EDGE);
  });

  // Sammelrunde Los 1.0.2-C (R14-MF-B3, L-78; überholt: „cut … to the window`s edge“): a cut menu ends above the tools island
  it('1180t at 84 % (touch): taller than the room under the head bar – cut beside the card from the bar + 8 to 8 above the island', () => {
    const ipad = { width: 1180, height: 820 };
    const r = menuRoomOf({ x: 0, y: 61, width: 1180, height: 759 }, bottomIslandsReach(true));
    const card = { x: 944, y: 225, width: 190, height: 85 };
    const spot = placeMenuInRoom({ element: card, room: r }, { width: 288, height: 804 }, ipad);
    expect(spot).toEqual({ left: 944 - MENU_GAP - 288, top: 61 + MENU_EDGE, side: 'left', height: r.free - MENU_EDGE - 69 });
    expect(overlap({ x: spot.left, y: spot.top, width: 288, height: spot.height }, card)).toBe(0);
  });

  it('R14-MF-B3: 1180t at 84 %, the probe`s card menu (x 651, 743 high) ends above the tools island (y 750), not over it', () => {
    const ipad = { width: 1180, height: 820 };
    const r = menuRoomOf({ x: 0, y: 61, width: 1180, height: 759 }, bottomIslandsReach(true));
    expect(r.free).toBe(750);
    const spot = placeMenuInRoom({ element: { x: 951, y: 380, width: 190, height: 70 }, room: r }, { width: 288, height: 900 }, ipad);
    expect(spot.top).toBe(61 + MENU_EDGE);
    expect(spot.top + spot.height).toBe(750 - MENU_EDGE);
    // 820t, the list's last row: cut under the row, ending above the island where that leaves three touch rows
    const upright = { width: 820, height: 1180 };
    const ru = menuRoomOf({ x: 0, y: 61, width: 820, height: 1119 }, bottomIslandsReach(true));
    const below = placeMenuInRoom({ element: { x: 16, y: 520, width: 788, height: 61 }, room: ru }, { width: 288, height: 900 }, upright);
    expect(below.side).toBe('below');
    expect(below.top + below.height).toBe(ru.free - MENU_EDGE);
    // where the room above the island holds less than three touch rows the menu still reaches the window's edge (as before)
    const low = placeMenuInRoom({ element: { x: 16, y: 100, width: 788, height: 900 }, room: ru }, { width: 288, height: 1100 }, upright);
    expect(low).toMatchObject({ side: 'below', top: 1000 + MENU_GAP });
    expect(low.top + low.height).toBe(1180 - MENU_EDGE);
  });

  it('a phone: cut under the element, never above the head bar`s bottom', () => {
    const phone = { width: 390, height: 844 };
    const r = { top: 57, free: 844 - 70 };
    const spot = placeMenuInRoom({ element: { x: 40, y: 500, width: 310, height: 120 }, room: r }, { width: 288, height: 900 }, phone);
    expect(spot).toEqual({ left: 62, top: 57 + MENU_EDGE, side: 'above', height: 500 - MENU_GAP - 65 });
  });

  it('the head bar stays free and the element uncovered in every place of a grid (the clamped case alone may cover it)', () => {
    let clamped = 0;
    for (const [vp, head, touch] of [[desk, 57, false], [{ width: 820, height: 1180 }, 61, true], [{ width: 1180, height: 820 }, 61, true], [{ width: 390, height: 844 }, 57, true]] as const) {
      const r = menuRoomOf({ x: 0, y: head, width: vp.width, height: vp.height - head }, bottomIslandsReach(touch));
      for (const m of [{ width: 288, height: 300 }, tall, { width: 288, height: 804 }]) {
        for (let x = -40; x <= vp.width; x += 60) {
          for (let y = head - 40; y <= vp.height; y += 60) {
            for (const [w, h] of [[220, 60], [480, 240], [120, 600]]) {
              const el = { x, y, width: w, height: h };
              const spot = placeMenuInRoom({ element: el, room: r }, m, vp);
              const what = JSON.stringify({ vp, m, el, spot });
              expect(spot.top, what).toBeGreaterThanOrEqual(head + MENU_EDGE);
              expect(spot.top + spot.height, what).toBeLessThanOrEqual(vp.height - MENU_EDGE);
              if (spot.side === 'clamped') clamped++;
              else expect(overlap({ x: spot.left, y: spot.top, width: m.width, height: spot.height }, el), what).toBe(0);
            }
          }
        }
      }
    }
    expect(clamped, 'the grid meets the clamped case too').toBeGreaterThan(0);
  });
});

// r14-fo (R14-FO-G2, R14-FO-B1; Anf. 5): menus and sheets inside the safe area of the iPhone across (844 × 390, 47/47/21)
describe('placeMenuInRoom (R14-FO-G2: inside the safe area, cut to the room, the bar`s menus under their button)', () => {
  const across = { width: 844, height: 390 };
  const safe = { top: 0, left: 47, right: 47, bottom: 21 };
  const viewButton = { x: 740, y: 6, width: 44, height: 44 };

  it('without a safe area and with room: every place as placeMenuAtAnchor and placeMenuAtPoint, the menu`s own height', () => {
    const menu = { width: 264, height: 176 };
    const desk = { width: 1440, height: 900 };
    for (const button of [{ x: 600, y: 120, width: 36, height: 36 }, { x: 600, y: 800, width: 36, height: 36 }, { x: 4, y: 40, width: 36, height: 36 }]) {
      expect(placeMenuInRoom({ button }, menu, desk)).toEqual({ ...placeMenuAtAnchor(button, menu, desk), height: 176 });
      expect(placeMenuInRoom({ button, below: true }, menu, desk)).toEqual({ ...placeMenuAtAnchor(button, menu, desk), height: 176 });
    }
    expect(placeMenuInRoom({ point: { x: 1400, y: 850 } }, menu, desk)).toEqual({ ...placeMenuAtPoint({ x: 1400, y: 850 }, menu, desk), height: 176 });
    // R13-K4-B1 stays: a menu that fits the window only without both edges shares the room left above and below
    expect(placeMenuInRoom({ button: viewButton, gap: 8 }, { width: 288, height: 383 }, across)).toEqual({ left: 784 - 288, top: 3.5, side: 'clamped', height: 383 });
  });

  it('the menu „Ansicht“ of the calendar across (394 px): under its button, cut to the room above the home indicator', () => {
    const spot = placeMenuInRoom({ button: viewButton, gap: 6, below: true }, { width: 320, height: 394 }, across, { safe });
    expect(spot.side).toBe('below');
    expect(spot.top).toBe(6 + 44 + 6);
    expect(spot.top + spot.height).toBe(390 - 21 - MENU_EDGE);
    expect(spot.left + 320).toBeLessThanOrEqual(844 - 47 - MENU_EDGE);
    // without `below` it would begin at the top edge, over its own button – cut to the window less the edges
    const free = placeMenuInRoom({ button: viewButton, gap: 6 }, { width: 320, height: 394 }, across, { safe });
    expect(free).toMatchObject({ side: 'clamped', top: MENU_EDGE, height: 390 - 21 - 2 * MENU_EDGE });
  });

  it('`below` gives way when the room under the button holds less than three touch rows', () => {
    const low = { x: 740, y: 250, width: 44, height: 44 };
    const spot = placeMenuInRoom({ button: low, gap: 6, below: true }, { width: 320, height: 200 }, across, { safe });
    expect(390 - 21 - MENU_EDGE - (250 + 44 + 6)).toBeLessThan(MENU_BELOW_MIN);
    expect(spot.side).toBe('above');
    expect(spot.height).toBe(200);
  });

  it('the safe area moves a menu off the notch and the home indicator; a point menu taller than the room is cut', () => {
    const atLeft = placeMenuInRoom({ button: { x: 50, y: 300, width: 44, height: 44 } }, { width: 264, height: 120 }, across, { safe });
    expect(atLeft.left).toBe(47 + MENU_EDGE);
    expect(atLeft.top + atLeft.height).toBeLessThanOrEqual(390 - 21 - MENU_EDGE);
    const tall = placeMenuInRoom({ point: { x: 800, y: 100 } }, { width: 264, height: 380 }, across, { safe });
    expect(tall).toMatchObject({ left: 844 - 47 - MENU_EDGE - 264, top: MENU_EDGE, height: 390 - 21 - 2 * MENU_EDGE });
  });
});

// r14-kw (R14-MF-B3, Auftrag runde14-1.1-marke-1 Paket KW requirement 4): a cut menu ends in the middle of a row
describe('a cut menu with its rows', () => {
  /** `n` rows of `h` px under a head of `head` px, in a frame of 7 px. */
  const menuOf = (n: number, h: number, head = 0) => ({
    height: 2 * 7 + head + n * h,
    rows: { rows: Array.from({ length: n }, (_, i) => ({ top: 7 + head + i * h, height: h })), foot: 7 },
  });
  /** The share of the last row in sight that shows. */
  const shown = (height: number, rows: { rows: readonly { top: number; height: number }[]; foot: number }) => {
    const end = height - rows.foot;
    const last = [...rows.rows].reverse().find((r) => r.top < end)!;
    return (end - last.top) / last.height;
  };

  // R14-KW-B4 (L-78: before exactly half, and a row that missed half by a few px cost almost a whole row)
  it('in every room it shows 40 to 60 % of its last row, and gives away at most the 80 % between two such spans', () => {
    for (const [n, h, head] of [[14, 36, 26], [14, 44, 26], [20, 44, 0]] as const) {
      const m = menuOf(n, h, head);
      for (let room = 160; room < m.height; room += 1) {
        const height = cutMenuHeight(room, m.rows);
        expect(height, `${n} × ${h}, ${room}`).toBeLessThanOrEqual(room);
        expect(room - height).toBeLessThan(0.8 * h + 1e-9);
        expect(shown(height, m.rows), `${n} × ${h}, ${room}`).toBeGreaterThanOrEqual(0.4 - 1e-9);
        expect(shown(height, m.rows), `${n} × ${h}, ${room}`).toBeLessThanOrEqual(0.6 + 1e-9);
      }
    }
  });

  it('R14-KW-B4: a room a few px short of half a row keeps that row at 40 % or more', () => {
    const m = menuOf(10, 44);
    // half of the fourth row (top 7 + 3 × 44 = 139) would need 139 + 22 + 7 = 168
    expect(cutMenuHeight(165, m.rows)).toBe(165);
    expect(shown(165, m.rows)).toBeGreaterThanOrEqual(0.4);
  });

  it('rules and group heads between the rows: the cut lies in a row, never in a rule or a head', () => {
    const rows = { rows: [{ top: 7, height: 44 }, { top: 51, height: 44 }, { top: 104 + 24, height: 44 }, { top: 172, height: 44 }], foot: 7 };
    expect(cutMenuHeight(150, rows)).toBeCloseTo(51 + 44 * 0.6 + 7, 6);
    expect(cutMenuHeight(160, rows)).toBe(160);
  });

  it('a room too small for 40 % of the first row stays the room', () => {
    expect(cutMenuHeight(20, menuOf(5, 44).rows)).toBe(20);
  });

  it('a menu that stands whole keeps its height and place', () => {
    const m = menuOf(6, 36);
    const desk = { width: 1440, height: 900 };
    const button = { x: 600, y: 120, width: 36, height: 36 };
    expect(placeMenuInRoom({ button }, { width: 264, height: m.height }, desk, { rows: m.rows })).toEqual(placeMenuInRoom({ button }, { width: 264, height: m.height }, desk));
  });

  it('the menu „Ansicht“ across: under its button, half a row in sight at its foot', () => {
    const m = menuOf(9, 44);
    const safe = { top: 0, left: 47, right: 47, bottom: 21 };
    const spot = placeMenuInRoom({ button: { x: 740, y: 6, width: 44, height: 44 }, gap: 6, below: true }, { width: 320, height: m.height }, { width: 844, height: 390 }, { safe, rows: m.rows });
    expect(spot).toMatchObject({ side: 'below', top: 56 });
    expect(spot.top + spot.height).toBeLessThanOrEqual(390 - 21 - MENU_EDGE);
    expect(shown(spot.height, m.rows)).toBeGreaterThanOrEqual(0.4 - 1e-9);
    expect(shown(spot.height, m.rows)).toBeLessThanOrEqual(0.6 + 1e-9);
  });

  it('over its element the cut menu keeps its foot MENU_GAP above it; under it and beside it its top', () => {
    const phone = { width: 390, height: 844 };
    const m = menuOf(20, 44);
    const over = placeMenuInRoom({ element: { x: 40, y: 500, width: 310, height: 120 }, room: { top: 57, free: 774 } }, { width: 288, height: m.height }, phone, { rows: m.rows });
    expect(over.side).toBe('above');
    expect(over.top + over.height).toBe(500 - MENU_GAP);
    expect(over.top).toBeGreaterThanOrEqual(57 + MENU_EDGE);
    expect(shown(over.height, m.rows)).toBeGreaterThanOrEqual(0.4 - 1e-9);
    expect(shown(over.height, m.rows)).toBeLessThanOrEqual(0.6 + 1e-9);
    const ipad = { width: 1180, height: 820 };
    const beside = placeMenuInRoom({ element: { x: 951, y: 380, width: 190, height: 70 }, room: { top: 61, free: 750 } }, { width: 288, height: m.height }, ipad, { rows: m.rows });
    expect(beside).toMatchObject({ side: 'left', top: 61 + MENU_EDGE });
    expect(beside.top + beside.height).toBeLessThanOrEqual(750 - MENU_EDGE);
    expect(shown(beside.height, m.rows)).toBeGreaterThanOrEqual(0.4 - 1e-9);
    expect(shown(beside.height, m.rows)).toBeLessThanOrEqual(0.6 + 1e-9);
  });
});

describe('sheetSpan (R14-FO-B1)', () => {
  it('across between the notch`s sides, 8 px beyond each; upright the full width less 8 px each side', () => {
    expect(sheetSpan(844, 8, { left: 47, right: 47 })).toEqual({ left: 55, width: 844 - 110 });
    expect(sheetSpan(390, 8, { left: 0, right: 0 })).toEqual({ left: 8, width: 374 });
    expect(sheetSpan(390, 8)).toEqual({ left: 8, width: 374 });
  });
});

describe('submenuWidthFor (R14-GF17-G1: a submenu grows to its longest row, within the free room)', () => {
  const o = { min: 288, max: 400, inset: 7 };
  // a menu at x 400–664, its row at x 407–657
  const row = { x: 407, y: 200, width: 250, height: 32 };

  it('rows that fit the menus’ 288 px keep it', () => {
    expect(submenuWidthFor(200, row, 400, 1440, o)).toBe(288);
    expect(submenuWidthFor(288, row, 400, 1440, o)).toBe(288);
  });

  it('a long row grows the submenu up to its need, at most 400 px', () => {
    expect(submenuWidthFor(352, row, 400, 1440, o)).toBe(352);
    expect(submenuWidthFor(520, row, 400, 1440, o)).toBe(400);
  });

  it('never wider than the free room on the wider side of its menu, never below 288', () => {
    // right of the row 1024 − 8 − (657 − 4 + 7) = 356; left of the menu 400 + 4 − 8 = 396 → the wider side gives 396
    expect(submenuWidthFor(520, row, 400, 1024, o)).toBe(396);
    // a phone: neither side has 288 – the submenu keeps 288 (it stands in its menu's place, placeSubmenu)
    expect(submenuWidthFor(520, { x: 20, y: 200, width: 330, height: 44 }, 13, 390, o)).toBe(288);
  });
});

const MENU = { width: 264, height: 176 };

describe('placeMenuAtPoint (Rechtsklick)', () => {
  it('rechts unter dem Zeiger, wenn Platz ist', () => {
    expect(placeMenuAtPoint({ x: 300, y: 200 }, MENU, { width: 1440, height: 900 })).toEqual({ left: 300, top: 200, side: 'below' });
  });

  it('am rechten und linken Rand geklemmt', () => {
    expect(placeMenuAtPoint({ x: 1400, y: 200 }, MENU, { width: 1440, height: 900 }).left).toBe(1440 - 264 - MENU_EDGE);
    expect(placeMenuAtPoint({ x: 2, y: 200 }, MENU, { width: 1440, height: 900 }).left).toBe(MENU_EDGE);
  });

  it('ragt es unten hinaus, endet es am Zeiger', () => {
    expect(placeMenuAtPoint({ x: 300, y: 850 }, MENU, { width: 1440, height: 900 })).toEqual({ left: 300, top: 850 - 176, side: 'above' });
  });

  it('genau passend unten bleibt darunter (Rand eingerechnet)', () => {
    expect(placeMenuAtPoint({ x: 0, y: 900 - 176 - MENU_EDGE }, MENU, { width: 1440, height: 900 }).side).toBe('below');
    expect(placeMenuAtPoint({ x: 0, y: 900 - 176 - MENU_EDGE + 1 }, MENU, { width: 1440, height: 900 }).side).toBe('above');
  });

  it('weder darunter noch darüber Platz: so tief wie möglich, nie über den oberen Rand', () => {
    expect(placeMenuAtPoint({ x: 10, y: 120 }, MENU, { width: 400, height: 250 })).toEqual({ left: 10, top: 250 - 176 - MENU_EDGE, side: 'clamped' });
    expect(placeMenuAtPoint({ x: 10, y: 60 }, MENU, { width: 400, height: 150 }).top).toBe(MENU_EDGE);
  });

  it('knapp am oberen Rand: oben an den Rand geklemmt, bleibt unter dem Zeiger', () => {
    expect(placeMenuAtPoint({ x: 300, y: 3 }, MENU, { width: 1440, height: 900 })).toEqual({ left: 300, top: MENU_EDGE, side: 'below' });
    // Zeiger über dem Fenster (Rechtsklick in der Titelleiste, gemeldet mit y < 0): ebenso
    expect(placeMenuAtPoint({ x: 300, y: -12 }, MENU, { width: 1440, height: 900 })).toEqual({ left: 300, top: MENU_EDGE, side: 'below' });
    // genau am Rand bleibt es dort
    expect(placeMenuAtPoint({ x: 300, y: MENU_EDGE }, MENU, { width: 1440, height: 900 }).top).toBe(MENU_EDGE);
  });
});

describe('a choice of the details’ form: its menu at the choice’s left edge (Nachbesserung r14-dz, R14-DZ-G5)', () => {
  // „1 h ˅“ at the controls' edge of the 384-px panel at 1440 (x 108, 96 wide), the menu 208 wide
  const choice = { x: 108, y: 637, width: 96, height: 32 };
  const menu = { width: 208, height: 160 };
  const viewport = { width: 1440, height: 900 };

  it('starts at the choice’s left edge and grows to the right – never over the names left of it', () => {
    expect(placeMenuInRoom({ button: choice, align: 'start' }, menu, viewport).left).toBe(108);
    expect(placeMenuAtAnchor(choice, menu, viewport, MENU_GAP, MENU_EDGE, undefined, 'start').left).toBe(108);
  });

  it('without `align` the menu keeps its right edge on the button’s (the details’ „⋯“): clamped at the window’s edge here', () => {
    expect(placeMenuInRoom({ button: choice }, menu, viewport).left).toBe(MENU_EDGE);
  });

  it('a choice near the window’s right edge: the menu kept in the window', () => {
    const right = { x: 1300, y: 300, width: 96, height: 32 };
    expect(placeMenuInRoom({ button: right, align: 'start' }, menu, viewport).left).toBe(1440 - 208 - MENU_EDGE);
  });

  it('above the choice where it does not fit below: still at its left edge', () => {
    const spot = placeMenuInRoom({ button: { x: 108, y: 820, width: 96, height: 32 }, align: 'start' }, menu, viewport);
    expect(spot.side).toBe('above');
    expect(spot.left).toBe(108);
  });
});

describe('placeMenuAtAnchor (Knopf „⋯“ in den Details)', () => {
  const button = { x: 1386, y: 134, width: 36, height: 36 };

  it('rechtsbündig unter dem Knopf, `gap` Abstand', () => {
    expect(placeMenuAtAnchor(button, MENU, { width: 1440, height: 900 })).toEqual({ left: 1386 + 36 - 264, top: 134 + 36 + MENU_GAP, side: 'below' });
  });

  it('nahe am linken Rand: an den Rand geklemmt statt hinaus', () => {
    const left = placeMenuAtAnchor({ x: 20, y: 100, width: 44, height: 44 }, MENU, { width: 390, height: 844 });
    expect(left.left).toBe(MENU_EDGE);
    expect(left.side).toBe('below');
  });

  it('Knopf am rechten Rand des Handys: Menü endet am Knopf, bleibt im Bildschirm', () => {
    const spot = placeMenuAtAnchor({ x: 330, y: 56, width: 44, height: 44 }, MENU, { width: 390, height: 844 });
    expect(spot.left + MENU.width).toBe(374);
    expect(spot.left).toBeGreaterThanOrEqual(MENU_EDGE);
  });

  it('Knopf jenseits der rechten Kante (Fenster schmaler gezogen): Menü an den rechten Rand geklemmt, im Bildschirm', () => {
    const beyond = { x: 1460, y: 134, width: 36, height: 36 };
    expect(placeMenuAtAnchor(beyond, MENU, { width: 1440, height: 900 })).toEqual({ left: 1440 - MENU.width - MENU_EDGE, top: 134 + 36 + MENU_GAP, side: 'below' });
  });

  it('unten kein Platz: über dem Knopf', () => {
    const spot = placeMenuAtAnchor({ x: 600, y: 700, width: 44, height: 44 }, MENU, { width: 1180, height: 820 });
    expect(spot).toEqual({ left: 600 + 44 - 264, top: 700 - MENU_GAP - 176, side: 'above' });
  });

  it('weder darunter noch darüber Platz: so tief wie möglich im Bildschirm', () => {
    const spot = placeMenuAtAnchor({ x: 600, y: 120, width: 36, height: 36 }, MENU, { width: 1440, height: 300 });
    expect(spot).toEqual({ left: 600 + 36 - 264, top: 300 - 176 - MENU_EDGE, side: 'clamped' });
    // Fenster niedriger als das Menü: oben am Rand, nicht darüber hinaus
    expect(placeMenuAtAnchor({ x: 600, y: 40, width: 36, height: 36 }, MENU, { width: 1440, height: 150 }).top).toBe(MENU_EDGE);
  });

  // R13-K4-B1: the account menu at the touch is 383 px high, a phone held sideways 390 px – the margins shrink evenly instead of
  // the menu sticking out 1 px at the bottom (before: top 8, bottom 391)
  it('taller than the window less both edges: the room left is shared above and below, the menu stays inside', () => {
    const account = { width: 288, height: 383 };
    const spot = placeMenuAtAnchor({ x: 780, y: 6, width: 44, height: 44 }, account, { width: 844, height: 390 }, 8);
    expect(spot).toEqual({ left: 780 + 44 - 288, top: 3.5, side: 'clamped' });
    expect(spot.top + account.height).toBeLessThanOrEqual(390);
    // exactly both edges left: as before, at the edge
    expect(placeMenuAtAnchor({ x: 780, y: 6, width: 44, height: 44 }, { width: 288, height: 374 }, { width: 844, height: 390 }, 8).top).toBe(MENU_EDGE);
    // with a chosen row the list lying over its button stays inside too
    expect(placeMenuAtAnchor({ x: 780, y: 300, width: 44, height: 44 }, account, { width: 844, height: 390 }, 8, MENU_EDGE, { top: 7, height: 44 })).toMatchObject({ side: 'over', top: 3.5 });
  });

  // FS8-DETAILS-LEISTE-B3: the week list of the details' stepper at 1180 × 820 touch – ten 44-px rows (463 px) fit neither below
  // nor above the stepper (y 379–421); clamped it stood 175 px away from its own week
  it('weder darunter noch darüber Platz, mit gewählter Zeile: über dem Knopf, die Zeile auf seiner Mitte, ganz im Fenster', () => {
    const stepper = { x: 900, y: 379, width: 200, height: 42 };
    const list = { width: 288, height: 463 };
    const own = { top: 7 + 4 * 44, height: 44 }; // the fifth row: −4 … −1, then the item's own week
    const spot = placeMenuAtAnchor(stepper, list, { width: 1180, height: 820 }, MENU_GAP, MENU_EDGE, own);
    expect(spot.side).toBe('over');
    expect(spot.top + own.top + own.height / 2).toBe(379 + 21);
    expect(spot.left).toBe(900 + 200 - 288);
    // without a chosen row as before: clamped to the bottom
    expect(placeMenuAtAnchor(stepper, list, { width: 1180, height: 820 })).toMatchObject({ side: 'clamped', top: 820 - 463 - MENU_EDGE });
    // the row's place would push the list out of the window: it stays inside, at the top or the bottom edge
    expect(placeMenuAtAnchor({ ...stepper, y: 100 }, list, { width: 1180, height: 540 }, MENU_GAP, MENU_EDGE, { top: 400, height: 44 })).toMatchObject({ side: 'over', top: MENU_EDGE });
    expect(placeMenuAtAnchor({ ...stepper, y: 420 }, list, { width: 1180, height: 540 }, MENU_GAP, MENU_EDGE, { top: 7, height: 44 })).toMatchObject({ side: 'over', top: 540 - 463 - MENU_EDGE });
    // below or above with room: the chosen row changes nothing
    expect(placeMenuAtAnchor({ ...stepper, y: 120 }, list, { width: 1180, height: 820 }, MENU_GAP, MENU_EDGE, own).side).toBe('below');
  });

  it('eigene Abstände', () => {
    expect(placeMenuAtAnchor({ x: 100, y: 10, width: 40, height: 40 }, { width: 100, height: 50 }, { width: 400, height: 400 }, 0, 0)).toEqual({ left: 40, top: 50, side: 'below' });
    expect(placeMenuAtPoint({ x: 390, y: 10 }, { width: 100, height: 50 }, { width: 400, height: 400 }, 0).left).toBe(300);
  });
});

// r12c/p15a (ContextMenu, Anf. 6): a submenu stands beside its row – right of the menu, else left of it; always on screen
describe('placeSubmenu', () => {
  const viewport = { width: 1440, height: 900 };
  const sub = { width: 240, height: 200 };
  const row = { x: 107, y: 300, width: 250, height: 36 };

  it('right of the menu, overlapping it, its first row level with the parent row', () => {
    const spot = placeSubmenu(row, 100, sub, viewport, 7);
    expect(spot).toEqual({ left: 107 + 250 + 7 - SUBMENU_OVERLAP, top: 293, side: 'below', flipped: false, inPlace: false });
  });

  // r14-mf (requirement 4 (b)): at 820t the card menu's „Verschieben nach …“ went left, its „Woche“ turned back right over it
  it('r14-mf `stayOnSide`: a nested submenu without room on its parent`s side stands in its menu`s place instead of turning back', () => {
    const ipad = { width: 820, height: 1180 };
    const wide = { width: 288, height: 300 };
    // „Verschieben nach …“ at 148–436 (on the left of the card menu); its row „Woche“
    const menuRow = { x: 155, y: 500, width: 274, height: 44 };
    expect(placeSubmenu(menuRow, 148, wide, ipad, 7, MENU_EDGE, true, 400)).toMatchObject({ left: 148 + 274 + 7 + 7 - SUBMENU_OVERLAP, flipped: false, inPlace: false });
    expect(placeSubmenu(menuRow, 148, wide, ipad, 7, MENU_EDGE, true, 400, true)).toEqual({ left: 148, top: 400, side: 'below', flipped: true, inPlace: true });
    // room on its side: beside as before
    expect(placeSubmenu({ ...menuRow, x: 507 }, 500, wide, ipad, 7, MENU_EDGE, true, 400, true)).toMatchObject({ left: 500 - 288 + SUBMENU_OVERLAP, flipped: true, inPlace: false });
  });

  // r14-mf Nachbesserung (R14-MF-G1): at 1180t the card menu's „Woche“ stood at y 23 over the head bar
  it('r14-mf `roomTop`: the submenus of a menu at an element keep the head bar free (8 px below it)', () => {
    const ipad = { width: 1180, height: 820 };
    const row = { x: 659, y: 600, width: 274, height: 44 };
    // without the room: as low as it goes in the window – its top at 52, over the head bar (61)
    expect(placeSubmenu(row, 652, { width: 288, height: 760 }, ipad, 7, MENU_EDGE, true, 69)).toMatchObject({ top: 52, side: 'clamped' });
    // with it (the host gives it the room's height less both edges, 743): 8 px below the bar
    expect(placeSubmenu(row, 652, { width: 288, height: 743 }, ipad, 7, MENU_EDGE, true, 69, false, 61)).toMatchObject({ top: 61 + MENU_EDGE, side: 'clamped' });
    // in its menu's place: never above the room either
    expect(placeSubmenu(row, 652, { width: 288, height: 300 }, ipad, 7, MENU_EDGE, false, 30, true, 61)).toMatchObject({ top: 61 + MENU_EDGE, inPlace: true });
    // a short one beside its row as before
    expect(placeSubmenu(row, 652, { width: 288, height: 200 }, ipad, 7, MENU_EDGE, true, 69, false, 61)).toMatchObject({ top: 593, side: 'below' });
  });

  it('P18-B4: room on neither side (a phone, 390 px) and the menu\'s top given: the submenu stands in the menu\'s place', () => {
    const phone = { width: 390, height: 800 };
    const wide = { width: 288, height: 300 };
    const menuRow = { x: 58, y: 240, width: 274, height: 44 };
    expect(placeSubmenu(menuRow, 51, wide, phone, 7, MENU_EDGE, false, 120)).toEqual({ left: 51, top: 120, side: 'below', flipped: false, inPlace: true });
    // taller than the room below the menu's top: as low as possible, never over the top edge
    expect(placeSubmenu(menuRow, 51, { width: 288, height: 760 }, phone, 7, MENU_EDGE, false, 120)).toMatchObject({ top: 800 - 760 - MENU_EDGE, side: 'clamped', inPlace: true });
    // without the menu's top it cascades as before (covering a part of the menu)
    expect(placeSubmenu(menuRow, 51, wide, phone, 7).inPlace).toBe(false);
    // where one side has room it stays beside the menu
    expect(placeSubmenu({ ...row, x: 707 }, 700, sub, viewport, 7, MENU_EDGE, false, 280).inPlace).toBe(false);
  });

  it('no room on the right: left of the menu', () => {
    const right = { ...row, x: 1170 };
    const spot = placeSubmenu(right, 1163, sub, viewport, 7);
    expect(spot.flipped).toBe(true);
    expect(spot.left).toBe(1163 - 240 + SUBMENU_OVERLAP);
  });

  it('r12c/p18: a nested submenu continues to the side of its parent (preferLeft) while there is room, else it goes to the other side', () => {
    // parent on the left of its menu at x = 700: its own submenu goes further left
    const spot = placeSubmenu({ ...row, x: 707 }, 700, sub, viewport, 7, MENU_EDGE, true);
    expect(spot.flipped).toBe(true);
    expect(spot.left).toBe(700 - 240 + SUBMENU_OVERLAP);
    // no room on the left (the menu is near the left edge): back to the right
    const edge = placeSubmenu({ ...row, x: 107 }, 100, sub, viewport, 7, MENU_EDGE, true);
    expect(edge.flipped).toBe(false);
    expect(edge.left).toBe(107 + 250 + 7 - SUBMENU_OVERLAP);
    // without the flag the right side is tried first, as before
    expect(placeSubmenu({ ...row, x: 707 }, 700, sub, viewport, 7).flipped).toBe(false);
  });

  it('near the bottom it ends at the row; never over an edge', () => {
    const low = { ...row, y: 820 };
    const spot = placeSubmenu(low, 100, sub, viewport, 7);
    expect(spot).toMatchObject({ side: 'above', top: 820 + 36 + 7 - 200 });
    const tiny = placeSubmenu(row, 100, { width: 240, height: 1000 }, viewport, 7);
    expect(tiny.top).toBeGreaterThanOrEqual(MENU_EDGE);
  });
});