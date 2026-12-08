// r14-gf7 (Robin N215-6 „das größte Problem, dass es nicht ganz unten in der Ecke ist … wie bei Google … in jedem Format“; Auftrag
// runde14-1.0.1 Paket GF7 requirement 2): the floating „+“ in the corner – Material's 16 px, on the safe area's edge where the
// system keeps a zone at the bottom, never the margin on top of the zone (core/layout/fabCorner.ts).

import { describe, expect, it } from 'vitest';

import { contentWithBarRoom, FAB_MARGIN, FAB_SIZE, FAB_TOAST_GAP, fabAboveSafeArea, fabBottom, fabCoverShift, fabRight, fabToastInset } from '@/core/layout/fabCorner';

describe('fabBottom: the button’s foot above the window’s bottom edge', () => {
  it('without a system zone (web, Android without gesture bar) Material’s 16 px', () => {
    expect(FAB_MARGIN).toBe(16);
    expect(fabBottom(0)).toBe(16);
  });

  it('with a home indicator on the zone’s edge: iPad 20, iPhone 34 – never 16 or 20 on top of it', () => {
    expect(fabBottom(20)).toBe(20);
    expect(fabBottom(34)).toBe(34);
    expect(fabBottom(21)).toBe(21);
    // a zone below the margin keeps the margin
    expect(fabBottom(8)).toBe(16);
  });

  it('reads nonsense insets as none', () => {
    expect(fabBottom(-5)).toBe(16);
    expect(fabBottom(Number.NaN)).toBe(16);
    expect(fabBottom(Number.POSITIVE_INFINITY)).toBe(16);
  });

  it('is lower than before r14-gf7 (20 px above the safe area) in every format', () => {
    for (const inset of [0, 20, 21, 34, 48]) expect(fabBottom(inset), `inset ${inset}`).toBeLessThan(20 + inset);
  });
});

describe('fabAboveSafeArea and fabToastInset: what Toast adds the safe area to', () => {
  it('the foot above the zone: 16 without one, 0 where the zone is higher than the margin', () => {
    expect(fabAboveSafeArea(0)).toBe(16);
    expect(fabAboveSafeArea(8)).toBe(8);
    expect(fabAboveSafeArea(20)).toBe(0);
    expect(fabAboveSafeArea(34)).toBe(0);
  });

  it('the toast 12 px above the button: inset + safe area = the button’s top + 12', () => {
    for (const inset of [0, 8, 20, 34]) {
      const top = fabBottom(inset) + FAB_SIZE;
      expect(fabToastInset(inset) + inset, `inset ${inset}`).toBe(top + FAB_TOAST_GAP);
    }
    expect(fabToastInset(0)).toBe(16 + 56 + 12);
  });

  it('a scroll bar at the foot lifts the toast with the button; a negative one counts as none', () => {
    expect(fabToastInset(0, 15)).toBe(16 + 15 + 56 + 12);
    expect(fabToastInset(34, 15)).toBe(15 + 56 + 12);
    expect(fabToastInset(0, -3)).toBe(fabToastInset(0));
  });
});

// Nachbesserung r14-gf7 (R14-GF7-G2): one corner for the board and the calendar – 16 px beside the scroll bar (web with classic bars:
// 10 px; floating bars and natively 0), and beside the open details overlay 16 px from the overlay's edge, the bar under it not
// counted again (before: 26 or 31 px beside the overlay, and the board 31 against the calendar's 26)
describe('fabRight and fabCoverShift: the pair’s right edge', () => {
  it('16 px from the edge of what the view shows: beside a 10-px bar 26, without one 16', () => {
    expect(fabRight()).toBe(16);
    expect(fabRight(0)).toBe(16);
    expect(fabRight(10)).toBe(26);
    expect(fabRight(-4)).toBe(16);
  });

  it('beside the overlay: the right edge stands cover + 16 from the view’s edge, with or without a bar', () => {
    for (const bar of [0, 10, 15]) {
      for (const cover of [280, 320, 400]) {
        expect(fabRight(bar) + fabCoverShift(cover, bar), `bar ${bar}, cover ${cover}`).toBe(cover + FAB_MARGIN);
      }
    }
  });

  it('no shift without an overlay; never a shift to the right', () => {
    expect(fabCoverShift(0, 10)).toBe(0);
    expect(fabCoverShift(0)).toBe(0);
    expect(fabCoverShift(6, 10)).toBe(0);
    expect(fabCoverShift(Number.NaN, 10)).toBe(0);
  });
});

// r14-kl (Paket KL requirement 2): the calendar's content where no pair keeps its room (the mouse from 768 px) – 1536 px of hours in a
// 600 px body, 88 px of room (fabScrollReserve at the web: 16 + 56 + 16)
describe('contentWithBarRoom: the scroll content while the „Löschen“ bar stands', () => {
  const H = 1536;
  const V = 600;
  const ROOM = 88;

  it('at rest the content as it is – the view unchanged where nothing is lifted', () => {
    expect(contentWithBarRoom(H, ROOM, V, false, 0)).toBe(H);
    expect(contentWithBarRoom(H, ROOM, V, false, H - V)).toBe(H);
  });

  it('while the bar stands the room below the end: the last hour scrolls clear above the bar', () => {
    expect(contentWithBarRoom(H, ROOM, V, true, 0)).toBe(H + ROOM);
    expect(contentWithBarRoom(H, ROOM, V, true, H - V + ROOM)).toBe(H + ROOM);
  });

  it('after the release the room stays while the view reaches into it, and goes once the view lies above it (no pull under the finger)', () => {
    expect(contentWithBarRoom(H, ROOM, V, false, H - V + 40)).toBe(H + ROOM);
    expect(contentWithBarRoom(H, ROOM, V, false, H - V + 1)).toBe(H + ROOM);
    expect(contentWithBarRoom(H, ROOM, V, false, H - V + 0.5)).toBe(H);
    expect(contentWithBarRoom(H, ROOM, V, false, H - V - 10)).toBe(H);
  });

  it('where a pair keeps its room already (room 0) nothing is added', () => {
    expect(contentWithBarRoom(H, 0, V, true, H - V)).toBe(H);
    expect(contentWithBarRoom(H, Number.NaN, V, true, 0)).toBe(H);
  });

  // Nachbesserung r14-kl (R14-KL-B2): „Zeitbereiche“ with the mouse fits its body (702 of 702 px) – lifting gave it 88 px more and a
  // scroll bar it does not have at rest
  it('a content that fits its view gains no room: no scroll bar only while lifted', () => {
    expect(contentWithBarRoom(702, ROOM, 702, true, 0)).toBe(702);
    expect(contentWithBarRoom(650, ROOM, 702, true, 0)).toBe(702 - 52);
    // one that scrolls at rest by a single pixel gains it
    expect(contentWithBarRoom(703, ROOM, 702, true, 0)).toBe(703 + ROOM);
  });
});
