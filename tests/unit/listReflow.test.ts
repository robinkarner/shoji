import { describe, expect, it } from 'vitest';

import {
  REST_REFLOW,
  listReflow,
  makeReflowSpec,
  reflowCardShift,
  reflowGapTop,
  reflowSectionGrowth,
  reflowSectionShift,
} from '../../src/core/layout/listReflow';
import { mulberry32 } from '../../src/core/store/seed';

// Handy-Seite wie MobilePage: Abschnittskopf 44, Liste mit Abstand 8, Polster unten 9, 12 px zwischen Abschnitten
const HEADER = 44;
const PAD = 9;
const SECTION_GAP = 12;
const SPACING = 8;

interface Card {
  id: string;
  h: number;
}

/** Referenz: Abschnitte und Kasterl als Stapel; leere Liste = emptyHeight. Liefert Positionen je id (Inhaltskoordinaten). */
function stack(lists: Card[][], emptyHeight: number): { tops: number[]; heights: number[]; ys: Map<string, number> } {
  const tops: number[] = [];
  const heights: number[] = [];
  const ys = new Map<string, number>();
  let y = 0;
  for (const list of lists) {
    tops.push(y);
    let cy = y + HEADER;
    for (const c of list) {
      ys.set(c.id, cy);
      cy += c.h + SPACING;
    }
    const listH = list.length === 0 ? emptyHeight : list.reduce((s, c) => s + c.h, 0) + (list.length - 1) * SPACING;
    const h = HEADER + listH + PAD;
    heights.push(h);
    y += h + SECTION_GAP;
  }
  return { tops, heights, ys };
}

/** Ruhe-Layout + Versätze muss dem Stapel des verschobenen Bestands (Quelle raus, Lücke rein) entsprechen. */
function checkAgainstReference(lists: Card[][], src: [number, number], dst: [number, number], gapHeight: number, emptyHeight: number): void {
  const heights = lists.map((l) => l.map((c) => c.h));
  const counts = lists.map((l) => l.length);
  const r = listReflow(heights, counts, lists.length, src[0], src[1], dst[0], dst[1], gapHeight, SPACING, emptyHeight);
  const rest = stack(lists, emptyHeight);
  const srcId = src[0] >= 0 && lists[src[0]]?.[src[1]] ? lists[src[0]][src[1]].id : '';
  const moved = lists.map((l) => l.filter((c) => c.id !== srcId));
  if (r.spec.dstSection >= 0) moved[r.spec.dstSection].splice(r.spec.dstIndex, 0, { id: 'GAP', h: gapHeight });
  const ref = r.spec.dstSection >= 0 ? stack(moved, emptyHeight) : stack(lists, emptyHeight);
  for (let s = 0; s < lists.length; s++) {
    expect(rest.tops[s] + r.sectionDy[s]).toBe(ref.tops[s]);
    expect(rest.heights[s] + r.sectionDh[s]).toBe(ref.heights[s]);
    for (let i = 0; i < lists[s].length; i++) {
      const c = lists[s][i];
      if (c.id === srcId) continue;
      expect(rest.ys.get(c.id)! + r.sectionDy[s] + r.cardDy[s][i]).toBe(ref.ys.get(c.id));
    }
  }
  if (r.spec.dstSection >= 0) {
    expect(ref.tops[r.spec.dstSection] + HEADER + r.gapTop).toBe(ref.ys.get('GAP'));
  } else {
    expect(r.gapTop).toBe(-1);
  }
}

const card = (id: string, h = 44): Card => ({ id, h });

describe('listReflow – federnde Lücke am Handy (Plan §6.3)', () => {
  const lists: Card[][] = [
    [card('a0'), card('a1', 60), card('a2'), card('a3', 64)],
    [card('b0', 60)],
    [],
    [card('d0'), card('d1')],
  ];

  it.each<[string, [number, number], [number, number], number, number]>([
    ['Abschnitt nach unten (Quelle schließt, Ziel öffnet)', [0, 1], [3, 1], 60, 0],
    ['Abschnitt nach oben', [3, 0], [0, 0], 44, 0],
    ['an das Listenende', [0, 0], [3, 2], 44, 0],
    ['im selben Abschnitt nach unten', [0, 1], [0, 3], 60, 0],
    ['im selben Abschnitt nach oben', [0, 3], [0, 0], 64, 0],
    ['an derselben Stelle', [0, 2], [0, 2], 44, 0],
    ['Quelle war das einzige Kasterl (leere Liste 48 px)', [1, 0], [0, 2], 60, 48],
    ['in einen leeren Abschnitt (leere Liste 48 px)', [0, 1], [2, 0], 60, 48],
    ['in einen leeren Abschnitt ohne Platzhalter', [3, 1], [2, 0], 44, 0],
    ['Lücke höher als die Quelle', [0, 0], [3, 1], 80, 0],
    ['Quelle auf einer anderen Seite (nur Lücke)', [-1, -1], [1, 0], 44, 48],
    ['ohne Ziel → Ruhe-Layout', [0, 1], [-1, -1], 60, 48],
  ])('%s', (_name, src, dst, gap, empty) => {
    checkAgainstReference(lists, src, dst, gap, empty);
  });

  it('an derselben Stelle mit gleicher Höhe: keine Bewegung', () => {
    const heights = lists.map((l) => l.map((c) => c.h));
    const r = listReflow(heights, [4, 1, 0, 2], 4, 0, 1, 0, 1, 60, SPACING, 0);
    expect(r.cardDy.flat().every((v) => v === 0)).toBe(true);
    expect(r.sectionDy).toEqual([0, 0, 0, 0]);
    expect(r.sectionDh).toEqual([0, 0, 0, 0]);
    expect(r.gapTop).toBe(44 + SPACING);
  });

  it('Zufallsfolgen entsprechen dem Referenzstapel', () => {
    const rnd = mulberry32(11);
    for (let run = 0; run < 300; run++) {
      const n = 1 + Math.floor(rnd() * 5);
      const ls: Card[][] = [];
      for (let s = 0; s < n; s++) {
        const k = Math.floor(rnd() * 5);
        ls.push(Array.from({ length: k }, (_, i) => card(`c${s}-${i}`, [44, 60, 64, 80][Math.floor(rnd() * 4)])));
      }
      const withCards = ls.map((l, s) => (l.length ? s : -1)).filter((s) => s >= 0);
      let src: [number, number] = [-1, -1];
      if (withCards.length && rnd() < 0.85) {
        const s = withCards[Math.floor(rnd() * withCards.length)];
        src = [s, Math.floor(rnd() * ls[s].length)];
      }
      const dS = rnd() < 0.9 ? Math.floor(rnd() * n) : -1;
      const dst: [number, number] = [dS, dS >= 0 ? Math.floor(rnd() * (ls[dS].length + 2)) - 1 : -1];
      const srcH = src[0] >= 0 ? ls[src[0]][src[1]].h : 44;
      checkAgainstReference(ls, src, dst, rnd() < 0.7 ? srcH : 44 + Math.floor(rnd() * 40), rnd() < 0.5 ? 0 : 48);
    }
  });
});

// Umbasieren beim Drop-Commit (useMobileDrag, REFLOW_REBASE): das neue Ruhe-Layout trägt den bisherigen Zielversatz.
// Je View getrennt – Kasterl innerhalb seines Abschnitts, Abschnitts-Oberkante, Abschnittshöhe – gilt
//   Ruhe_neu = Ruhe_alt + Zielversatz (reflowCardShift, reflowSectionShift, reflowSectionGrowth).
// Dann steht jede View nach dem Commit mit dem Versatz (v − Zielversatz) genau dort, wo sie vorher mit v stand – für jeden
// Federstand v, also auch mitten in der Feder (kein Ein-Frame-Sprung beim Drop kurz nach einem Zielwechsel). reflowTo
// zieht den Zielversatz dafür von einer eigenen Basis ab (gezeichnet v + base) und lässt die Feder von v unberührt
// weiterlaufen: ihr Ziel ist mit der Basis genau die neue Ruhe, also springt auch die Geschwindigkeit nicht.
describe('Umbasieren beim Commit: neue Ruhe = alte Ruhe + Zielversatz je View', () => {
  /** Prüft eine Quelle/Ziel-Kombination; Lücke = Höhe der Quelle (Ghost-Höhe). Liefert die Zahl geprüfter Kasterl. */
  function checkRebase(lists: Card[][], src: [number, number], dst: [number, number], emptyHeight: number): number {
    const heights = lists.map((l) => l.map((c) => c.h));
    const source = lists[src[0]][src[1]];
    const spec = makeReflowSpec(heights, heights.map((l) => l.length), lists.length, src[0], src[1], dst[0], dst[1], source.h, SPACING, emptyHeight);
    expect(spec.dstSection).toBe(dst[0]);
    const old = stack(lists, emptyHeight);
    const after = lists.map((l) => l.slice());
    after[src[0]].splice(src[1], 1);
    after[spec.dstSection].splice(spec.dstIndex, 0, source);
    const neu = stack(after, emptyHeight);
    for (let s = 0; s < lists.length; s++) {
      expect(neu.tops[s], `Abschnitt ${s} oben`).toBe(old.tops[s] + reflowSectionShift(s, spec));
      expect(neu.heights[s], `Abschnitt ${s} Höhe`).toBe(old.heights[s] + reflowSectionGrowth(s, spec));
    }
    let checked = 0;
    lists.forEach((l, s) =>
      l.forEach((c, i) => {
        if (c.id === source.id) return;
        // nur das bewegte Kasterl wechselt den Abschnitt: alle anderen bleiben in s
        const before = old.ys.get(c.id)! - old.tops[s] - HEADER;
        const now = neu.ys.get(c.id)! - neu.tops[s] - HEADER;
        expect(now, `${source.id} → [${dst}] : ${c.id}`).toBe(before + reflowCardShift(s, i, spec));
        checked++;
      }),
    );
    return checked;
  }

  const base: Card[][] = [[card('a0'), card('a1', 60), card('a2')], [card('b0'), card('b1', 60)], [card('c0', 60)], [], [card('e0'), card('e1'), card('e2', 64)]];

  it.each([0, 48])('alle Quelle/Ziel-Paare (leere Liste %i px)', (empty) => {
    let checked = 0;
    let pairs = 0;
    base.forEach((l, ss) =>
      l.forEach((_, si) =>
        base.forEach((dl, ds) => {
          const dstCount = dl.length - (ds === ss ? 1 : 0);
          for (let di = 0; di <= dstCount; di++) {
            checked += checkRebase(base, [ss, si], [ds, di], empty);
            pairs++;
          }
        }),
      ),
    );
    // 9 Quellen × (9 Kasterl + 5 Abschnitte − 1 Quelle) Einfügestellen
    expect(pairs).toBe(9 * 13);
    expect(checked).toBeGreaterThan(400);
  });

  it('Zufallsseiten', () => {
    const rnd = mulberry32(23);
    for (let run = 0; run < 200; run++) {
      const n = 1 + Math.floor(rnd() * 5);
      const ls: Card[][] = [];
      for (let s = 0; s < n; s++) {
        const k = Math.floor(rnd() * 5);
        ls.push(Array.from({ length: k }, (_, i) => card(`r${s}-${i}`, [44, 60, 64, 80][Math.floor(rnd() * 4)])));
      }
      const withCards = ls.map((l, s) => (l.length ? s : -1)).filter((s) => s >= 0);
      if (!withCards.length) continue;
      const ss = withCards[Math.floor(rnd() * withCards.length)];
      const si = Math.floor(rnd() * ls[ss].length);
      const ds = Math.floor(rnd() * n);
      const di = Math.floor(rnd() * (ls[ds].length - (ds === ss ? 1 : 0) + 1));
      checkRebase(ls, [ss, si], [ds, di], rnd() < 0.5 ? 0 : 48);
    }
  });
});

describe('Einzelfunktionen (je Card-Reaction)', () => {
  const heights = [
    [44, 60, 44],
    [60, 44],
  ];

  it('Quelle selbst bekommt 0, Ruhe-Spezifikation bewegt nichts', () => {
    const spec = makeReflowSpec(heights, [3, 2], 2, 0, 1, 1, 0, 60, SPACING, 0);
    expect(reflowCardShift(0, 1, spec)).toBe(0);
    expect(reflowCardShift(0, 2, spec)).toBe(-(60 + SPACING));
    expect(reflowCardShift(1, 0, spec)).toBe(60 + SPACING);
    expect(reflowSectionShift(1, spec)).toBe(-(60 + SPACING));
    expect(reflowSectionGrowth(1, spec)).toBe(60 + SPACING);
    for (const s of [0, 1]) {
      expect(reflowCardShift(s, 0, REST_REFLOW)).toBe(0);
      expect(reflowSectionShift(s, REST_REFLOW)).toBe(0);
      expect(reflowSectionGrowth(s, REST_REFLOW)).toBe(0);
    }
  });

  it('makeReflowSpec klemmt den Index und verwirft veraltete Quelle/Ziele', () => {
    expect(makeReflowSpec(heights, [3, 2], 2, 0, 1, 1, 9, 60, SPACING, 0).dstIndex).toBe(2);
    expect(makeReflowSpec(heights, [3, 2], 2, 0, 1, 0, 9, 60, SPACING, 0)).toMatchObject({ dstIndex: 2, dstCount: 2, srcCount: 3, srcHeight: 60 });
    expect(makeReflowSpec(heights, [3, 2], 2, 0, 1, 1, -3, 60, SPACING, 0).dstIndex).toBe(0);
    expect(makeReflowSpec(heights, [3, 2], 2, 0, 7, 1, 0, 60, SPACING, 0)).toMatchObject({ srcSection: -1, srcIndex: -1 });
    expect(makeReflowSpec(heights, [3, 2], 2, 5, 0, 1, 0, 60, SPACING, 0).srcSection).toBe(-1);
    expect(makeReflowSpec(heights, [3, 2], 2, 0, 0, 4, 0, 60, SPACING, 0)).toMatchObject({ dstSection: -1, dstIndex: -1 });
    // count begrenzt: Abschnitt 1 gilt nicht mehr (veraltete Seite)
    expect(makeReflowSpec(heights, [3, 2], 1, 0, 0, 1, 0, 60, SPACING, 0).dstSection).toBe(-1);
    // Kasterl-Zahl größer als das Höhen-Array → auf das Array gekürzt
    expect(makeReflowSpec(heights, [9, 2], 2, 0, 2, 0, 9, 60, SPACING, 0)).toMatchObject({ srcCount: 3, dstCount: 2, dstIndex: 2 });
  });

  it('reflowGapTop: Höhe + Abstand der Kasterl vor dem Index, Quelle ausgenommen', () => {
    expect(reflowGapTop([44, 60, 44], 3, -1, 0, SPACING)).toBe(0);
    expect(reflowGapTop([44, 60, 44], 3, -1, 2, SPACING)).toBe(44 + 60 + 2 * SPACING);
    expect(reflowGapTop([44, 60, 44], 3, 0, 2, SPACING)).toBe(60 + 44 + 2 * SPACING);
    expect(reflowGapTop([44, 60, 44], 1, -1, 3, SPACING)).toBe(44 + SPACING);
  });

  it('Löcher (noch nicht gemeldete Kasterl) zählen beim Index mit, tragen aber nichts bei – nie NaN', () => {
    const holey: number[] = [44];
    holey[2] = 60;
    expect(reflowGapTop(holey, 3, -1, 2, SPACING)).toBe(44 + SPACING);
    expect(reflowGapTop(holey, 3, -1, 3, SPACING)).toBe(44 + 60 + 2 * SPACING);
    expect(reflowGapTop([...holey], 3, -1, 3, SPACING)).toBe(44 + 60 + 2 * SPACING); // undefined statt Loch
    expect(reflowGapTop([44, Number.NaN, 60], 3, 0, 2, SPACING)).toBe(60 + SPACING);
    // Datenindex: das Loch zählt in dstCount mit
    const spec = makeReflowSpec([holey], [3], 1, -1, -1, 0, 9, 44, SPACING, 0);
    expect(spec).toMatchObject({ dstCount: 3, dstIndex: 3 });
    expect(listReflow([holey], [3], 1, -1, -1, 0, 3, 44, SPACING, 0).gapTop).toBe(44 + 60 + 2 * SPACING);
    // Quelle als Loch: Höhe 0 statt NaN, Versätze bleiben Zahlen
    const holeSrc = makeReflowSpec([holey], [3], 1, 0, 1, 0, 0, 44, SPACING, 0);
    expect(holeSrc.srcHeight).toBe(0);
    expect(Number.isFinite(reflowCardShift(0, 2, holeSrc))).toBe(true);
    expect(Number.isFinite(reflowSectionGrowth(0, holeSrc))).toBe(true);
  });
});
