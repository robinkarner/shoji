import { describe, expect, it } from 'vitest';

import { REST_REFLOW, makeReflowSpec, reflowGapTop, reflowSectionShift, type ReflowSpec } from '../../src/core/layout/listReflow';
import { HYSTERESIS_PX, INSERT_DEADZONE_PX } from '../../src/core/physics/hitTest';
import { insertionIndex } from '../../src/core/physics/insertionIndex';
import { listHitTest, listInsertIndex, sectionAtY, type ListGeometry, type ListHit } from '../../src/core/physics/listHitTest';
import { mulberry32 } from '../../src/core/store/seed';

/** Folge von y-Werten abspielen und die Wechsel zählen (wie ein Drag Frame für Frame). */
function play(ys: number[], step: (y: number, current: number) => number, start: number): { changes: number[]; last: number } {
  let current = start;
  const changes: number[] = [];
  for (const y of ys) {
    const next = step(y, current);
    if (next !== current) changes.push(next);
    current = next;
  }
  return { changes, last: current };
}

describe('sectionAtY – Abschnitt mit Hysterese', () => {
  // Handy: Abschnitte untereinander mit 12 px Abstand
  const tops = [0, 112, 300];
  const heights = [100, 176, 80];

  it('Eintritt = enthalten, Lücke ohne nearest = −1', () => {
    expect(sectionAtY(50, tops, heights, 3, -1, HYSTERESIS_PX, false)).toBe(0);
    expect(sectionAtY(112, tops, heights, 3, -1, HYSTERESIS_PX, false)).toBe(1);
    expect(sectionAtY(106, tops, heights, 3, -1, HYSTERESIS_PX, false)).toBe(-1);
    expect(sectionAtY(500, tops, heights, 3, -1, HYSTERESIS_PX, false)).toBe(-1);
  });

  it('Austritt erst 8 px hinter der Grenze', () => {
    expect(sectionAtY(108, tops, heights, 3, 0, HYSTERESIS_PX, false)).toBe(0);
    expect(sectionAtY(108.5, tops, heights, 3, 0, HYSTERESIS_PX, false)).toBe(-1);
    expect(sectionAtY(120.5, tops, heights, 3, 0, HYSTERESIS_PX, false)).toBe(1);
    expect(sectionAtY(104, tops, heights, 3, 1, HYSTERESIS_PX, false)).toBe(1);
    expect(sectionAtY(103.5, tops, heights, 3, 1, HYSTERESIS_PX, false)).toBe(-1);
  });

  it('Zittern ±3 px an einer Abschnittsgrenze → 0 Wechsel', () => {
    // anliegende Abschnitte (ohne Lücke)
    const t = [0, 100];
    const h = [100, 100];
    const first = play([50, 97, 100, 103, 99, 102, 97, 103, 100], (y, c) => sectionAtY(y, t, h, 2, c, HYSTERESIS_PX, false), -1);
    expect(first.changes).toEqual([0]);
    // nach dem Wechsel in Abschnitt 1 zittert der Zeiger um die neue Lage
    const second = play([109, 106, 112, 103, 109, 105, 111], (y, c) => sectionAtY(y, t, h, 2, c, HYSTERESIS_PX, false), 0);
    expect(second.changes).toEqual([1]);
  });

  it('nearest: Lücke gehört zum nächsten Abschnitt, Grenze = Lückenmitte (106) + 8 px', () => {
    expect(sectionAtY(105, tops, heights, 3, -1, HYSTERESIS_PX, true)).toBe(0);
    expect(sectionAtY(106, tops, heights, 3, -1, HYSTERESIS_PX, true)).toBe(1);
    expect(sectionAtY(114, tops, heights, 3, 0, HYSTERESIS_PX, true)).toBe(0);
    expect(sectionAtY(114.5, tops, heights, 3, 0, HYSTERESIS_PX, true)).toBe(1);
    expect(sectionAtY(98, tops, heights, 3, 1, HYSTERESIS_PX, true)).toBe(1);
    expect(sectionAtY(97.5, tops, heights, 3, 1, HYSTERESIS_PX, true)).toBe(0);
    // Ränder: oberhalb des ersten und unterhalb des letzten Abschnitts
    expect(sectionAtY(-40, tops, heights, 3, -1, HYSTERESIS_PX, true)).toBe(0);
    expect(sectionAtY(900, tops, heights, 3, -1, HYSTERESIS_PX, true)).toBe(2);
    const jitter = play([104, 107, 109, 103, 108, 105], (y, c) => sectionAtY(y, tops, heights, 3, c, HYSTERESIS_PX, true), 0);
    expect(jitter.changes).toEqual([]);
  });

  it('count begrenzt veraltete, zu lange Arrays', () => {
    const staleTops = [0, 112, 300, 400];
    const staleHeights = [100, 176, 80, 500];
    expect(sectionAtY(600, staleTops, staleHeights, 3, -1, HYSTERESIS_PX, false)).toBe(-1);
    expect(sectionAtY(600, staleTops, staleHeights, 3, 3, HYSTERESIS_PX, false)).toBe(-1);
    expect(sectionAtY(600, staleTops, staleHeights, 3, -1, HYSTERESIS_PX, true)).toBe(2);
    expect(sectionAtY(50, staleTops, staleHeights, 9, -1, HYSTERESIS_PX, false)).toBe(0); // count > Länge
    expect(sectionAtY(50, [0], [100, 50], 2, -1, HYSTERESIS_PX, false)).toBe(0); // ungleich lange Arrays
    expect(sectionAtY(150, [0], [100, 50], 2, -1, HYSTERESIS_PX, false)).toBe(-1);
  });

  it('Abschnitte ohne Höhe (noch nicht gemessen) zählen nicht, auch nicht für die Lückenmitte', () => {
    const t = [0, 0, 200];
    const h = [100, 0, 100];
    expect(sectionAtY(0, t, h, 3, -1, 0, false)).toBe(0);
    expect(sectionAtY(149, t, h, 3, -1, 0, true)).toBe(0);
    expect(sectionAtY(150, t, h, 3, -1, 0, true)).toBe(2);
    expect(sectionAtY(50, t, h, 3, 1, 0, false)).toBe(0);
  });

  it('NaN und leere Geometrie → −1', () => {
    expect(sectionAtY(Number.NaN, tops, heights, 3, -1, HYSTERESIS_PX, true)).toBe(-1);
    expect(sectionAtY(10, [], [], 0, -1, HYSTERESIS_PX, true)).toBe(-1);
    expect(sectionAtY(10, tops, heights, 0, 0, HYSTERESIS_PX, true)).toBe(-1);
  });
});

describe('listInsertIndex – Einfügeindex mit Totzone', () => {
  // Liste ab offset 44: Kasterl 0..3 je 40 hoch, Abstand 8 → Mitten 64, 112, 160, 208
  const ys = [0, 48, 96, 144];
  const hs = [40, 40, 40, 40];
  const off = 44;

  it('zählt Mitten oberhalb', () => {
    expect(listInsertIndex(50, off, ys, hs, 4, -1, -1, INSERT_DEADZONE_PX)).toBe(0);
    expect(listInsertIndex(100, off, ys, hs, 4, -1, -1, INSERT_DEADZONE_PX)).toBe(1);
    expect(listInsertIndex(500, off, ys, hs, 4, -1, -1, INSERT_DEADZONE_PX)).toBe(4);
  });

  it('wechselt erst 4 px hinter der Nachbar-Mitte (beide Richtungen)', () => {
    expect(listInsertIndex(115, off, ys, hs, 4, -1, 1, INSERT_DEADZONE_PX)).toBe(1);
    expect(listInsertIndex(116, off, ys, hs, 4, -1, 1, INSERT_DEADZONE_PX)).toBe(2);
    expect(listInsertIndex(109, off, ys, hs, 4, -1, 2, INSERT_DEADZONE_PX)).toBe(2);
    expect(listInsertIndex(108, off, ys, hs, 4, -1, 2, INSERT_DEADZONE_PX)).toBe(1);
  });

  it('Zittern ±3 px um eine Nachbar-Mitte → 0 Wechsel; 4 px dahinter → Wechsel', () => {
    const jitter = play([112, 109, 115, 110, 114, 111, 113], (y, c) => listInsertIndex(y, off, ys, hs, 4, -1, c, INSERT_DEADZONE_PX), 1);
    expect(jitter.changes).toEqual([]);
    const cross = play([112, 115, 116, 113, 110], (y, c) => listInsertIndex(y, off, ys, hs, 4, -1, c, INSERT_DEADZONE_PX), 1);
    expect(cross.changes).toEqual([2]);
  });

  it('gehobenes Kasterl (skip) zählt nicht mit', () => {
    expect(listInsertIndex(200, off, ys, hs, 4, 1, -1, INSERT_DEADZONE_PX)).toBe(2);
    expect(listInsertIndex(500, off, ys, hs, 4, 1, -1, INSERT_DEADZONE_PX)).toBe(3);
    expect(listInsertIndex(50, off, ys, hs, 1, 0, -1, INSERT_DEADZONE_PX)).toBe(0);
  });

  it('count begrenzt; Löcher am Listenende (noch nicht gemeldet) gelten als unterhalb', () => {
    expect(listInsertIndex(500, off, ys, hs, 2, -1, -1, INSERT_DEADZONE_PX)).toBe(2);
    const holey: number[] = [0, 48];
    holey.length = 4;
    // Datenindex direkt hinter dem letzten gemessenen Kasterl über y (vor den Löchern)
    expect(listInsertIndex(500, off, holey, hs, 4, -1, -1, INSERT_DEADZONE_PX)).toBe(2);
    expect(listInsertIndex(500, off, holey, hs, 4, -1, 2, INSERT_DEADZONE_PX)).toBe(2);
    expect(listInsertIndex(500, off, holey, hs, 4, -1, 4, INSERT_DEADZONE_PX)).toBe(2);
  });

  it('Loch vor einem gemessenen Kasterl zählt nach Stapelreihenfolge mit (Datenindex wie Reflow und Drop)', () => {
    // MobilePage setzt cardYs.length = cardCount, bevor die neuen Kasterl ihr onLayout melden
    const holeYs: number[] = [0];
    holeYs[2] = 96;
    const holeHs: number[] = [40];
    holeHs[2] = 40;
    // Mitten 64 (Index 0), Loch (Index 1), 160 (Index 2)
    expect(listInsertIndex(500, off, holeYs, holeHs, 3, -1, -1, INSERT_DEADZONE_PX)).toBe(3);
    expect(listInsertIndex(200, off, holeYs, holeHs, 3, -1, -1, INSERT_DEADZONE_PX)).toBe(3);
    expect(listInsertIndex(100, off, holeYs, holeHs, 3, -1, -1, INSERT_DEADZONE_PX)).toBe(1); // vor dem Loch
    expect(listInsertIndex(50, off, holeYs, holeHs, 3, -1, -1, INSERT_DEADZONE_PX)).toBe(0);
    // Totzone an der Mitte hinter dem Loch (160): Index 3 hält bis 156, Index 1 springt erst ab 164 auf 3
    expect(listInsertIndex(157, off, holeYs, holeHs, 3, -1, 3, INSERT_DEADZONE_PX)).toBe(3);
    expect(listInsertIndex(155.5, off, holeYs, holeHs, 3, -1, 3, INSERT_DEADZONE_PX)).toBe(1);
    expect(listInsertIndex(163, off, holeYs, holeHs, 3, -1, 1, INSERT_DEADZONE_PX)).toBe(1);
    expect(listInsertIndex(164, off, holeYs, holeHs, 3, -1, 1, INSERT_DEADZONE_PX)).toBe(3);
    // undefined statt Loch (Kopie per Spread in publishSections) verhält sich gleich
    const spreadYs = [...holeYs];
    const spreadHs = [...holeHs];
    expect(listInsertIndex(500, off, spreadYs, spreadHs, 3, -1, -1, INSERT_DEADZONE_PX)).toBe(3);
    // Reflow und Landeposition rechnen mit demselben Datenindex, ohne NaN
    const spec = makeReflowSpec([holeHs], [3], 1, -1, -1, 0, 3, 40, 8, 0);
    expect(spec.dstIndex).toBe(3);
    expect(reflowGapTop(holeHs, 3, -1, spec.dstIndex, 8)).toBe(96);
  });

  it('entspricht insertionIndex auf den Mitten ohne skip (Zufallsfolgen)', () => {
    const rnd = mulberry32(7);
    for (let run = 0; run < 200; run++) {
      const n = 1 + Math.floor(rnd() * 8);
      const cy: number[] = [];
      const ch: number[] = [];
      let y = 0;
      for (let i = 0; i < n; i++) {
        const h = 32 + Math.floor(rnd() * 40);
        cy.push(y);
        ch.push(h);
        y += h + 8;
      }
      const skip = rnd() < 0.5 ? Math.floor(rnd() * n) : -1;
      const mids: number[] = [];
      for (let i = 0; i < n; i++) if (i !== skip) mids.push(off + cy[i] + ch[i] / 2);
      let a = -1;
      let b = -1;
      for (let s = 0; s < 30; s++) {
        const py = off - 20 + rnd() * (y + 40);
        a = listInsertIndex(py, off, cy, ch, n, skip, a, INSERT_DEADZONE_PX);
        b = insertionIndex(py, mids, b, INSERT_DEADZONE_PX);
        expect(a).toBe(b);
      }
    }
  });
});


describe('listHitTest – Ruhe-Layout (ohne Ziel)', () => {
  // zwei Abschnitte, Kopf 44, Kasterl 40 hoch mit Abstand 8
  const g: ListGeometry = {
    tops: [0, 212],
    heights: [200, 152],
    count: 2,
    listOffset: 44,
    cardYs: [
      [0, 48, 96],
      [0, 48],
    ],
    cardHs: [
      [40, 40, 40],
      [40, 40],
    ],
    cardCounts: [3, 2],
  };

  it('Abschnitt und Index aus einem y', () => {
    expect(listHitTest(50, g, REST_REFLOW, -1, -1, HYSTERESIS_PX, INSERT_DEADZONE_PX, true)).toEqual({ section: 0, index: 0 });
    expect(listHitTest(120, g, REST_REFLOW, -1, -1, HYSTERESIS_PX, INSERT_DEADZONE_PX, true)).toEqual({ section: 0, index: 2 });
    expect(listHitTest(300, g, REST_REFLOW, -1, -1, HYSTERESIS_PX, INSERT_DEADZONE_PX, true)).toEqual({ section: 1, index: 1 });
    expect(listHitTest(300, g, REST_REFLOW, -1, -1, HYSTERESIS_PX, INSERT_DEADZONE_PX, false)).toEqual({ section: 1, index: 1 });
  });

  it('Index behält die Totzone nur im selben Abschnitt', () => {
    // Mitte von Kasterl 1 in Abschnitt 0 liegt bei 44 + 48 + 20 = 112
    expect(listHitTest(114, g, REST_REFLOW, 0, 1, HYSTERESIS_PX, INSERT_DEADZONE_PX, true).index).toBe(1);
    // Abschnittswechsel: Mitte von Kasterl 0 in Abschnitt 1 liegt bei 212 + 44 + 20 = 276; 2 px dahinter zählt sie,
    // weil der alte Index (0 aus Abschnitt 0) im neuen Abschnitt keine Totzone stiftet
    expect(listHitTest(278, g, REST_REFLOW, 0, 0, HYSTERESIS_PX, INSERT_DEADZONE_PX, true)).toEqual({ section: 1, index: 1 });
  });

  it('Quelle aus der Spec ist ausgenommen (Platzhalter ohne Ziel)', () => {
    const spec = makeReflowSpec(g.cardHs, g.cardCounts, g.count, 0, 0, -1, -1, 40, 8, 0);
    expect(listHitTest(190, g, spec, -1, -1, HYSTERESIS_PX, INSERT_DEADZONE_PX, true)).toEqual({ section: 0, index: 2 });
    expect(listHitTest(300, g, spec, -1, -1, HYSTERESIS_PX, INSERT_DEADZONE_PX, true)).toEqual({ section: 1, index: 1 });
  });

  it('leerer Abschnitt → Index 0; kein Abschnitt → −1/−1; fehlende Kartenlisten → Index 0', () => {
    const empty: ListGeometry = { ...g, cardCounts: [3, 0] };
    expect(listHitTest(300, empty, REST_REFLOW, -1, -1, HYSTERESIS_PX, INSERT_DEADZONE_PX, true)).toEqual({ section: 1, index: 0 });
    expect(listHitTest(206, g, REST_REFLOW, -1, -1, 0, INSERT_DEADZONE_PX, false)).toEqual({ section: -1, index: -1 });
    const stale: ListGeometry = { ...g, cardYs: [[0, 48, 96]], cardHs: [[40, 40, 40]] };
    expect(listHitTest(300, stale, REST_REFLOW, -1, -1, HYSTERESIS_PX, INSERT_DEADZONE_PX, true)).toEqual({ section: 1, index: 0 });
  });

  it('Zittern ±3 px an Abschnitts- und Indexgrenze → 0 Wechsel', () => {
    let cur = listHitTest(204, g, REST_REFLOW, -1, -1, HYSTERESIS_PX, INSERT_DEADZONE_PX, true);
    expect(cur).toEqual({ section: 0, index: 3 });
    let changes = 0;
    for (const y of [207, 209, 203, 210, 206, 208]) {
      const next = listHitTest(y, g, REST_REFLOW, cur.section, cur.index, HYSTERESIS_PX, INSERT_DEADZONE_PX, true);
      if (next.section !== cur.section || next.index !== cur.index) changes++;
      cur = next;
    }
    expect(changes).toBe(0);
    // 8 px hinter der Lückenmitte (206 + 8) → Abschnitt 1
    expect(listHitTest(214.5, g, REST_REFLOW, 0, 3, HYSTERESIS_PX, INSERT_DEADZONE_PX, true).section).toBe(1);
  });
});

// Handy-Seite wie MobilePage: Abschnittskopf 44, Liste mit Abstand 8, Polster unten 9, 12 px zwischen Abschnitten
const HEADER = 44;
const SPACING = 8;
const PAD = 9;
const SECTION_GAP = 12;

/** Ruhe-Geometrie aus Kasterl-Höhen je Abschnitt (leere Liste = emptyHeight), wie MobilePage sie meldet. */
function stackGeometry(lists: number[][], emptyHeight: number): ListGeometry {
  const tops: number[] = [];
  const heights: number[] = [];
  const cardYs: number[][] = [];
  let y = 0;
  for (const list of lists) {
    tops.push(y);
    const ys: number[] = [];
    let cy = 0;
    for (const h of list) {
      ys.push(cy);
      cy += h + SPACING;
    }
    cardYs.push(ys);
    const h = HEADER + (list.length === 0 ? emptyHeight : cy - SPACING) + PAD;
    heights.push(h);
    y += h + SECTION_GAP;
  }
  return { tops, heights, count: lists.length, listOffset: HEADER, cardYs, cardHs: lists.map((l) => [...l]), cardCounts: lists.map((l) => l.length) };
}

function specFor(g: ListGeometry, src: readonly [number, number], dst: readonly [number, number], gap: number, emptyHeight: number): ReflowSpec {
  return makeReflowSpec(g.cardHs, g.cardCounts, g.count, src[0], src[1], dst[0], dst[1], gap, SPACING, emptyHeight);
}

/** Mitte der sichtbaren Lücke (Inhaltskoordinate) – dort liegt der Ghost, wenn er genau über seinem Ziel steht. */
function gapCenter(g: ListGeometry, spec: ReflowSpec): number {
  const d = spec.dstSection;
  const skip = d === spec.srcSection ? spec.srcIndex : -1;
  return g.tops[d] + reflowSectionShift(d, spec) + HEADER + reflowGapTop(g.cardHs[d], g.cardCounts[d], skip, spec.dstIndex, SPACING) + spec.gapHeight / 2;
}

/** Drag Frame für Frame wie useMobileDrag: Hit-Test gegen die angezeigte Spec, bei Zielwechsel die neue Spec. */
function startDrag(g: ListGeometry, src: readonly [number, number], gap: number, emptyHeight: number) {
  // Lift: Ziel = Quelle (Lücke an der Quellstelle); Quelle auf einer anderen Seite → noch kein Ziel
  let hit: ListHit = src[0] >= 0 ? { section: src[0], index: src[1] } : { section: -1, index: -1 };
  let spec = specFor(g, src, [hit.section, hit.index], gap, emptyHeight);
  const changes: ListHit[] = [];
  return {
    changes,
    get hit(): ListHit {
      return hit;
    },
    get spec(): ReflowSpec {
      return spec;
    },
    move(y: number): ListHit {
      const h = listHitTest(y, g, spec, hit.section, hit.index, HYSTERESIS_PX, INSERT_DEADZONE_PX, true);
      if (h.section !== hit.section || h.index !== hit.index) {
        changes.push(h);
        hit = h;
        spec = specFor(g, src, [h.section, h.index], gap, emptyHeight);
      }
      return h;
    },
  };
}

/** (Abschnitt, Index) lexikographisch: −1 vorher, 0 gleich, 1 nachher. */
function order(a: ListHit, b: ListHit): number {
  if (a.section !== b.section) return a.section < b.section ? -1 : 1;
  return a.index === b.index ? 0 : a.index < b.index ? -1 : 1;
}

/** Zufällige Handy-Seite mit Quelle (oder ohne, wie nach dem Blättern). */
function randomPage(rnd: () => number): { lists: number[][]; src: [number, number]; emptyHeight: number } {
  const n = 1 + Math.floor(rnd() * 5);
  const lists: number[][] = [];
  for (let s = 0; s < n; s++) lists.push(Array.from({ length: Math.floor(rnd() * 6) }, () => [44, 60, 64, 80][Math.floor(rnd() * 4)]));
  const withCards = lists.map((l, s) => (l.length ? s : -1)).filter((s) => s >= 0);
  let src: [number, number] = [-1, -1];
  if (withCards.length && rnd() < 0.8) {
    const s = withCards[Math.floor(rnd() * withCards.length)];
    src = [s, Math.floor(rnd() * lists[s].length)];
  }
  return { lists, src, emptyHeight: rnd() < 0.5 ? 0 : 48 };
}

describe('listHitTest – angezeigtes Layout (Plan §5.6: sichtbare Nachbar-Mitte)', () => {
  it('Lift ohne Bewegung bleibt an der Quelle: A 60 px gehoben über B/C 44 px', () => {
    const g = stackGeometry([[60, 44, 44]], 48);
    const drag = startDrag(g, [0, 0], 60, 48);
    const cy = HEADER + 30; // Ghost-Mitte genau auf der Quelle (74); B liegt mit Mitte 134 sichtbar darunter
    for (let frame = 0; frame < 5; frame++) expect(drag.move(cy)).toEqual({ section: 0, index: 0 });
    for (const y of [cy + 3, cy - 3, cy + 2, cy - 1]) drag.move(y);
    expect(drag.changes).toEqual([]);
  });

  it('Lift ohne Bewegung ergibt den Quellindex für jedes Kasterl gemischter Höhen', () => {
    const lists = [[44, 60, 44, 80, 44], [64, 44], [], [44, 44, 60], [80]];
    for (const emptyHeight of [0, 48]) {
      const g = stackGeometry(lists, emptyHeight);
      lists.forEach((list, s) =>
        list.forEach((h, i) => {
          const drag = startDrag(g, [s, i], h, emptyHeight);
          const cy = g.tops[s] + HEADER + g.cardYs[s][i] + h / 2;
          for (const y of [cy, cy, cy + 3, cy - 3, cy]) drag.move(y);
          expect(drag.changes).toEqual([]);
          expect(drag.hit).toEqual({ section: s, index: i });
        }),
      );
    }
  });

  it('Ghost auf seiner Lücke hält den Index: 60-px-Ghost bei Index 1 vor 44-px-Kasterln (Lücke 96–156)', () => {
    const g = stackGeometry([[44, 44, 44]], 0);
    const spec = specFor(g, [-1, -1], [0, 1], 60, 0);
    expect(gapCenter(g, spec)).toBe(126);
    for (let y = 96; y <= 156; y++) expect(listHitTest(y, g, spec, 0, 1, HYSTERESIS_PX, INSERT_DEADZONE_PX, true)).toEqual({ section: 0, index: 1 });
  });

  it('Ghost auf der Lücke am Abschnittsende hält den Abschnitt (Lücke 148–192)', () => {
    const g = stackGeometry([[44, 44], [44]], 0);
    expect(g.tops).toEqual([0, 161]);
    const spec = specFor(g, [-1, -1], [0, 2], 44, 0);
    expect(gapCenter(g, spec)).toBe(170);
    for (let y = 148; y <= 192; y++) expect(listHitTest(y, g, spec, 0, 2, HYSTERESIS_PX, INSERT_DEADZONE_PX, true)).toEqual({ section: 0, index: 2 });
    // der nächste Abschnitt beginnt erst hinter der sichtbaren Lückenmitte (201 + 213) / 2 = 207 + 8 px
    expect(listHitTest(215, g, spec, 0, 2, HYSTERESIS_PX, INSERT_DEADZONE_PX, true).section).toBe(0);
    expect(listHitTest(215.5, g, spec, 0, 2, HYSTERESIS_PX, INSERT_DEADZONE_PX, true)).toEqual({ section: 1, index: 0 });
  });

  it('Zufallsseiten: die Lückenmitte ist Fixpunkt des Ziels, Zittern ±3 px → 0 Wechsel', () => {
    const rnd = mulberry32(5);
    for (let run = 0; run < 400; run++) {
      const { lists, src, emptyHeight } = randomPage(rnd);
      const g = stackGeometry(lists, emptyHeight);
      const dS = Math.floor(rnd() * lists.length);
      const dstCount = lists[dS].length - (dS === src[0] ? 1 : 0);
      const gap = src[0] >= 0 && rnd() < 0.7 ? lists[src[0]][src[1]] : 44 + Math.floor(rnd() * 40);
      const spec = specFor(g, src, [dS, Math.floor(rnd() * (dstCount + 1))], gap, emptyHeight);
      const target: ListHit = { section: spec.dstSection, index: spec.dstIndex };
      const c = gapCenter(g, spec);
      expect(listHitTest(c, g, spec, -1, -1, HYSTERESIS_PX, INSERT_DEADZONE_PX, true)).toEqual(target);
      for (const d of [-3, -2, -1, 0, 1, 2, 3]) {
        expect(listHitTest(c + d, g, spec, target.section, target.index, HYSTERESIS_PX, INSERT_DEADZONE_PX, true)).toEqual(target);
      }
    }
  });

  it('Zufallsseiten: Wischen nach unten und zurück wechselt das Ziel monoton, 3 px zurück kippt nie', () => {
    const rnd = mulberry32(23);
    for (let run = 0; run < 150; run++) {
      const { lists, src, emptyHeight } = randomPage(rnd);
      const g = stackGeometry(lists, emptyHeight);
      const last = lists.length - 1;
      const bottom = g.tops[last] + g.heights[last];
      const drag = startDrag(g, src, src[0] >= 0 ? lists[src[0]][src[1]] : 44 + Math.floor(rnd() * 40), emptyHeight);
      for (const dir of [1, -1]) {
        // die offene Lücke schiebt das Seitenende bis zu Lückenhöhe + 8 nach unten
        const from = dir > 0 ? -40 : bottom + 200;
        const to = dir > 0 ? bottom + 200 : -40;
        // Sprung vom Lift an den Startpunkt (kein Wischen): einschwingen lassen, erst danach gilt die Monotonie
        for (let k = 0; k < 3; k++) drag.move(from);
        let prev = drag.hit;
        for (let y = from + dir; dir > 0 ? y <= to : y >= to; y += dir) {
          const before = drag.changes.length;
          const h = drag.move(y);
          if (drag.changes.length === before) continue;
          if (prev.section >= 0) expect(order(h, prev)).toBe(dir);
          // Rückkopplung: die neue Anzeige darf 3 px zurück nicht wieder das alte Ziel liefern
          expect(listHitTest(y - 3 * dir, g, drag.spec, h.section, h.index, HYSTERESIS_PX, INSERT_DEADZONE_PX, true)).toEqual(h);
          prev = h;
        }
        const end = dir > 0 ? { section: last, index: lists[last].length - (src[0] === last ? 1 : 0) } : { section: 0, index: 0 };
        expect(drag.hit).toEqual(end);
      }
    }
  });
});
