import { describe, expect, it } from 'vitest';

import { anchorWithSheet, areaAboveKeyboard, DETAIL_CARD, DETAIL_CARD_BORDER, DETAIL_CARD_FOOT, detailCardMaxHeight, detailCardPlacement, detailCardWidth, END_DOT_CLEARANCE, endGripClearance, nativeCardContentHeight, sheetInDay, titleWritePlace } from '../../src/core/layout/detailCardPlacement';

// the calendar area at 1440 × 900 without the panel (below the topbar)
const AREA = { x: 0, y: 56, width: 1440, height: 844 };
const block = (x: number, y: number, width = 160, height = 64) => ({
  x,
  y,
  width,
  height,
});

describe('detailCardPlacement (r13-u2, U-E7)', () => {
  it('below the event, flush with its left edge, 4 px gap', () => {
    const p = detailCardPlacement({
      anchor: block(300, 200),
      area: AREA,
      contentHeight: 240,
    });
    expect(p).toEqual({
      side: 'below',
      x: 300,
      y: 200 + 64 + DETAIL_CARD.gap,
      width: 360,
      height: 240,
    });
  });

  it('near the right edge the card below is pushed into the area (8 px margin)', () => {
    const p = detailCardPlacement({
      anchor: block(1300, 200, 130),
      area: AREA,
      contentHeight: 240,
    });
    expect(p.side).toBe('below');
    expect(p.x).toBe(1440 - 8 - 360);
  });

  it('without room below it floats beside the event (right), moved vertically into the area', () => {
    const p = detailCardPlacement({
      anchor: block(300, 600),
      area: AREA,
      contentHeight: 240,
    });
    expect(p).toEqual({
      side: 'right',
      x: 300 + 160 + 4,
      y: 600,
      width: 360,
      height: 240,
    });
    const low = detailCardPlacement({
      anchor: block(300, 820, 160, 60),
      area: AREA,
      contentHeight: 240,
    });
    expect(low.side).toBe('right');
    // the card's bottom stays 8 px above the area's bottom
    expect(low.y + low.height).toBe(56 + 844 - 8);
  });

  it('no room right: left of the event', () => {
    const p = detailCardPlacement({
      anchor: block(1200, 600),
      area: AREA,
      contentHeight: 240,
    });
    expect(p).toEqual({
      side: 'left',
      x: 1200 - 4 - 360,
      y: 600,
      width: 360,
      height: 240,
    });
  });

  it('neither below, beside nor above: in the middle of the area', () => {
    // a narrow window where a wide event leaves no room at either side – and (Nachbesserung r14-kl, R14-KL-G1: above is a place
    // now) none above it either
    const area = { x: 0, y: 0, width: 600, height: 500 };
    const p = detailCardPlacement({
      anchor: { x: 100, y: 150, width: 400, height: 150 },
      area,
      contentHeight: 200,
    });
    expect(p).toEqual({
      side: 'center',
      x: (600 - 360) / 2,
      y: (500 - 200) / 2,
      width: 360,
      height: 200,
    });
  });

  it('a block cut by the scroll edge counts with its visible part (nothing below it)', () => {
    // the block reaches below the area: its visible bottom is the area's bottom – no room below, so beside
    const p = detailCardPlacement({
      anchor: block(300, 600, 160, 600),
      area: AREA,
      contentHeight: 240,
    });
    expect(p.side).toBe('right');
    expect(p.y).toBe(600);
  });

  it('an event out of sight: the middle', () => {
    expect(
      detailCardPlacement({
        anchor: block(300, 1000),
        area: AREA,
        contentHeight: 240,
      }).side,
    ).toBe('center');
  });

  it('a tall content takes at most the area minus both margins (it scrolls inside)', () => {
    const p = detailCardPlacement({
      anchor: block(300, 100, 160, 30),
      area: AREA,
      contentHeight: 2000,
    });
    expect(p.height).toBe(844 - 16);
    expect(p.side).toBe('right');
    expect(p.y).toBe(56 + 8);
  });

  it('narrow windows: width min(360, area − 16), never negative', () => {
    expect(detailCardWidth(1440)).toBe(360);
    expect(detailCardWidth(300)).toBe(284);
    expect(detailCardWidth(10)).toBe(0);
    expect(detailCardMaxHeight(10)).toBe(0);
    const p = detailCardPlacement({
      anchor: block(20, 100, 200, 40),
      area: { x: 0, y: 0, width: 320, height: 700 },
      contentHeight: 200,
    });
    expect(p).toMatchObject({ side: 'below', x: 8, width: 304 });
  });

  it('every placement lies wholly inside the area', () => {
    const area = { x: 40, y: 60, width: 900, height: 600 };
    for (let x = 0; x < 1000; x += 37) {
      for (let y = 40; y < 700; y += 41) {
        const p = detailCardPlacement({
          anchor: { x, y, width: 120, height: 48 },
          area,
          contentHeight: 260,
        });
        expect(p.x).toBeGreaterThanOrEqual(area.x + 8 - 1e-9);
        expect(p.y).toBeGreaterThanOrEqual(area.y + 8 - 1e-9);
        expect(p.x + p.width).toBeLessThanOrEqual(area.x + area.width - 8 + 1e-9);
        expect(p.y + p.height).toBeLessThanOrEqual(area.y + area.height - 8 + 1e-9);
      }
    }
  });

  it('a card whose content grows keeps its side (keep): below it scrolls inside, beside it moves into the area', () => {
    const anchor = block(300, 500);
    const open = detailCardPlacement({ anchor, area: AREA, contentHeight: 240 });
    expect(open.side).toBe('below');
    // a note typed: 400 px of content no longer fit below – without keep the card would jump to the side
    expect(detailCardPlacement({ anchor, area: AREA, contentHeight: 400 }).side).toBe('right');
    const kept = detailCardPlacement({ anchor, area: AREA, contentHeight: 400, keep: 'below' });
    expect(kept.side).toBe('below');
    expect(kept.y).toBe(open.y);
    expect(kept.y + kept.height).toBe(AREA.y + AREA.height - DETAIL_CARD.margin);
    const right = detailCardPlacement({ anchor: block(300, 760), area: AREA, contentHeight: 200 });
    expect(right.side).toBe('right');
    const grown = detailCardPlacement({ anchor: block(300, 760), area: AREA, contentHeight: 500, keep: 'right' });
    expect(grown.side).toBe('right');
    expect(grown.x).toBe(right.x);
    expect(grown.y + grown.height).toBeLessThanOrEqual(AREA.y + AREA.height - DETAIL_CARD.margin);
  });
});

describe('anchorWithSheet (r13-kd3, requirement 6: the card follows the open title sheet)', () => {
  it('without a sheet (or an empty one) the event alone', () => {
    expect(anchorWithSheet(block(300, 200, 160, 32))).toEqual(block(300, 200, 160, 32));
    expect(anchorWithSheet(block(300, 200, 160, 32), null)).toEqual(block(300, 200, 160, 32));
    expect(anchorWithSheet(block(300, 200, 160, 32), { x: 300, y: 200, width: 0, height: 0 })).toEqual(block(300, 200, 160, 32));
  });

  it('a sheet growing below the block: one rectangle down to the sheet’s lower edge', () => {
    // the sheet starts at the block's outer edge (r13-k1) and is three lines taller than the 30-min block
    expect(anchorWithSheet(block(300, 200, 160, 32), { x: 300, y: 200, width: 160, height: 80 })).toEqual(block(300, 200, 160, 80));
  });

  it('the card below stands under the sheet and keeps its side while the sheet grows', () => {
    const open = detailCardPlacement({ anchor: anchorWithSheet(block(300, 200, 160, 32), { x: 300, y: 200, width: 160, height: 32 }), area: AREA, contentHeight: 240 });
    expect(open.side).toBe('below');
    const grown = detailCardPlacement({ anchor: anchorWithSheet(block(300, 200, 160, 32), { x: 300, y: 200, width: 160, height: 96 }), area: AREA, contentHeight: 240, keep: open.side });
    expect(grown.side).toBe('below');
    expect(grown.x).toBe(open.x);
    expect(grown.y).toBe(200 + 96 + DETAIL_CARD.gap);
  });

  it('beside the event the card keeps its side and its column while the sheet grows', () => {
    // at the lower edge: no room below, the card floats right
    const low = block(300, AREA.y + AREA.height - 60, 160, 32);
    const open = detailCardPlacement({ anchor: anchorWithSheet(low, null), area: AREA, contentHeight: 240 });
    expect(open.side).toBe('right');
    const grown = detailCardPlacement({ anchor: anchorWithSheet(low, { ...low, height: 56 }), area: AREA, contentHeight: 240, keep: open.side });
    expect(grown.side).toBe('right');
    expect(grown.x).toBe(open.x);
  });
});

// R14-GF6-B7: sheetSpread (r13-kd3, the sheet over the neighbouring days) is gone with its dead way 'spread' – titleWritePlace below

describe('sheetInDay (r14-gf6, N214-5 „im Vortag“, pictures 1 and 7: the open title stays in its own day)', () => {
  // R14-GF6-B1: the floor is the readability rule of the touch (120 px), never below it (88 px broke „Hausverwaltung“ at 1180)
  const rule = { minText: 120, floor: 120 };

  it("Robin's picture 1 (iPad 13 across, the week, 173-pt days): the range block keeps its day and its checkbox", () => {
    // the block fills its day but 2 pt each side; the title wraps in 131 pt beside the checkbox – it needs nothing of the day before
    expect(sheetInDay({ width: 169, textWidth: 131, ...rule, roomLeft: 2, roomRight: 2, checkReserve: 18 })).toEqual({ left: 0, width: 169, freeCheck: false, text: 131, fits: true });
    // (the old rule, sheetSpread with minText 160, reached out 29 pt – the 45 image px of the picture; removed in R14-GF6-B7)
  });

  it('a day a little too narrow: the checkbox leaves the sheet where that gives the title 120 px, else it does not fit', () => {
    expect(sheetInDay({ width: 177, textWidth: 105, ...rule, roomLeft: 2, roomRight: 2, checkReserve: 18 })).toEqual({ left: 0, width: 177, freeCheck: true, text: 123, fits: true });
    // R14-GF6-B1/B5: the web's 1366 across with the 44-px grip gives 95 + 18 = 113 – below the floor (the card's head writes)
    expect(sheetInDay({ width: 177, textWidth: 95, ...rule, roomLeft: 2, roomRight: 2, checkReserve: 18 })).toEqual({ left: 0, width: 177, freeCheck: true, text: 113, fits: false });
  });

  it('a block in a lane of the hour grid takes the free room of its day (right first, then left), 2 px off the day’s edges', () => {
    expect(sheetInDay({ width: 49, textWidth: 20, ...rule, roomLeft: 52, roomRight: 2 })).toEqual({ left: -50, width: 99, freeCheck: false, text: 70, fits: false });
    expect(sheetInDay({ width: 80, textWidth: 50, ...rule, roomLeft: 2, roomRight: 82 })).toEqual({ left: 0, width: 150, freeCheck: false, text: 120, fits: true });
    // what the right cannot hold the left gives; a lane that reaches minText keeps its checkbox
    const s = sheetInDay({ width: 80, textWidth: 50, ...rule, roomLeft: 42, roomRight: 32, checkReserve: 18 });
    expect(s).toEqual({ left: -40, width: 150, freeCheck: false, text: 120, fits: true });
  });

  it('a day too narrow even without the checkbox (the iPad’s week upright): it does not fit – the title goes to the card', () => {
    const s = sheetInDay({ width: 95, textWidth: 55, ...rule, roomLeft: 2, roomRight: 2, checkReserve: 18 });
    expect(s.fits).toBe(false);
    expect(s.width).toBe(95);
    // an appointment (no checkbox) in the same day
    expect(sheetInDay({ width: 95, textWidth: 73, ...rule, roomLeft: 2, roomRight: 2 }).fits).toBe(false);
  });

  it('never beyond its day: for every room and width the sheet stays between the day’s edges', () => {
    for (const width of [40, 95, 169]) {
      for (const roomLeft of [0, 2, 30]) {
        for (const roomRight of [0, 2, 30]) {
          const s = sheetInDay({ width, textWidth: 10, minText: 400, floor: 88, roomLeft, roomRight, checkReserve: 18 });
          expect(s.left).toBeGreaterThanOrEqual(-Math.max(0, roomLeft - 2));
          expect(s.left + s.width - width).toBeLessThanOrEqual(Math.max(0, roomRight - 2));
        }
      }
    }
  });
});

describe('r14-gf6: the native card – its content height and the area above the keyboard', () => {
  it('the content height is the head and the body’s content with the border, never the clamped frame', () => {
    expect(nativeCardContentHeight(50, 300)).toBe(50 + 300 + 2 * DETAIL_CARD_BORDER);
  });

  it('the card grows when its content does: the same side, more height, the cap from the area (N214-7, picture 6)', () => {
    const area = { x: 0, y: 60, width: 1366, height: 900 };
    const anchor = { x: 900, y: 400, width: 170, height: 30 };
    const first = detailCardPlacement({ anchor, area, contentHeight: nativeCardContentHeight(50, 240) });
    const grown = detailCardPlacement({ anchor, area, contentHeight: nativeCardContentHeight(50, 300), keep: first.side });
    expect(grown.side).toBe(first.side);
    expect(grown.height).toBeGreaterThan(first.height);
    expect(grown.height).toBe(nativeCardContentHeight(50, 300));
  });

  it('areaAboveKeyboard: the keyboard covers the area from below; without one the area stays', () => {
    const area = { x: 0, y: 120, width: 1024, height: 1246 };
    expect(areaAboveKeyboard(area, 1366, 0)).toEqual(area);
    expect(areaAboveKeyboard(area, 1366, 400)).toEqual({ ...area, height: 1366 - 400 - 120 });
    // a keyboard over the whole area leaves nothing (never a negative height)
    expect(areaAboveKeyboard(area, 1366, 1300).height).toBe(0);
    // the card is placed above it
    const p = detailCardPlacement({ anchor: { x: 100, y: 700, width: 170, height: 30 }, area: areaAboveKeyboard(area, 1366, 400), contentHeight: 360 });
    expect(p.y + p.height).toBeLessThanOrEqual(1366 - 400);
  });
});

describe('titleWritePlace (R14-GF6-G1, G2, B1: never over the day before, never a word broken without a hyphen)', () => {
  const hosts = { card: true };
  // the widths of the field in the day the builds measured: 1366 across natively 131, the web's 1180 across 94, the iPad upright 63–81
  it('in the block where its day gives the field 120 px and every word fits a line whole', () => {
    expect(titleWritePlace({ inDay: { fits: true, text: 131 }, widestWord: 102, ...hosts })).toBe('block');
    // no room known (the mouse, a neighbouring page): the block as ever
    expect(titleWritePlace({ inDay: null, widestWord: 400, ...hosts })).toBe('block');
  });

  it('in the card’s head where the day is too narrow (the iPad’s 1180 across, the week upright) – the block stays in its column', () => {
    expect(titleWritePlace({ inDay: { fits: false, text: 94 }, widestWord: 60, ...hosts })).toBe('card');
    expect(titleWritePlace({ inDay: { fits: false, text: 72 }, widestWord: 60, ...hosts })).toBe('card');
  });

  it('a word wider than the field (a long compound) writes in the card too: a text field breaks it without a hyphen', () => {
    // „Steuererklärungsunterlagen“ in a 124-px field
    expect(titleWritePlace({ inDay: { fits: true, text: 124 }, widestWord: 170, ...hosts })).toBe('card');
  });

  it('without the card (the panel open, or below 768 px the details page) the details write – nothing reaches over the neighbours (R14-GF6-B7)', () => {
    expect(titleWritePlace({ inDay: { fits: false, text: 72 }, widestWord: 60, card: false })).toBe('panel');
    // a word wider than the field, the phone: its details page writes
    expect(titleWritePlace({ inDay: { fits: true, text: 124 }, widestWord: 170, card: false })).toBe('panel');
  });
});

describe('R14-GF6-B2, B3: a kept side holds only where the card lies wholly in the area there', () => {
  const area = { x: 0, y: 60, width: 1366, height: 900 };
  it('B2: the side of another item never carries over – a card right of Sunday would leave the area, it chooses anew', () => {
    // A on Monday took the right; B on Sunday (x 1180) – kept „right“ would stand at 1354, 360 wide, out of the 1366-px area
    const b = detailCardPlacement({ anchor: { x: 1180, y: 800, width: 170, height: 30 }, area, contentHeight: 292, keep: 'right' });
    expect(b.x + b.width).toBeLessThanOrEqual(area.x + area.width - DETAIL_CARD.margin);
    expect(b.x).toBeGreaterThanOrEqual(area.x + DETAIL_CARD.margin);
    expect(b.side).toBe('left');
    // and a kept left on Monday chooses anew too
    const a = detailCardPlacement({ anchor: { x: 100, y: 800, width: 170, height: 30 }, area, contentHeight: 292, keep: 'left' });
    expect(a.side).toBe('right');
  });

  it('B3: the keyboard comes under a card below an item – kept whole it moves beside instead of shrinking to 82 px', () => {
    const anchor = { x: 400, y: 500, width: 170, height: 30 };
    const before = detailCardPlacement({ anchor, area, contentHeight: 292 });
    expect(before.side).toBe('below');
    const keys = areaAboveKeyboard(area, 1024, 400);
    // the old rule: the side held, 82 px left of 292 – the card scrolled with room beside it
    expect(detailCardPlacement({ anchor, area: keys, contentHeight: 292, keep: 'below' }).height).toBe(82);
    const whole = detailCardPlacement({ anchor, area: keys, contentHeight: 292, keep: 'below', keepWhole: true });
    expect(whole.side).toBe('right');
    expect(whole.height).toBe(292);
    expect(whole.y + whole.height).toBeLessThanOrEqual(1024 - 400);
    // where the whole card fits on its side it stays there
    expect(detailCardPlacement({ anchor: { ...anchor, y: 200 }, area: keys, contentHeight: 292, keep: 'below', keepWhole: true }).side).toBe('below');
  });
});

describe('R14-GF6-G3, G4: the toast’s foot band and the end circle', () => {
  it('G3: the area leaves the toast’s band at the window’s foot (24 px and the 47-px toast) – the card’s last row never lies under it', () => {
    const area = { x: 0, y: 180, width: 1180, height: 640 };
    const free = areaAboveKeyboard(area, 820, DETAIL_CARD_FOOT);
    expect(DETAIL_CARD_FOOT).toBeGreaterThanOrEqual(24 + 47);
    expect(free.y + free.height).toBe(820 - DETAIL_CARD_FOOT);
    // the 411-px card of the 1180 across (A3): it ended at 812 under the toast (749–796), now at least 8 px above it
    const p = detailCardPlacement({ anchor: { x: 271, y: 440, width: 145, height: 26 }, area: free, contentHeight: 411 });
    expect(p.y + p.height).toBeLessThanOrEqual(820 - 24 - 47 - DETAIL_CARD.margin);
  });

  it('G4: below a sheet whose end circle sits on its bottom edge the card keeps 12 px from the circle’s centre', () => {
    const blockRect = { x: 297, y: 561, width: 172, height: 64 };
    const sheet = { ...blockRect };
    expect(anchorWithSheet(blockRect, sheet).height).toBe(64);
    // a 64-px block: the grip's 44-px target reaches 14 px into it, its middle lies 8 px below the edge – the circle rules (12)
    const clear = endGripClearance(44 / 2 - 14);
    expect(clear).toBe(END_DOT_CLEARANCE);
    const p = detailCardPlacement({ anchor: anchorWithSheet(blockRect, sheet, clear), area: AREA, contentHeight: 240 });
    expect(p.y - (blockRect.y + blockRect.height)).toBe(12);
    // a sheet reaching far below the time edge (a long title): the circle sits in its middle, the 4-px gap stays
    expect(anchorWithSheet(blockRect, { ...sheet, height: 160 }, clear).height).toBe(160);
  });

  it('G4: a short block’s grip target lies further out – the card leaves its middle free (the press reaches the grip)', () => {
    // a 30-min block of 30 px: 7.5 px of the target inside, its middle 14.5 px below the edge → the card 19 px below
    const clear = endGripClearance(44 / 2 - 30 / 4);
    expect(clear).toBe(19);
    expect(clear).toBeGreaterThan(44 / 2 - 30 / 4);
  });
});

// Nachbesserung r14-kl (R14-KL-G1, B3; Paket KL requirement 6 „scrollt nur, wenn darunter kein Platz ist“): the WHOLE card – with its
// sections „Wiederholen“ and „Aktionen“ and the reading title still to come (`grow`) – chooses the place; above the event in its
// column comes before the middle; the card scrolls only where it fits nowhere
describe('Nachbesserung r14-kl: the whole card chooses its place, it scrolls only where it fits nowhere', () => {
  const bottom = AREA.y + AREA.height - DETAIL_CARD.margin;
  const top = AREA.y + DETAIL_CARD.margin;

  it('the whole card does not fit below: beside the event at its full height, never a scrolling strip below (1920, 1440 „unten“)', () => {
    const p = detailCardPlacement({ anchor: block(300, 500), area: AREA, contentHeight: 470 });
    expect([p.side, p.height]).toEqual(['right', 470]);
    expect(p.y + p.height).toBeLessThanOrEqual(bottom);
    // low in the area: moved up into it, whole
    const low = detailCardPlacement({ anchor: block(300, 800, 160, 40), area: AREA, contentHeight: 470 });
    expect([low.side, low.y, low.height]).toEqual(['right', bottom - 470, 470]);
  });

  // r14-gl4 (G-E9, N372): the card's title never steps aside any more – the place is chosen with the whole card as it is (no
  // `grow` for a title still to come, R14-KL-G2); the whole card with its title: beside where it fits below no longer
  it('the whole card counts: room below for it, else beside – and the same place when it is chosen again', () => {
    const anchor = block(300, 420);
    const belowY = 420 + 64 + DETAIL_CARD.gap;
    const room = bottom - belowY;
    expect(detailCardPlacement({ anchor, area: AREA, contentHeight: room - 10 }).side).toBe('below');
    const p = detailCardPlacement({ anchor, area: AREA, contentHeight: room - 10 + 64 });
    expect(p.side).toBe('right');
    expect(p.height).toBe(room - 10 + 64);
    expect(p.y + p.height).toBeLessThanOrEqual(bottom);
    expect(detailCardPlacement({ anchor, area: AREA, contentHeight: room - 10 + 64, keep: p.side, keepWhole: true })).toEqual(p);
  });

  it('neither below nor beside: above the event in its column, its foot 4 px above it (the 768-px window, the iPad’s day view)', () => {
    // a wide event (the day view) low in the area: no room below, none at the sides
    const area = { x: 0, y: 56, width: 768, height: 900 };
    const anchor = { x: 150, y: 700, width: 600, height: 60 };
    const p = detailCardPlacement({ anchor, area, contentHeight: 400 });
    expect(p).toEqual({ side: 'above', x: 150, y: 700 - DETAIL_CARD.gap - 400, width: 360, height: 400 });
    // the event stays free: the card ends above it
    expect(p.y + p.height).toBeLessThanOrEqual(anchor.y - DETAIL_CARD.gap);
  });

  it('above: the card stands at the event and grows upwards when its content grows (the kept side)', () => {
    const area = { x: 0, y: 56, width: 768, height: 900 };
    const anchor = { x: 150, y: 700, width: 600, height: 60 };
    const open = detailCardPlacement({ anchor, area, contentHeight: 400 });
    expect([open.side, open.y + open.height]).toEqual(['above', 700 - DETAIL_CARD.gap]);
    const grown = detailCardPlacement({ anchor, area, contentHeight: 464, keep: open.side, keepWhole: true });
    expect([grown.side, grown.y, grown.y + grown.height]).toEqual(['above', open.y - 64, 700 - DETAIL_CARD.gap]);
    // a tall event in the middle: no room above (nor below) for the whole card – the middle
    const high = { x: 150, y: 300, width: 600, height: 400 };
    expect(detailCardPlacement({ anchor: high, area, contentHeight: 264 }).side).toBe('center');
  });

  it('the middle (R14-KL-B3): the whole card, not the footprint without its sections – it scrolls only when taller than the area', () => {
    const narrow = { x: 0, y: 56, width: 400, height: 844 };
    const p = detailCardPlacement({ anchor: block(20, 400, 360, 60), area: narrow, contentHeight: 600 });
    expect([p.side, p.height, p.y]).toEqual(['center', 600, 56 + (844 - 600) / 2]);
    const tall = detailCardPlacement({ anchor: block(20, 400, 360, 60), area: narrow, contentHeight: 2000 });
    expect([tall.side, tall.y, tall.height]).toEqual(['center', top, 844 - 16]);
  });

  it('every place, for a shorter and a taller card, lies wholly inside the area', () => {
    const area = { x: 40, y: 60, width: 900, height: 600 };
    for (const contentHeight of [300, 364])
      for (let x = 0; x < 1000; x += 53)
        for (let y = 40; y < 700; y += 47) {
          const p = detailCardPlacement({ anchor: { x, y, width: 420, height: 48 }, area, contentHeight });
          expect(p.y).toBeGreaterThanOrEqual(area.y + 8 - 1e-9);
          expect(p.y + p.height).toBeLessThanOrEqual(area.y + area.height - 8 + 1e-9);
          expect(p.x + p.width).toBeLessThanOrEqual(area.x + area.width - 8 + 1e-9);
        }
  });
});
