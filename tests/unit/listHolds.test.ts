// r13-k2 (Auftrag runde13-kleinpaket Paket K2, K-E2, AS-32 (b) Robin N094): holds in the phone's gap model (listReflow
// holdAboveTarget). The section under the finger only ever widens around it at a target change (its top never moves down, its
// bottom never moves up); what lies below stays unless the new gap is taller than what the old one gives back. A simulation of the
// hand of r12-p13 gripDrag (one look, one re-grab) on the page of R13-U9-B3 reproduces today's misses and shows the hits with holds
// – and why a full hold (every section keeps all it showed) is not enough for „Klettern“ → „Sa“.

import { describe, expect, it } from 'vitest';

import { holdAboveTarget, makeReflowSpec, type ReflowSpec, reflowSectionGrowth, reflowSectionShift, releasedGrowth, releasedShift, withoutHolds } from '../../src/core/layout/listReflow';
import { listHitTest, type ListGeometry } from '../../src/core/physics/listHitTest';
import { HYSTERESIS_PX, INSERT_DEADZONE_PX } from '../../src/core/physics/hitTest';
import { mulberry32 } from '../../src/core/store/seed';

const SPACING = 8;

// --- the page of R13-U9-B3 (screen y = content y, scroll 0), numbers as the browser shows them at rest -------------------------
// 0 Freunde (two cards of 44, „Kino mit Tom“ first) · Sport „Wochentage“: 1 Mo (with the panel's head), 2 Di (Klettern),
// 3 Mi, 4 Do, 5 Fr (Yoga), 6 Sa, 7 So · 8 Medizin. A compartment section is the 4-px gap above its frame and the frame (the first
// one the panel's head instead); an empty frame is
// the 20-px row (list 12), a card in a frame 62 (frame 70); a gap in a frame is 62 (an empty one opens to 70, a filled one to 140).
const NAMES = ['Freunde', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So', 'Medizin'];
const TOPS = [95, 256, 320, 394, 418, 442, 516, 540, 576];
const HEIGHTS = [149, 64, 74, 24, 24, 74, 24, 24, 149];
const OFFSETS = [44, 48, 8, 8, 8, 8, 8, 8, 44];
const CARD_HS = [[44, 44], [], [62], [], [], [62], [], [], [44, 44]];
const EMPTY_HS = [48, 12, 12, 12, 12, 12, 12, 12, 48];
const GEOM: ListGeometry = {
  tops: TOPS,
  heights: HEIGHTS,
  count: NAMES.length,
  listOffset: 44,
  listOffsets: OFFSETS,
  cardYs: CARD_HS.map((hs) => hs.map((_, i) => hs.slice(0, i).reduce((a, h) => a + h + SPACING, 0))),
  cardHs: CARD_HS,
  cardCounts: CARD_HS.map((hs) => hs.length),
};
const gapFor = (section: number, src: [number, number]) => (section === 0 || section === 8 ? 44 : section === src[0] ? CARD_HS[src[0]][src[1]] : 62);
const specFor = (src: [number, number], dst: number, idx: number) =>
  makeReflowSpec(GEOM.cardHs, GEOM.cardCounts, GEOM.count, src[0], src[1], dst, idx, gapFor(dst, src), SPACING, 48, EMPTY_HS);

const shownTop = (i: number, s: ReflowSpec) => TOPS[i] + reflowSectionShift(i, s);
const shownHeight = (i: number, s: ReflowSpec) => HEIGHTS[i] + reflowSectionGrowth(i, s);
/** The frame of compartment section `i` as drawn (top, height): below the panel's head for Mo, below the 4-px gap for the others. */
function frame(i: number, s: ReflowSpec): { y: number; h: number } {
  const above = i === 1 ? 44 : 4;
  return { y: shownTop(i, s) + above, h: shownHeight(i, s) - above };
}

/** A full hold (every section above the target keeps all it showed): the literal reading of „behält seine Höhe“, for comparison. */
function fullHold(prev: ReflowSpec, next: ReflowSpec): ReflowSpec {
  const b = next.dstSection;
  if (b < 0) return next;
  const holds: number[] = [];
  for (let i = 0; i < b; i++) holds.push(Math.max(0, reflowSectionGrowth(i, prev) - reflowSectionGrowth(i, withoutHolds(next))));
  return { ...next, holds };
}

type Rule = 'heute' | 'halten' | 'vollHalten';

/**
 * The hand of r12-p13 gripDrag at the phone: grip, look at the target (its frame's centre now), 30 moves there, one more look, 10
 * moves on to it, release. Each move hit-tests the shown layout as the controller does (hysteresis, dead zone, nearest) and sets
 * the next spec by `rule`. Returns the section released in and the target frame's top and bottom at each change of target.
 */
function grip(rule: Rule, src: [number, number], gripY: number, target: number): { landed: string; spec: ReflowSpec } {
  let spec = specFor(src, src[0], src[1]);
  let cur = { section: src[0], index: src[1] };
  const step = (y: number) => {
    const hit = listHitTest(y, GEOM, spec, cur.section, cur.index, HYSTERESIS_PX, INSERT_DEADZONE_PX, true);
    if (hit.section === cur.section && hit.index === cur.index) return;
    cur = hit;
    const next = specFor(src, hit.section, hit.index);
    spec = rule === 'heute' ? next : rule === 'halten' ? holdAboveTarget(spec, next) : fullHold(spec, next);
  };
  const move = (a: number, b: number, n: number) => {
    for (let i = 1; i <= n; i++) step(a + ((b - a) * i) / n);
  };
  const look = () => {
    const f = frame(target, spec);
    return f.y + f.h / 2;
  };
  const first = look();
  move(gripY, first, 30);
  move(first, look(), 10);
  return { landed: NAMES[cur.section], spec };
}

// grips: „Kino mit Tom“ (Freunde, first card: 139…183), „Klettern“ (Di: 328…390)
const H1 = { src: [0, 0] as [number, number], grip: 161, target: 3 }; // Freunde → Mi below the filled Di
const H2 = { src: [2, 0] as [number, number], grip: 359, target: 6 }; // Klettern → Sa below the filled Fr
const H3 = { src: [2, 0] as [number, number], grip: 359, target: 3 }; // Klettern → Mi right below its own (control)

describe('r13-k2 · the hand of gripDrag on the page of R13-U9-B3', () => {
  it('the model is the browser: rest frames as measured (Mo@300+20 Di@324+70 Mi@398+20 … Sa@520+20)', () => {
    const rest = specFor([2, 0], 2, 0);
    expect([1, 2, 3, 4, 5, 6, 7].map((i) => `${NAMES[i]}@${frame(i, rest).y}+${frame(i, rest).h}`).join(' ')).toBe('Mo@300+20 Di@324+70 Mi@398+20 Do@422+20 Fr@446+70 Sa@520+20 So@544+20');
  });

  it('today (no holds) the hand misses as in the browser: „Freunde“ → Do instead of Mi, „Klettern“ → So instead of Sa; the control hits', () => {
    expect(grip('heute', H1.src, H1.grip, H1.target).landed).toBe('Do');
    expect(grip('heute', H2.src, H2.grip, H2.target).landed).toBe('So');
    expect(grip('heute', H3.src, H3.grip, H3.target).landed).toBe('Mi');
  });

  it('with holds (holdAboveTarget) every way lands in its compartment', () => {
    expect(grip('halten', H1.src, H1.grip, H1.target).landed).toBe('Mi');
    expect(grip('halten', H2.src, H2.grip, H2.target).landed).toBe('Sa');
    expect(grip('halten', H3.src, H3.grip, H3.target).landed).toBe('Mi');
  });

  it('a full hold (each section keeps all it showed) misses „Klettern“ → „Sa“: every compartment passed pushes the aim further down', () => {
    expect(grip('vollHalten', H1.src, H1.grip, H1.target).landed).toBe('Mi');
    expect(grip('vollHalten', H2.src, H2.grip, H2.target).landed).toBe('Fr');
  });

  it('the ghost lands without the holds (withoutHolds); the commit’s rebase lets them go: what the new layout carries is the offset without them', () => {
    const { spec } = grip('halten', H1.src, H1.grip, H1.target);
    expect(spec.holds?.some((h) => h > 0)).toBe(true);
    const free = withoutHolds(spec);
    expect(free.holds).toBeUndefined();
    expect(free).toEqual(specFor(H1.src, spec.dstSection, spec.dstIndex));
    // a spec without holds stays the same object
    expect(withoutHolds(free)).toBe(free);
    // the rebase (useMobileDrag dataCommitted, reflowTo): a view moves its base by its old offset less its part of the released holds
    // – exactly the offset without holds, which the new rest layout carries (new rest = old rest + offset without holds)
    const rebase: ReflowSpec = { ...specFor(H1.src, -1, -1), released: spec.holds };
    for (let i = 0; i < NAMES.length; i++) {
      expect(reflowSectionShift(i, rebase)).toBe(0);
      expect(reflowSectionGrowth(i, rebase)).toBe(0);
      expect(reflowSectionShift(i, spec) - releasedShift(i, rebase), `${NAMES[i]}: shift`).toBe(reflowSectionShift(i, free));
      expect(reflowSectionGrowth(i, spec) - releasedGrowth(i, rebase), `${NAMES[i]}: growth`).toBe(reflowSectionGrowth(i, free));
    }
    // without holds nothing is released
    expect(releasedShift(5, specFor(H1.src, -1, -1))).toBe(0);
    expect(releasedGrowth(2, specFor(H1.src, -1, -1))).toBe(0);
  });
});

describe('r13-k2 · holdAboveTarget', () => {
  it('from a filled compartment into the empty one below: the empty one grows upwards into the gap’s place, the one the gap leaves keeps the rest', () => {
    // the gap in Di (Freunde's card), then the finger enters Mi
    const inDi = specFor([0, 0], 2, 0);
    const next = holdAboveTarget(inDi, specFor([0, 0], 3, 0));
    // Di gives back its gap (70) but Mi takes 50: Di keeps 20
    expect(next.holds).toEqual([0, 0, 20, 0]);
    expect(frame(2, next).h).toBe(90);
    // Mi: its top 50 higher, its bottom where it was; everything below stays
    expect(frame(3, next).y).toBe(frame(3, inDi).y - 50);
    expect(frame(3, next).y + frame(3, next).h).toBe(frame(3, inDi).y + frame(3, inDi).h);
    for (const i of [4, 5, 6, 7, 8]) expect(shownTop(i, next)).toBe(shownTop(i, inDi));
  });

  it('on into the next empty one: the held room stays where it is (Di keeps its 20), the empty one left closes to its row', () => {
    const inMi = holdAboveTarget(specFor([0, 0], 2, 0), specFor([0, 0], 3, 0));
    const next = holdAboveTarget(inMi, specFor([0, 0], 4, 0));
    expect(next.holds).toEqual([0, 0, 20, 0, 0]);
    expect(frame(2, next).h).toBe(90);
    expect(frame(3, next).h).toBe(20);
    expect(frame(4, next).y + frame(4, next).h).toBe(frame(4, inMi).y + frame(4, inMi).h);
  });

  it('moving up again (Do → Mi): the room held in Di above stays while the finger is below it – Mi keeps its top and grows downwards', () => {
    const inMi = holdAboveTarget(specFor([0, 0], 2, 0), specFor([0, 0], 3, 0));
    const inDo = holdAboveTarget(inMi, specFor([0, 0], 4, 0));
    const back = holdAboveTarget(inDo, specFor([0, 0], 3, 0));
    expect(back.holds).toEqual([0, 0, 20, 0]);
    expect(frame(3, back).y).toBe(frame(3, inDo).y);
    expect(frame(3, back).y + frame(3, back).h).toBeGreaterThan(frame(3, inDo).y + frame(3, inDo).h);
    // the counter case down (Mi → Do) without a need: the held room goes as before (nothing above Mi held when Do took as much)
    expect(holdAboveTarget(specFor([0, 0], 3, 0), specFor([0, 0], 4, 0)).holds).toBeUndefined();
  });

  it('from an empty compartment into a filled one below: no hold, the rest below moves down by the larger gap (20)', () => {
    const inMi = specFor([2, 0], 3, 0);
    const next = holdAboveTarget(inMi, specFor([2, 0], 5, 0));
    expect(next.holds).toBeUndefined();
    for (const i of [6, 7, 8]) expect(shownTop(i, next)).toBe(shownTop(i, inMi) + 20);
  });

  it('the source left downwards closes when the target below takes as much (the gap slides, nothing held)', () => {
    const lift = specFor([2, 0], 2, 0);
    const next = holdAboveTarget(lift, specFor([2, 0], 3, 0));
    expect(next.holds).toBeUndefined();
    expect(frame(2, next).h).toBe(20);
    expect(shownTop(4, next)).toBe(shownTop(4, lift));
  });

  it('the same target with a smaller gap (a later measurement): the target keeps its own growth, its bottom stays', () => {
    const big = specFor([0, 0], 3, 0); // Mi with a 62-px gap
    const smaller = makeReflowSpec(GEOM.cardHs, GEOM.cardCounts, GEOM.count, 0, 0, 3, 0, 52, SPACING, 48, EMPTY_HS);
    const next = holdAboveTarget(big, smaller);
    expect(next.holds?.[3]).toBe(10);
    expect(shownTop(3, next) + shownHeight(3, next)).toBe(shownTop(3, big) + shownHeight(3, big));
  });

  it('without a target nothing is held; a spec without holds counts as before', () => {
    const rest = specFor([2, 0], -1, -1);
    expect(holdAboveTarget(specFor([2, 0], 5, 0), rest)).toBe(rest);
    const plain = specFor([0, 0], 5, 0);
    expect(reflowSectionShift(6, { ...plain, holds: [] })).toBe(reflowSectionShift(6, plain));
    // holds count in growth and in the shift of every section below them
    const held: ReflowSpec = { ...plain, holds: [0, 0, 7, 0, 5] };
    expect(reflowSectionGrowth(2, held)).toBe(reflowSectionGrowth(2, plain) + 7);
    expect(reflowSectionShift(3, held)).toBe(reflowSectionShift(3, plain) + 7);
    expect(reflowSectionShift(6, held)).toBe(reflowSectionShift(6, plain) + 12);
  });

  it('random pages and walks: the section under the finger never moves away (top never down, bottom never up), nothing above it grows, holds ≥ 0', () => {
    const rnd = mulberry32(13);
    for (let page = 0; page < 60; page++) {
      const n = 3 + Math.floor(rnd() * 7);
      const hs: number[][] = [];
      for (let s = 0; s < n; s++) {
        const c = Math.floor(rnd() * 3);
        const list: number[] = [];
        for (let k = 0; k < c; k++) list.push(30 + Math.floor(rnd() * 50));
        hs.push(list);
      }
      if (!hs.some((l) => l.length > 0)) hs[0].push(44);
      const counts = hs.map((l) => l.length);
      // an empty list is never taller than a card (the narrow row 12, a list 30 ≤ the least card), as on the page
      const empty = hs.map(() => (rnd() < 0.5 ? 12 : 30));
      const floors = hs.map(() => (rnd() < 0.3 ? 60 : 0));
      const srcS = hs.findIndex((l) => l.length > 0);
      const srcI = Math.floor(rnd() * hs[srcS].length);
      // the gap in the source's own section is the card itself (its placeholder measures it), elsewhere any landed height
      const gaps = hs.map((_, s) => (s === srcS ? hs[srcS][srcI] : 30 + Math.floor(rnd() * 60)));
      const make = (d: number, i: number) => makeReflowSpec(hs, counts, n, srcS, srcI, d, i, gaps[d] ?? 44, SPACING, 48, empty, floors);
      // rest tops of a stack with 12 px between sections (only differences matter)
      const restH = hs.map((l, s) => (l.length === 0 ? empty[s] : Math.max(floors[s], l.reduce((a, h) => a + h, 0) + SPACING * (l.length - 1))) + 53);
      const restTop: number[] = [];
      restH.forEach((_, s) => restTop.push(s === 0 ? 0 : restTop[s - 1] + restH[s - 1] + 12));
      const top = (s: number, sp: ReflowSpec) => restTop[s] + reflowSectionShift(s, sp);
      const bottom = (s: number, sp: ReflowSpec) => top(s, sp) + restH[s] + reflowSectionGrowth(s, sp);
      let spec = make(srcS, srcI);
      for (let k = 0; k < 25; k++) {
        const d = Math.floor(rnd() * n);
        const idx = Math.floor(rnd() * (counts[d] + 1));
        const next = holdAboveTarget(spec, make(d, idx));
        expect(top(d, next), `page ${page} step ${k}: top of ${d}`).toBeLessThanOrEqual(top(d, spec) + 1e-9);
        expect(bottom(d, next), `page ${page} step ${k}: bottom of ${d}`).toBeGreaterThanOrEqual(bottom(d, spec) - 1e-9);
        for (let i = 0; i < d; i++) expect(reflowSectionGrowth(i, next), `page ${page} step ${k}: ${i} above ${d}`).toBeLessThanOrEqual(reflowSectionGrowth(i, spec) + 1e-9);
        for (const h of next.holds ?? []) expect(h).toBeGreaterThanOrEqual(0);
        expect((next.holds ?? []).length).toBeLessThanOrEqual(d + 1);
        spec = next;
      }
    }
  });
});

// --- R13-U11-B1 after r13-k2: a card that lands smaller in another column (its label does not apply there) ----------------------
// Phone page: 0 column A (the labelled source, 48, and a card of 44), 1 column B („Laufen“, „Schwimmen“, „Radfahren“, 44 each),
// 2 column C (one card). The placeholders measure the card as it lands: 48 in A (with its label line), 30 in B and C (without).
describe('R13-U11-B1 · holdAboveTarget with a card that lands smaller in another column', () => {
  const HS = [[48, 44], [44, 44, 44], [44]];
  const COUNTS = HS.map((l) => l.length);
  const GAPS = [48, 30, 30];
  const REST_H = HS.map((l) => l.reduce((a, h) => a + h, 0) + SPACING * (l.length - 1) + 53);
  const REST_TOP = [0, REST_H[0] + 12, REST_H[0] + 12 + REST_H[1] + 12];
  const make = (d: number, i: number) => makeReflowSpec(HS, COUNTS, 3, 0, 0, d, i, GAPS[d], SPACING, 48);
  const top = (s: number, sp: ReflowSpec) => REST_TOP[s] + reflowSectionShift(s, sp);
  const bottom = (s: number, sp: ReflowSpec) => top(s, sp) + REST_H[s] + reflowSectionGrowth(s, sp);

  it('into column B: the 18 px the card loses are B’s own room at its bottom, nothing is held above – the gap stands where the card lands', () => {
    const lift = make(0, 0);
    const next = holdAboveTarget(lift, make(1, 0));
    expect(next.holds).toEqual([0, 18]);
    // B: its bottom stays, its top rises (the source closes in full above it)
    expect(bottom(1, next)).toBe(bottom(1, lift));
    expect(top(1, next)).toBe(top(1, lift) - 48 - SPACING);
    // the ghost lands without the holds: B's own room does not shift B, so the ghost lands in the gap as drawn
    expect(reflowSectionShift(1, withoutHolds(next))).toBe(reflowSectionShift(1, next));
    // the commit's rebase lets the room go: B and its cards keep their place, only C below rises by the 18 px
    const rebase: ReflowSpec = { ...next, dstSection: -1, released: next.holds };
    expect(releasedShift(1, rebase)).toBe(0);
    expect(releasedGrowth(1, rebase)).toBe(18);
    expect(releasedShift(2, rebase)).toBe(18);
  });

  it('on between „Laufen“ and „Schwimmen“: the room stays B’s own, B’s bottom stays', () => {
    const inB = holdAboveTarget(make(0, 0), make(1, 0));
    const next = holdAboveTarget(inB, make(1, 1));
    expect(next.holds).toEqual([0, 18]);
    expect(bottom(1, next)).toBe(bottom(1, inB));
  });

  it('through B on into C: the room goes along with the gap – C keeps it as its own, B holds none (so C does not slide after the drop)', () => {
    const inB = holdAboveTarget(make(0, 0), make(1, 3));
    expect(inB.holds).toEqual([0, 18]);
    const inC = holdAboveTarget(inB, make(2, 0));
    expect(inC.holds).toEqual([0, 0, 18]);
    // the section under the finger only widens: C's top rises, its bottom stays
    expect(bottom(2, inC)).toBe(bottom(2, inB));
    expect(top(2, inC)).toBeLessThan(top(2, inB));
    expect(reflowSectionShift(2, withoutHolds(inC))).toBe(reflowSectionShift(2, inC));
    // straight from A into C: the same
    const direct = holdAboveTarget(make(0, 0), make(2, 0));
    expect(direct.holds).toEqual([0, 0, 18]);
    expect(bottom(2, direct)).toBe(bottom(2, make(0, 0)));
    // back up into B (the finger above C again): B takes the gap downwards, nothing is held, nothing is owed after a drop there
    expect(holdAboveTarget(inC, make(1, 2)).holds).toBeUndefined();
  });

  it('a gap that grows (an undated card into a weekday compartment) is not touched: nothing held, the rest below moves down', () => {
    const grows = (d: number, i: number) => makeReflowSpec(HS, COUNTS, 3, 1, 0, d, i, d === 1 ? 44 : 62, SPACING, 48);
    const lift = grows(1, 0);
    const next = holdAboveTarget(lift, grows(2, 0));
    expect(next.holds).toBeUndefined();
  });
});
