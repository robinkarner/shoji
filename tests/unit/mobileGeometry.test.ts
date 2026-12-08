import { describe, expect, it } from 'vitest';

import { makeReflowSpec, reflowCardShift, reflowGapTop, reflowSectionGrowth, reflowSectionShift, type ReflowSpec } from '../../src/core/layout/listReflow';
import { buildPageGeom, closeSourceSpec, MOBILE_PAGE, type PageGeom, phoneFreeWidth, weekStripPlace } from '../../src/core/layout/mobileGeometry';
import { HYSTERESIS_PX, INSERT_DEADZONE_PX } from '../../src/core/physics/hitTest';
import { listHitTest } from '../../src/core/physics/listHitTest';

// Handy-Seite wie MobilePage: Abschnitt = Kopf 44 + Liste (Abstand 8, leer = „+“-Feld 48) + Rahmen 1 + Polster 8 unten
const M = MOBILE_PAGE;
const PAD_BOTTOM = 9;
const WEEK = '2026-W41';

interface Card {
  id: string;
  h: number;
}

/** Seite aus Kasterl-Höhen je Abschnitt; Ids `s-i` bleiben beim „Commit“ am Kasterl (wie MobilePage: Höhen je Id). */
function cardsOf(lists: number[][]): Card[][] {
  return lists.map((l, s) => l.map((h, i) => ({ id: `${s}-${i}`, h })));
}

/** Was MobilePage per onLayout meldet: Abschnittshöhen je Spalte und Kasterl-Höhen je Id. */
function measured(cards: Card[][], collapsed: Record<string, boolean> = {}): { sectionH: Map<string, number>; cardH: Map<string, number> } {
  const sectionH = new Map<string, number>();
  const cardH = new Map<string, number>();
  cards.forEach((l, s) => {
    const listH = l.length === 0 ? M.emptyListH : l.reduce((a, c) => a + c.h, 0) + (l.length - 1) * M.cardGap;
    sectionH.set(`col${s}`, M.headerH + (collapsed[`col${s}`] ? 0 : listH) + PAD_BOTTOM);
    for (const c of l) cardH.set(c.id, c.h);
  });
  return { sectionH, cardH };
}

/** Ruhe-Geometrie der Seite über buildPageGeom (vollständig gemessen). */
function geomOf(cards: Card[][], collapsed: Record<string, boolean> = {}): PageGeom {
  const columns = cards.map((_, s) => ({ id: `col${s}` }));
  const lists = new Map(cards.map((l, s) => [`col${s}`, l] as const));
  const { sectionH, cardH } = measured(cards, collapsed);
  return buildPageGeom(WEEK, columns, lists, collapsed, sectionH, cardH);
}

/** Lage je Kasterl-Id in Inhaltskoordinaten; `spec` = angezeigte Versätze (null = Ruhe). */
function cardPositions(cards: Card[][], g: PageGeom, spec: ReflowSpec | null, skipId = ''): Map<string, number> {
  const out = new Map<string, number>();
  cards.forEach((l, s) =>
    l.forEach((c, i) => {
      if (c.id === skipId || i >= g.cardCounts[s]) return;
      const dy = spec ? reflowSectionShift(s, spec) + reflowCardShift(s, i, spec) : 0;
      out.set(c.id, g.tops[s] + g.listOffset + g.cardYs[s][i] + dy);
    }),
  );
  return out;
}

/** Element von `src` an `dst` verschieben (Index ohne die Quelle gezählt) – der Datenstand nach dem Drop-Commit. */
function moved(cards: Card[][], src: [number, number], dst: [number, number]): Card[][] {
  const after = cards.map((l) => l.slice());
  const [c] = after[src[0]].splice(src[1], 1);
  after[dst[0]].splice(dst[1], 0, c);
  return after;
}

/** Landeposition des Ghosts wie useMobileDrag.settle: Oberkante der Lücke im Zielabschnitt (angezeigtes Layout). */
function landing(g: PageGeom, spec: ReflowSpec): number {
  const dst = spec.dstSection;
  const gapTop = reflowGapTop(g.cardHs[dst], g.cardCounts[dst], dst === spec.srcSection ? spec.srcIndex : -1, spec.dstIndex, spec.spacing);
  return g.tops[dst] + reflowSectionShift(dst, spec) + g.listOffset + gapTop;
}

/** Angezeigtes Layout mit `spec` muss gleich dem Layout nach dem Commit sein (Landung, alle Kasterl, Abschnitte). */
function expectGapMatchesCommit(cards: Card[][], collapsed: Record<string, boolean>, src: [number, number], spec: ReflowSpec): void {
  const g = geomOf(cards, collapsed);
  const dst: [number, number] = [spec.dstSection, spec.dstIndex];
  const after = moved(cards, src, dst);
  const g2 = geomOf(after, collapsed);
  const id = cards[src[0]][src[1]].id;
  expect(landing(g, spec)).toBeCloseTo(g2.tops[dst[0]] + g2.listOffset + g2.cardYs[dst[0]][dst[1]], 6);
  const shown = cardPositions(cards, g, spec, id);
  const rest = cardPositions(after, g2, null, id);
  expect(shown.size).toBe(rest.size);
  for (const [cid, y] of shown) expect(y, cid).toBeCloseTo(rest.get(cid)!, 6);
  for (let s = 0; s < g.count; s++) {
    expect(g.tops[s] + reflowSectionShift(s, spec)).toBeCloseTo(g2.tops[s], 6);
    expect(g.heights[s] + reflowSectionGrowth(s, spec)).toBeCloseTo(g2.heights[s], 6);
  }
}

describe('buildPageGeom – Ruhe-Geometrie der Handy-Seite', () => {
  const columns = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const lists = new Map([
    ['a', [{ id: 'a0' }, { id: 'a1' }]],
    ['b', []],
    ['c', [{ id: 'c0' }]],
  ]);
  const sectionH = new Map([
    ['a', 44 + 44 + 8 + 60 + 9],
    ['b', 44 + 48 + 9],
    ['c', 44 + 44 + 9],
  ]);
  const cardH = new Map([
    ['a0', 44],
    ['a1', 60],
    ['c0', 44],
  ]);

  it('summiert Abschnitte und Kasterl auf (Innenabstand, Abstände, Kopf als listOffset)', () => {
    const g = buildPageGeom(WEEK, columns, lists, {}, sectionH, cardH);
    expect(g).toEqual({
      week: WEEK,
      columnIds: ['a', 'b', 'c'],
      tops: [8, 8 + 165 + 12, 8 + 165 + 12 + 101 + 12],
      heights: [165, 101, 97],
      count: 3,
      listOffset: 44,
      cardYs: [[0, 52], [], [0]],
      cardHs: [[44, 60], [], [44]],
      cardCounts: [2, 0, 1],
    });
  });

  it('noch nicht gemessene Kasterl: Höhe NaN, jede Lage dahinter NaN; der Index zählt mit', () => {
    const g = buildPageGeom(WEEK, columns, lists, {}, sectionH, new Map([['c0', 44]]));
    expect(g.cardYs[0][0]).toBe(0);
    expect(g.cardHs[0][0]).toBeNaN();
    expect(g.cardYs[0][1]).toBeNaN();
    expect(g.cardHs[0][1]).toBeNaN();
    expect(g.cardCounts[0]).toBe(2);
    // andere Abschnitte bleiben unberührt (die Abschnittshöhe ist gemessen)
    expect(g.cardYs[2]).toEqual([0]);
    expect(g.tops[2]).toBe(8 + 165 + 12 + 101 + 12);
  });

  it('noch nicht gemessener Abschnitt: kein Ziel (Höhe 0), alles darunter unbekannt', () => {
    const partial = new Map([
      ['a', 165],
      ['c', 97],
    ]);
    const g = buildPageGeom(WEEK, columns, lists, {}, partial, cardH);
    expect(g.tops[0]).toBe(8);
    expect(g.heights[0]).toBe(165);
    expect(g.tops[1]).toBe(8 + 165 + 12);
    expect(g.heights[1]).toBe(0);
    expect(g.tops[2]).toBeNaN();
    expect(g.heights[2]).toBe(0);
    // Kasterl darunter sind trotzdem relativ zur Liste bekannt
    expect(g.cardYs[2]).toEqual([0]);
  });

  it('eingeklappt: Höhe 0 und keine Kasterl, der Kopf zählt in der Summe weiter', () => {
    const folded = new Map(sectionH).set('a', 44 + 9);
    const g = buildPageGeom(WEEK, columns, lists, { a: true }, folded, cardH);
    expect(g.heights).toEqual([0, 101, 97]);
    expect(g.tops).toEqual([8, 8 + 53 + 12, 8 + 53 + 12 + 101 + 12]);
    expect(g.cardYs[0]).toEqual([]);
    expect(g.cardCounts).toEqual([0, 0, 1]);
  });

  it('ohne Listen (Woche ohne Elemente) und mit eigenen Maßen', () => {
    const g = buildPageGeom(WEEK, columns, undefined, {}, sectionH, cardH, { padTop: 0, sectionGap: 4, headerH: 30, cardGap: 2, emptyListH: 20 });
    expect(g.cardCounts).toEqual([0, 0, 0]);
    expect(g.cardYs).toEqual([[], [], []]);
    expect(g.tops).toEqual([0, 165 + 4, 165 + 4 + 101 + 4]);
    expect(g.listOffset).toBe(30);
    const none = buildPageGeom(WEEK, [], lists, {}, sectionH, cardH);
    expect(none).toMatchObject({ count: 0, tops: [], heights: [], columnIds: [] });
  });

  it('Reihenfolge und Umfang kommen aus den Spalten (ausgeblendete fehlen, Listen anderer Spalten zählen nicht)', () => {
    const g = buildPageGeom(WEEK, [{ id: 'c' }, { id: 'a' }], lists, {}, sectionH, cardH);
    expect(g.columnIds).toEqual(['c', 'a']);
    expect(g.tops).toEqual([8, 8 + 97 + 12]);
    expect(g.cardCounts).toEqual([1, 2]);
    expect(g.count).toBe(2);
  });
});

// Simulation des Handy-Controllers gegen den Kern (aus der Phase-B-Scratch-Simulation): Geometrie über buildPageGeom,
// Hit-Test wie useMobileDrag.hit, Landeposition wie settle(). Nach dem Commit (Element verschoben, neu gemessen) muss
// jedes Kasterl und jeder Abschnitt dort liegen, wo die Lücke es angezeigt hat – sonst springt der Ruhe-Reset beim Drop.
describe('federnde Lücke am Handy = Layout nach dem Commit (Plan §6.3)', () => {
  const LISTS = [[44, 60, 44], [44, 60, 44], [60, 44], [], [44]];
  const CARDS = cardsOf(LISTS);

  /** Drag entlang `path` (y in Inhaltskoordinaten, Finger) mit Ziel = Quelle beim Lift; liefert die letzte Spec. */
  function drag(cards: Card[][], collapsed: Record<string, boolean>, src: [number, number], path: number[]): ReflowSpec {
    const g = geomOf(cards, collapsed);
    const ghostH = cards[src[0]][src[1]].h;
    const specFor = (s: number, i: number) => makeReflowSpec(g.cardHs, g.cardCounts, g.count, src[0], src[1], s, i, ghostH, M.cardGap, M.emptyListH);
    let cur = { section: src[0], index: src[1] };
    let spec = specFor(src[0], src[1]);
    for (const y of path) {
      const r = listHitTest(y, g, spec, cur.section, cur.index, HYSTERESIS_PX, INSERT_DEADZONE_PX, true);
      if (r.section === cur.section && r.index === cur.index) continue;
      cur = r;
      spec = specFor(r.section, r.index);
    }
    return spec;
  }

  it('Spaltenwechsel abwärts', () => {
    const g = geomOf(CARDS);
    const y0 = g.tops[0] + M.headerH + g.cardYs[0][1] + 30;
    const spec = drag(CARDS, {}, [0, 1], Array.from({ length: 80 }, (_, k) => y0 + k * 4));
    expect(spec.dstSection).toBeGreaterThan(0);
    expectGapMatchesCommit(CARDS, {}, [0, 1], spec);
  });

  it('leerer Abschnitt als Ziel: die Lücke ersetzt das „+“-Feld', () => {
    const g = geomOf(CARDS);
    const y0 = g.tops[2] + M.headerH + 20;
    // angezeigt rückt Abschnitt 3 um die geschlossene Quelle (60 + 8) hoch
    const yEmpty = g.tops[3] + M.headerH + 24 - (60 + M.cardGap);
    const spec = drag(CARDS, {}, [2, 0], Array.from({ length: 60 }, (_, k) => y0 + ((yEmpty + 40 - y0) * (k + 1)) / 60));
    expect(spec.dstSection).toBeGreaterThanOrEqual(2);
    expectGapMatchesCommit(CARDS, {}, [2, 0], spec);
  });

  it('Umsortieren im selben Abschnitt und Spaltenwechsel aufwärts', () => {
    const g = geomOf(CARDS);
    for (const [src, dy] of [
      [[1, 0], 70],
      [[1, 2], -60],
      [[4, 0], -400],
      [[0, 2], -100],
    ] as [[number, number], number][]) {
      const y0 = g.tops[src[0]] + M.headerH + g.cardYs[src[0]][src[1]] + 20;
      const spec = drag(CARDS, {}, src, Array.from({ length: 50 }, (_, k) => y0 + (dy * (k + 1)) / 50));
      expectGapMatchesCommit(CARDS, {}, src, spec);
    }
  });

  it('über einen eingeklappten Abschnitt hinweg: er ist kein Ziel und verschiebt sich nur mit', () => {
    const collapsed = { col2: true };
    const g = geomOf(CARDS, collapsed);
    const y0 = g.tops[1] + M.headerH + g.cardYs[1][2] + 20;
    const yEnd = g.tops[4] + M.headerH + 30;
    const spec = drag(CARDS, collapsed, [1, 2], Array.from({ length: 60 }, (_, k) => y0 + ((yEnd - y0) * (k + 1)) / 60));
    expect(spec.dstSection).toBeGreaterThan(2);
    // die Kasterl des eingeklappten Abschnitts sind nicht gerendert (cardCounts 0) und zählen im Vergleich nicht
    expect(g.heights[2]).toBe(0);
    expectGapMatchesCommit(CARDS, collapsed, [1, 2], spec);
  });

  it('alle Ziele aller Quellen: angezeigtes Layout == Layout nach dem Commit', () => {
    const g = geomOf(CARDS);
    let n = 0;
    CARDS.forEach((l, ss) =>
      l.forEach((c, si) => {
        CARDS.forEach((dl, ds) => {
          const dstCount = dl.length - (ds === ss ? 1 : 0);
          for (let di = 0; di <= dstCount; di++) {
            const spec = makeReflowSpec(g.cardHs, g.cardCounts, g.count, ss, si, ds, di, c.h, M.cardGap, M.emptyListH);
            expectGapMatchesCommit(CARDS, {}, [ss, si], spec);
            n++;
          }
        });
      }),
    );
    expect(n).toBeGreaterThan(50);
  });
});

describe('closeSourceSpec – Drop während des Blätterns: die alte Seite gibt ihr Kasterl ab', () => {
  const LISTS = [[44, 60, 44], [60], [], [44, 44]];
  const CARDS = cardsOf(LISTS);

  it('neue Ruhe (Quelle entfernt) = alte Ruhe + Versatz, für jede Quelle', () => {
    const g = geomOf(CARDS);
    let n = 0;
    CARDS.forEach((l, ss) =>
      l.forEach((c, si) => {
        const spec = closeSourceSpec(g.cardHs, g.cardCounts, g.count, ss, si, M.cardGap, M.emptyListH);
        expect(spec).toMatchObject({ srcSection: ss, srcIndex: si, dstSection: ss });
        const after = CARDS.map((x) => x.filter((y) => y.id !== c.id));
        const g2 = geomOf(after);
        const shown = cardPositions(CARDS, g, spec, c.id);
        const rest = cardPositions(after, g2, null);
        expect(shown.size).toBe(rest.size);
        for (const [cid, y] of shown) expect(y, `${c.id} → ${cid}`).toBeCloseTo(rest.get(cid)!, 6);
        for (let s = 0; s < g.count; s++) {
          expect(g.tops[s] + reflowSectionShift(s, spec)).toBeCloseTo(g2.tops[s], 6);
          expect(g.heights[s] + reflowSectionGrowth(s, spec)).toBeCloseTo(g2.heights[s], 6);
        }
        n++;
      }),
    );
    expect(n).toBe(6);
  });

  it('ohne gültige Quelle (Quelle auf einer anderen Seite, veralteter Index): Ruhe-Layout', () => {
    const g = geomOf(CARDS);
    for (const [s, i] of [
      [-1, -1],
      [2, 0],
      [0, 3],
      [9, 0],
    ]) {
      const spec = closeSourceSpec(g.cardHs, g.cardCounts, g.count, s, i, M.cardGap, M.emptyListH);
      expect(spec.dstSection).toBe(-1);
      for (let sec = 0; sec < g.count; sec++) {
        expect(reflowSectionShift(sec, spec)).toBe(0);
        expect(reflowSectionGrowth(sec, spec)).toBe(0);
        for (let k = 0; k < g.cardCounts[sec]; k++) expect(reflowCardShift(sec, k, spec)).toBe(0);
      }
    }
  });
});

describe('weekStripPlace and phoneFreeWidth (r14-hw, E38: the strips of the neighbour weeks only while dragging)', () => {
  const W = 44;
  it('at rest each strip stands wholly beyond its edge and lies over nothing: the whole page is free for the elements', () => {
    expect(weekStripPlace(-1, 0, W)).toEqual({ shift: -44, cover: 0 });
    expect(weekStripPlace(1, 0, W)).toEqual({ shift: 44, cover: 0 });
    expect(phoneFreeWidth(390, weekStripPlace(1, 0, W).cover)).toBe(390);
    // before r14-hw 20 px of each strip stood over the page at rest (EDGE.restWidth): 350 of 390 px were free
    expect(phoneFreeWidth(390, 20)).toBe(350);
  });

  it('slid in it lies over the edge (44 px), never beside: the page keeps its width, nothing on it moves', () => {
    expect(weekStripPlace(-1, 1, W)).toEqual({ shift: 0, cover: 44 });
    expect(weekStripPlace(1, 1, W)).toEqual({ shift: 0, cover: 44 });
    expect(phoneFreeWidth(390, 44)).toBe(302);
  });

  it('in between it moves with the spring, clamped (an overshoot never pulls it into the page)', () => {
    expect(weekStripPlace(1, 0.5, W)).toEqual({ shift: 22, cover: 22 });
    expect(weekStripPlace(-1, 0.25, W).shift).toBe(-33);
    expect(weekStripPlace(1, 1.08, W)).toEqual({ shift: 0, cover: 44 });
    expect(weekStripPlace(-1, -0.1, W)).toEqual({ shift: -44, cover: 0 });
    expect(phoneFreeWidth(60, 44)).toBe(0);
  });
});
