// "Aktuelle KW" button (r12s/p06): when the board's corner cell turns into the button, and on which side the pager shows it.

import { describe, expect, it } from 'vitest';

import {
  ALIGN_END_AIR,
  ALIGN_EXACT_PX,
  ALIGN_FACE_MOUSE,
  ALIGN_FACE_TOUCH,
  ALIGN_GAP,
  ALIGN_SHOW_DELAY_MS,
  ALIGN_SHOW_PX,
  alignButtonPlace,
  cornerCue,
  CUE_ABOVE,
  CUE_BELOW,
  CUE_HYSTERESIS_PX,
  CUE_IN_VIEW,
  CUE_MIN_SHARE,
  CUE_OFFSET,
  cueShowsPill,
  CURRENT_WEEK_FADE_MS,
  currentWeekAlign,
  currentWeekCue,
  pagerCueSide,
  PHONE_TITLE_LEAST,
  phoneTitlePlace,
  WEEK_CHEVRON_TIGHT_GAP,
  WEEK_EYEBROW_W,
  WEEK_FACE_PAD,
  weekChevronPlace,
  weekTitleChevron,
} from '../../src/core/layout/currentWeekCue';
import { CALENDAR_HEAD, monoWidth } from '../../src/core/layout/calendarHead';

// current week: row from 1000 to 1400 (400 px), viewport 800 px high
const TOP = 1000;
const H = 400;
const VH = 800;
const NEED = CUE_MIN_SHARE * Math.min(H, VH); // 100 px

describe('currentWeekCue', () => {
  it('row fully in view: in view', () => {
    expect(currentWeekCue(TOP, H, 900, VH, CUE_IN_VIEW)).toBe(CUE_IN_VIEW);
  });

  it('scrolled into the future until less than a quarter of the row shows: the week lies above', () => {
    // visible part = 1400 - scrollY
    expect(currentWeekCue(TOP, H, 1400 - NEED, VH, CUE_IN_VIEW)).toBe(CUE_IN_VIEW);
    expect(currentWeekCue(TOP, H, 1400 - NEED + 1, VH, CUE_IN_VIEW)).toBe(CUE_ABOVE);
    expect(currentWeekCue(TOP, H, 5000, VH, CUE_IN_VIEW)).toBe(CUE_ABOVE);
  });

  it('scrolled into the past until the row has left the bottom edge: the week lies below', () => {
    // visible part = scrollY + VH - 1000
    expect(currentWeekCue(TOP, H, 1000 - VH + NEED, VH, CUE_IN_VIEW)).toBe(CUE_IN_VIEW);
    expect(currentWeekCue(TOP, H, 1000 - VH + NEED - 1, VH, CUE_IN_VIEW)).toBe(CUE_BELOW);
    expect(currentWeekCue(TOP, H, 0, VH, CUE_IN_VIEW)).toBe(CUE_BELOW);
  });

  it('hysteresis: once shown, the button stays until the week shows clearly again', () => {
    const edge = 1400 - NEED; // exactly the threshold while in view
    expect(currentWeekCue(TOP, H, edge, VH, CUE_ABOVE)).toBe(CUE_ABOVE);
    expect(currentWeekCue(TOP, H, edge - CUE_HYSTERESIS_PX + 1, VH, CUE_ABOVE)).toBe(CUE_ABOVE);
    expect(currentWeekCue(TOP, H, edge - CUE_HYSTERESIS_PX, VH, CUE_ABOVE)).toBe(CUE_IN_VIEW);
    // and below
    const low = 1000 - VH + NEED;
    expect(currentWeekCue(TOP, H, low, VH, CUE_BELOW)).toBe(CUE_BELOW);
    expect(currentWeekCue(TOP, H, low + CUE_HYSTERESIS_PX, VH, CUE_BELOW)).toBe(CUE_IN_VIEW);
  });

  it('a row taller than the viewport needs a quarter of the viewport, not of the row', () => {
    // row 2000 px high from 1000: in view while 200 px of it remain
    expect(currentWeekCue(1000, 2000, 3000 - 200, VH, CUE_IN_VIEW)).toBe(CUE_IN_VIEW);
    expect(currentWeekCue(1000, 2000, 3000 - 199, VH, CUE_IN_VIEW)).toBe(CUE_ABOVE);
    // the row fills the whole viewport: in view
    expect(currentWeekCue(1000, 2000, 1500, VH, CUE_ABOVE)).toBe(CUE_IN_VIEW);
  });

  it('a short row counts as back in view once fully visible, even below the hysteresis margin', () => {
    expect(currentWeekCue(1000, 20, 900, VH, CUE_ABOVE)).toBe(CUE_IN_VIEW);
    expect(currentWeekCue(1000, 20, 1016, VH, CUE_IN_VIEW)).toBe(CUE_ABOVE);
  });

  it('unknown geometry counts as in view (no button before the first layout)', () => {
    expect(currentWeekCue(0, 0, 0, VH, CUE_ABOVE)).toBe(CUE_IN_VIEW);
    expect(currentWeekCue(TOP, H, 0, 0, CUE_ABOVE)).toBe(CUE_IN_VIEW);
    expect(currentWeekCue(TOP, Number.NaN, 0, VH, CUE_ABOVE)).toBe(CUE_IN_VIEW);
  });

  it('the fade stays within the 160 ms of the order', () => {
    expect(CURRENT_WEEK_FADE_MS).toBeGreaterThan(0);
    expect(CURRENT_WEEK_FADE_MS).toBeLessThanOrEqual(160);
  });

  it('r13-g13: a shown align button counts as in view – no hysteresis margin towards the pill', () => {
    const edge = 1400 - NEED;
    expect(currentWeekCue(TOP, H, edge, VH, CUE_OFFSET)).toBe(CUE_IN_VIEW);
    expect(currentWeekCue(TOP, H, edge + 1, VH, CUE_OFFSET)).toBe(CUE_ABOVE);
  });
});

// r13-g13 (G13-E4): aligned = the current week's top flush under the heads (scroll offset = its row's top) within 1 px
const FAR_END = 50_000;

describe('currentWeekAlign', () => {
  it('flush and 1 px off: aligned (no button)', () => {
    expect(currentWeekAlign(TOP, TOP, FAR_END, CUE_IN_VIEW)).toBe(CUE_IN_VIEW);
    expect(currentWeekAlign(TOP, TOP + ALIGN_EXACT_PX, FAR_END, CUE_IN_VIEW)).toBe(CUE_IN_VIEW);
    expect(currentWeekAlign(TOP, TOP - ALIGN_EXACT_PX, FAR_END, CUE_IN_VIEW)).toBe(CUE_IN_VIEW);
    // a shown button goes at 1 px
    expect(currentWeekAlign(TOP, TOP + 1, FAR_END, CUE_OFFSET)).toBe(CUE_IN_VIEW);
  });

  it('3 px off (and more, either way): the button', () => {
    expect(ALIGN_SHOW_PX).toBe(3);
    expect(currentWeekAlign(TOP, TOP + 3, FAR_END, CUE_IN_VIEW)).toBe(CUE_OFFSET);
    expect(currentWeekAlign(TOP, TOP - 3, FAR_END, CUE_IN_VIEW)).toBe(CUE_OFFSET);
    expect(currentWeekAlign(TOP, TOP + 37, FAR_END, CUE_IN_VIEW)).toBe(CUE_OFFSET);
    expect(currentWeekAlign(TOP, TOP - 380, FAR_END, CUE_IN_VIEW)).toBe(CUE_OFFSET);
  });

  it('hysteresis: between 1 and 3 px the last state stays (no flicker at the edge)', () => {
    expect(currentWeekAlign(TOP, TOP + 2, FAR_END, CUE_IN_VIEW)).toBe(CUE_IN_VIEW);
    expect(currentWeekAlign(TOP, TOP + 2, FAR_END, CUE_OFFSET)).toBe(CUE_OFFSET);
    expect(currentWeekAlign(TOP, TOP - 2.5, FAR_END, CUE_OFFSET)).toBe(CUE_OFFSET);
    expect(currentWeekAlign(TOP, TOP + 1.5, FAR_END, CUE_IN_VIEW)).toBe(CUE_IN_VIEW);
  });

  it('end of the range: a week the board cannot bring up to the heads counts as aligned at the largest offset', () => {
    const max = TOP - 100;
    expect(currentWeekAlign(TOP, max, max, CUE_IN_VIEW)).toBe(CUE_IN_VIEW);
    expect(currentWeekAlign(TOP, max - 1, max, CUE_OFFSET)).toBe(CUE_IN_VIEW);
    expect(currentWeekAlign(TOP, max - 3, max, CUE_IN_VIEW)).toBe(CUE_OFFSET);
    // a bounce beyond the end (natively) counts as standing at it
    expect(currentWeekAlign(TOP, max + 40, max, CUE_IN_VIEW)).toBe(CUE_IN_VIEW);
    // a board that cannot scroll at all is always aligned
    expect(currentWeekAlign(TOP, 0, 0, CUE_IN_VIEW)).toBe(CUE_IN_VIEW);
  });

  it('unknown geometry counts as aligned; an unknown largest offset clamps nothing', () => {
    expect(currentWeekAlign(Number.NaN, TOP + 50, FAR_END, CUE_OFFSET)).toBe(CUE_IN_VIEW);
    expect(currentWeekAlign(TOP, Number.NaN, FAR_END, CUE_OFFSET)).toBe(CUE_IN_VIEW);
    expect(currentWeekAlign(TOP, TOP + 37, Number.NaN, CUE_IN_VIEW)).toBe(CUE_OFFSET);
    expect(currentWeekAlign(TOP, TOP + 37, -1, CUE_IN_VIEW)).toBe(CUE_OFFSET);
  });

  it('the button fades in only after 250 ms off (G13-E5)', () => {
    expect(ALIGN_SHOW_DELAY_MS).toBe(250);
  });
});

describe('cornerCue', () => {
  it('out of view: the pill, whatever the alignment', () => {
    expect(cornerCue(TOP, H, 5000, VH, FAR_END, CUE_IN_VIEW)).toBe(CUE_ABOVE);
    expect(cornerCue(TOP, H, 0, VH, FAR_END, CUE_OFFSET)).toBe(CUE_BELOW);
    expect(cueShowsPill(CUE_ABOVE) && cueShowsPill(CUE_BELOW)).toBe(true);
    expect(cueShowsPill(CUE_IN_VIEW) || cueShowsPill(CUE_OFFSET)).toBe(false);
  });

  it('in view: aligned "WOCHE", 37 px into the week the button, flush again "WOCHE"', () => {
    expect(cornerCue(TOP, H, TOP, VH, FAR_END, CUE_IN_VIEW)).toBe(CUE_IN_VIEW);
    expect(cornerCue(TOP, H, TOP + 37, VH, FAR_END, CUE_IN_VIEW)).toBe(CUE_OFFSET);
    expect(cornerCue(TOP, H, TOP + 37, VH, FAR_END, CUE_OFFSET)).toBe(CUE_OFFSET);
    expect(cornerCue(TOP, H, TOP, VH, FAR_END, CUE_OFFSET)).toBe(CUE_IN_VIEW);
  });

  it('coming back from the pill into view but not flush: the button (the pill\'s hysteresis decides first)', () => {
    const back = 1400 - NEED - CUE_HYSTERESIS_PX;
    expect(cornerCue(TOP, H, back + 1, VH, FAR_END, CUE_ABOVE)).toBe(CUE_ABOVE);
    expect(cornerCue(TOP, H, back, VH, FAR_END, CUE_ABOVE)).toBe(CUE_OFFSET);
  });

  it('unknown geometry: aligned (no button before the first layout)', () => {
    expect(cornerCue(TOP, 0, TOP + 37, VH, FAR_END, CUE_OFFSET)).toBe(CUE_IN_VIEW);
    expect(cornerCue(TOP, H, TOP + 37, 0, FAR_END, CUE_OFFSET)).toBe(CUE_IN_VIEW);
  });
});

describe('alignButtonPlace', () => {
  const TOUCH = 44;
  const inside = (p: ReturnType<typeof alignButtonPlace>, cornerW: number) => {
    expect(p.hitLeft).toBeGreaterThanOrEqual(0);
    expect(p.hitLeft + p.hitW).toBeLessThanOrEqual(cornerW);
    expect(p.faceLeft).toBeGreaterThanOrEqual(p.hitLeft);
    expect(p.faceLeft + p.face).toBeLessThanOrEqual(p.hitLeft + p.hitW);
  };

  it('mouse, 104-px corner (KW 88 + margin 16): beside "WOCHE", 22 × 22 face = hit', () => {
    const p = alignButtonPlace(104, 16, false, TOUCH);
    expect(p).toEqual({ beside: true, faceLeft: 16 + WEEK_EYEBROW_W + ALIGN_GAP, face: ALIGN_FACE_MOUSE, hitLeft: 16 + WEEK_EYEBROW_W + ALIGN_GAP, hitW: ALIGN_FACE_MOUSE });
    expect(p.faceLeft + p.face).toBeLessThanOrEqual(104 - ALIGN_END_AIR);
    inside(p, 104);
  });

  it('touch, 104-px corner: beside "WOCHE", 28-px face in a 44-px hit area that ends at the first lane', () => {
    const p = alignButtonPlace(104, 16, true, TOUCH);
    expect(p.beside).toBe(true);
    expect(p.face).toBe(ALIGN_FACE_TOUCH);
    expect(p.hitW).toBe(TOUCH);
    expect(p.hitLeft + p.hitW).toBe(104);
    expect(p.faceLeft).toBeGreaterThanOrEqual(16 + WEEK_EYEBROW_W + 4);
    inside(p, 104);
  });

  it('narrow KW column (iPad portrait: 56 + margin 8): the button in the place of "WOCHE", hit 44 from the left edge', () => {
    const p = alignButtonPlace(64, 8, true, TOUCH);
    expect(p).toEqual({ beside: false, faceLeft: 8, face: ALIGN_FACE_TOUCH, hitLeft: 0, hitW: TOUCH });
    inside(p, 64);
    inside(alignButtonPlace(56, 8, true, TOUCH), 56);
  });

  it('the frozen 88-px pane of a board that scrolls sideways: no room beside "WOCHE" – the button takes its place', () => {
    const mouse = alignButtonPlace(88, 16, false, TOUCH);
    expect(mouse.beside).toBe(false);
    expect(mouse.faceLeft).toBe(16);
    inside(mouse, 88);
    const touch = alignButtonPlace(88, 16, true, TOUCH);
    expect(touch.beside).toBe(false);
    inside(touch, 88);
  });
});

// r14-nf (E63, R14-HW-G3): the ˅ of the calendar's title at „WOCHE“ and at the phone's week title
describe('weekChevronPlace (the corner)', () => {
  it('wide corner (104): beside the word, 16 px, 10 after it, the face 8 px beyond it', () => {
    expect(weekChevronPlace(104, 16)).toEqual({ beside: true, size: CALENDAR_HEAD.titleChevron, gap: CALENDAR_HEAD.titleGap, facePad: WEEK_FACE_PAD });
    expect(CALENDAR_HEAD.titleChevron).toBe(16);
    expect(CALENDAR_HEAD.titleGap).toBe(10);
  });

  it('the align button stands over it (the arrow`s middle lies in the button`s face, mouse and touch)', () => {
    const c = weekChevronPlace(104, 16);
    const middle = 16 + WEEK_EYEBROW_W + c.gap + c.size / 2;
    for (const touch of [false, true]) {
      const a = alignButtonPlace(104, 16, touch, 44);
      expect(a.beside).toBe(true);
      expect(middle).toBeGreaterThan(a.faceLeft + 6);
      expect(middle).toBeLessThan(a.faceLeft + a.face - 6);
    }
  });

  it('the frozen pane of a wide board (88): still beside, 4 px after the word – the stroke keeps 6 px to the face`s end, the face ends with the pane (R14-NF-B1)', () => {
    const c = weekChevronPlace(88, 16);
    expect(c).toEqual({ beside: true, size: CALENDAR_HEAD.titleChevron, gap: WEEK_CHEVRON_TIGHT_GAP, facePad: 3 });
    const end = 16 + WEEK_EYEBROW_W + c.gap + c.size;
    expect(end + c.facePad).toBe(88 - ALIGN_END_AIR);
    // lucide's stroke: from 6 to 18 of the 24 units of its box, its round end half a stroke (1 of 24) further
    expect(end + c.facePad - (end - c.size * (5 / 24))).toBeGreaterThanOrEqual(6);
  });

  it('in every corner the arrow`s box lies inside the face and the corner (R14-NF-B1: never a negative rim)', () => {
    for (let w = 56; w <= 140; w++) {
      const left = w < 80 ? 8 : 16;
      const c = weekChevronPlace(w, left);
      expect(c.facePad, String(w)).toBeGreaterThanOrEqual(0);
      if (c.beside) expect(left + WEEK_EYEBROW_W + c.gap + c.size + c.facePad, String(w)).toBeLessThanOrEqual(w - ALIGN_END_AIR);
    }
  });

  it('narrow corner (64, frozen 56): 9 px beside the word are too few – 12 px in a second line', () => {
    for (const w of [64, 56]) expect(weekChevronPlace(w, 8)).toEqual({ beside: false, size: 12, gap: 0, facePad: WEEK_FACE_PAD });
  });
});

describe('weekTitleChevron (the phone`s week title)', () => {
  /** MobileBoard: the title's room between the arrows, or beside „Aktuelle KW“ (its place 58, its room 82, on both sides). */
  const room = (w: number, cue: boolean) => (cue ? w - 2 * (58 + 82) : w - 2 * (8 + 44));

  it('in the current week it stands at 390, 360 and 320', () => {
    for (const w of [390, 360, 320]) expect(weekTitleChevron(true, room(w, false)), String(w)).toBe(true);
  });

  it('beside „Aktuelle KW“: at 390 and 375 it stands, at 360 and 320 it gives way', () => {
    expect([390, 375, 360, 320].map((w) => weekTitleChevron(false, room(w, true)))).toEqual([true, true, false, false]);
  });

  it('one answer per width: room enough for „KW 1“ alone is not enough (R14-NF-B2)', () => {
    const { titleGap, titleChevron } = CALENDAR_HEAD;
    const need = (label: string) => monoWidth(label, 18) + titleGap + titleChevron + WEEK_FACE_PAD;
    expect(need('KW 1')).toBeLessThanOrEqual(room(360, true));
    expect(weekTitleChevron(false, need('KW 1'))).toBe(false);
    expect(weekTitleChevron(false, need('KW 53') - 1)).toBe(false);
    expect(weekTitleChevron(false, need('KW 53'))).toBe(true);
  });

  it('the title`s face (8 px beyond its content) keeps 4 px to the pill where it stands', () => {
    for (const w of [375, 390]) {
      const content = 5 * 18 * 0.6 + CALENDAR_HEAD.titleGap + CALENDAR_HEAD.titleChevron;
      const face = (w - content) / 2 - WEEK_FACE_PAD;
      expect(face - (58 + 74)).toBeGreaterThanOrEqual(4);
    }
  });
});

// r14-kw (R14-NF-B3): „KW 50“ beside „Aktuelle KW“ at 320 px had 40 px and needs 54
describe('phoneTitlePlace (the phone`s week title beside „Aktuelle KW“)', () => {
  const room = (w: number) => w - 2 * (58 + 82);

  it('from 360 px on nothing moves', () => {
    for (const w of [360, 375, 390, 440, 744]) expect(phoneTitlePlace(room(w))).toEqual({ room: room(w), away: 0 });
  });

  it('below it keeps the room of 360 px: the widest title and its range in numbers, 8 px beside the pill and before the other arrow', () => {
    for (const w of [320, 330, 344, 359]) {
      const p = phoneTitlePlace(room(w));
      expect(p.room).toBe(PHONE_TITLE_LEAST);
      expect(p.room).toBeGreaterThanOrEqual(monoWidth('KW 53', 18));
      // the pill stands at the left from 58 to 132: the title begins 8 px after it and ends before the right arrow
      const left = w / 2 + p.away - p.room / 2;
      expect(left).toBeCloseTo(58 + 82, 6);
      expect(left + p.room).toBeLessThanOrEqual(w - 8 - 44);
    }
  });
});

describe('pagerCueSide', () => {
  it('on the current week: no button', () => {
    expect(pagerCueSide('2026-W41', '2026-W41')).toBeUndefined();
  });

  it('fixed header arrows (left = previous week): in the future the button sits left, in the past right', () => {
    expect(pagerCueSide('2026-W43', '2026-W41')).toBe('left');
    expect(pagerCueSide('2026-W39', '2026-W41')).toBe('right');
  });

  it('the side depends on the weeks only, not on the drag edge setting (P06-B1): far away the same sides', () => {
    // weekEdgeDirection is no input any more; the two weeks alone decide, however far apart
    expect(pagerCueSide.length).toBe(2);
    expect(pagerCueSide('2027-W20', '2026-W41')).toBe('left');
    expect(pagerCueSide('2026-W02', '2026-W41')).toBe('right');
  });

  it('across the turn of the year', () => {
    expect(pagerCueSide('2027-W01', '2026-W53')).toBe('left');
    expect(pagerCueSide('2026-W52', '2027-W02')).toBe('right');
  });
});
