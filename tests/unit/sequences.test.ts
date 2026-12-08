// Gesten-Sequenzen (Plan §3.2 P1-Gate „aufgezeichnete Gesten → erwartete Zielwechsel“, §10.2): jede Datei unter
// tests/sequences/*.json wird gegen den Kern abgespielt (board: hitTest + insertionIndex + Relayout, mobile: listHitTest,
// calendar: calendarTarget) und die Zielwechsel mit `expected.targets` verglichen.
// Die synthetischen Sequenzen entstehen deterministisch im Generator unten (Geometrie nach dem Seed-Layout); ihre
// Erwartung ist von Hand aus der Geometrie hergeleitet (Kommentare), nicht aus der Wiedergabe kopiert. Handy-Aufnahmen mit
// Löchern in der Kasterl-Geometrie (null im JSON) laufen nach der JSON-Rundreise ebenso.
// Neu schreiben: APP_WRITE_SEQUENCES=1 npx vitest run tests/unit/sequences.test.ts

// TypeScript 6 bindet @types/node nicht automatisch ein (types: []); dieser Test liest und schreibt Dateien.
/// <reference types="node" />

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import type { TimeRange } from '../../src/core/domain/types';
import { cellLeft } from '../../src/core/layout/boardLayout';
import type { RowModel } from '../../src/core/layout/relayoutWorklet';
import { layoutTimeRanges } from '../../src/core/layout/timeRangeLayout';
import { CAL_RANGE, CAL_TIME, type CalendarTarget } from '../../src/core/physics/calendarHit';
import { HYSTERESIS_PX, INSERT_DEADZONE_PX } from '../../src/core/physics/hitTest';
import { mulberry32 } from '../../src/core/store/seed';
import {
  boardReplayLayout,
  parseSequence,
  POINT_CANCEL,
  POINT_DOWN,
  POINT_MOVE,
  POINT_UP,
  replaySequence,
  sequenceFileName,
  sequenceToJson,
  type BoardSeqGeometry,
  type BoardSequence,
  type CalendarSeqGeometry,
  type CalendarSequence,
  type MobileSeqGeometry,
  type MobileSequence,
  type SeqPoint,
  type SequenceV1,
} from '../../src/dev/sequenceFormat';
import { testEnv } from './umgebung';

const DIR = fileURLToPath(new URL('../sequences/', import.meta.url));
const WRITE = testEnv('APP_WRITE_SEQUENCES') === '1';

// ---------------------------------------------------------------------------------------------
// Generator
// ---------------------------------------------------------------------------------------------

const LIFT_MS = 250; // Touch: Lift nach GESTURE.holdMs
const STEP_MS = 8; // ≈ 125 Hz Touch-Ereignisse
const FRAME_MS = 16; // Auto-Scroll-Frames bei 60 Hz
const PARAMS = { hysteresisPx: HYSTERESIS_PX, deadzonePx: INSERT_DEADZONE_PX };

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Werte von a (ausschließlich) nach b (einschließlich) im Abstand `step`; der letzte Wert ist genau b. */
function line(a: number, b: number, step: number): number[] {
  const out: number[] = [];
  const dir = b >= a ? 1 : -1;
  for (let v = a + dir * step; dir * (b - v) > 1e-9; v += dir * step) out.push(r1(v));
  if (a !== b) out.push(b);
  return out;
}

/** Wegpunkte nacheinander abfahren (ohne den Startwert). */
function path(waypoints: number[], step: number): number[] {
  const out: number[] = [];
  for (let i = 1; i < waypoints.length; i++) out.push(...line(waypoints[i - 1], waypoints[i], step));
  return out;
}

/** n Werte um `center`, zufällig (mulberry32, fester Seed) innerhalb ±amp. */
function jitter(center: number, amp: number, n: number, seed: number): number[] {
  const rnd = mulberry32(seed);
  return Array.from({ length: n }, () => r1(center + (rnd() * 2 - 1) * amp));
}

/** Down bei t = 0, Moves ab dem Lift im 8-ms-Takt, Up an der letzten Stelle. */
function pointsFrom(x0: number, y0: number, moves: [number, number][]): SeqPoint[] {
  const pts: SeqPoint[] = [[0, x0, y0, POINT_DOWN]];
  moves.forEach(([x, y], i) => pts.push([LIFT_MS + STEP_MS * (i + 1), r1(x), r1(y), POINT_MOVE]));
  const [xe, ye] = moves.length > 0 ? moves[moves.length - 1] : [x0, y0];
  pts.push([LIFT_MS + STEP_MS * (moves.length + 1), r1(xe), r1(ye), POINT_UP]);
  return pts;
}

const alongX = (xs: number[], y: number): [number, number][] => xs.map((x) => [x, y]);
const alongY = (x: number, ys: number[]): [number, number][] => ys.map((y) => [x, y]);

/**
 * Auto-Scroll mit ruhendem Finger: Down und erstes Move ohne Scroll, dann je Frame ein Move mit dem neuen scrollY (so ruft
 * der Controller recordPoint im Auto-Scroll-Frame, vor dem Treffer), Up mit dem letzten scrollY. Alle Punkte mit 5. Wert.
 */
function autoScrollPoints(x: number, y: number, scrolls: number[]): SeqPoint[] {
  const pts: SeqPoint[] = [
    [0, x, y, POINT_DOWN, 0],
    [LIFT_MS + STEP_MS, x, y, POINT_MOVE, 0],
  ];
  scrolls.forEach((s, i) => pts.push([LIFT_MS + STEP_MS + FRAME_MS * (i + 1), x, y, POINT_MOVE, s]));
  const last = scrolls.length > 0 ? scrolls[scrolls.length - 1] : 0;
  pts.push([LIFT_MS + STEP_MS + FRAME_MS * (scrolls.length + 1), x, y, POINT_UP, last]);
  return pts;
}

// --- Board: drei Wochen × fünf Spalten wie seed.ts, komfortable Dichte (Kasterl 44/60, Abstand 8), Spalte 300 px ---
// Spaltenbreite 300 < 348 → eine Unterspalte; cellX = cellLeft(c, 300) = 104 + c · 312.
const COLS = ['interessen', 'medizin', 'freizeit', 'sport', 'haushalt'];
const WEEKS = ['2026-W40', '2026-W41', '2026-W42'];
const BOARD_HEIGHTS: number[][][] = [
  [[44, 60, 44], [44], [60, 44], [44, 44, 60], []], // Zeile 188 hoch
  [[60, 44, 44], [44, 60, 44, 60], [60, 44, 44], [44, 60], [44, 44, 44, 44]], // Zeile 256 (medizin: 8+44+8+60+8+44+8+60+16+8)
  [[44, 44], [60, 44, 44], [44], [44, 60, 44], [60]],
];

function boardGeometry(): BoardSeqGeometry {
  const rowModels: RowModel[] = WEEKS.map((week, r) => ({
    week,
    cells: COLS.map((columnId, c) => ({
      columnId,
      itemIds: BOARD_HEIGHTS[r][c].map((_, i) => `${week.slice(5).toLowerCase()}-${columnId}-${i}`),
      heights: BOARD_HEIGHTS[r][c].slice(),
    })),
  }));
  return {
    layoutParams: { columnWidth: 300, maxSubColumns: 2, rowMinHeight: 72, cardGap: 8 },
    cellX: COLS.map((_, c) => cellLeft(c, 300)),
    rowModels,
    activeId: 'w41-medizin-1', // 60 px hoch, y 60 in der Zelle
    source: { week: '2026-W41', columnId: 'medizin', index: 1 },
    containerX: 0,
    containerY: 112, // Topbar + Spaltenköpfe
    scrollY: 0,
    grabX: 142, // Griff in der Kasterl-Mitte: Ghost-Mittelpunkt = Finger
    grabY: 30,
    ghostW: 284,
    ghostH: 60,
  };
}

// Inhaltskoordinaten: W41 beginnt bei 188. medizin-Mitten 218 · [278 gezogen] · 338 · 398; Finger beim Lift (566, 390),
// cy = y − 112. freizeit (x 728…1028) W41: Mitten 226 · 286 · 338. medizin W42 (ab 444): Mitten 482 · 542 · 594.
function boardSeq(name: string, note: string, moves: [number, number][], targets: BoardSequence['expected']['targets']): BoardSequence {
  return { version: 1, name, view: 'board', note, liftAt: LIFT_MS, params: { ...PARAMS }, expected: { targets }, geometry: boardGeometry(), points: pointsFrom(566, 390, moves) };
}

function boardSequences(): BoardSequence[] {
  return [
    boardSeq(
      'board-spaltenwechsel-langsam (synthetisch)',
      'Geste 2: waagrecht von medizin nach freizeit, 2 px je Ereignis. medizin hält bis x 724 (Rand 716 + 8), die Lücke bis 728 trifft keine Zelle (Ziel bleibt), ab 729 freizeit; cy 278 liegt zwischen den Mitten 226 und 286 → Index 1. Genau ein Wechsel.',
      alongX(path([566, 567, 879], 2), 390),
      [{ week: '2026-W41', columnId: 'freizeit', index: 1 }],
    ),
    boardSeq(
      'board-zittern-nachbarmitte (synthetisch)',
      'Geste 1: nach unten bis zur Nachbar-Mitte 338 (y 450), dann 40 Ereignisse Zittern ±3 px. Wechsel erst 4 px hinter der Mitte (Totzone) → 0 Wechsel.',
      alongY(566, [...path([390, 450], 2), ...jitter(450, 3, 40, 42)]),
      [],
    ),
    boardSeq(
      'board-zickzack-umsortieren (synthetisch)',
      'Geste 1, cy 278 → 341 → 301 → 347 → 281 → 331 → 263 → 301. Abwärts erst bei 343 (Mitte 338 + 4) auf Index 2; danach liegt die Nachbar-Mitte bei 270, aufwärts also erst bei 265 zurück auf Index 1. Umkehren innerhalb der Totzone (341, 281, 331) wechselt nicht.',
      alongY(566, path([390, 453, 413, 459, 393, 443, 375, 413], 2)),
      [
        { week: '2026-W41', columnId: 'medizin', index: 2 },
        { week: '2026-W41', columnId: 'medizin', index: 1 },
      ],
    ),
    boardSeq(
      'board-wochenwechsel-abwaerts (synthetisch)',
      'Geste 3 ohne Auto-Scroll: cy 278 → 465 in 2-px-Schritten. Index 2 bei 343, Index 3 bei 403 (Mitte 398 + 4 bei Index 2), Zelle medizin W41 hält bis 452 (Unterkante 444 + 8), ab 453 medizin W42 oberhalb der ersten Mitte 482 → Index 0.',
      alongY(566, path([390, 391, 577], 2)),
      [
        { week: '2026-W41', columnId: 'medizin', index: 2 },
        { week: '2026-W41', columnId: 'medizin', index: 3 },
        { week: '2026-W42', columnId: 'medizin', index: 0 },
      ],
    ),
    {
      ...boardSeq(
        'board-autoscroll-wochenwechsel (synthetisch)',
        'Geste 3 mit Auto-Scroll: der Finger ruht bei (566, 390) in der Scroll-Zone, je Frame 5 px Scroll (scrollY 5 … 395 als 5. Wert, wie recordPoint im Auto-Scroll-Frame); cy = 278 + scrollY. W41 medizin (Mitten 218 · 338 · 398): Index 2 hinter 342 (Scroll 65), danach Mitten 218 · 270 · 398, Index 3 hinter 402 (Scroll 125); die Zelle hält bis 452 (Unterkante 444 + 8), bei Scroll 175 (cy 453) medizin W42 vor der ersten Mitte 482 → Index 0. Danach schrumpft W41 auf 224, W42 beginnt bei 412 mit den Mitten 518 · 578 · 630: Index 1 hinter 522 (Scroll 245), Mitten 450 · 578 · 630 → Index 2 hinter 582 (Scroll 305), Mitten 450 · 510 · 630 → Index 3 hinter 634 (Scroll 360, cy 638; bei 355 liegt cy 633 noch in der Totzone). W42 endet bei 668 + 8, Scroll 395 (cy 673) bleibt davor.',
        [],
        [
          { week: '2026-W41', columnId: 'medizin', index: 2 },
          { week: '2026-W41', columnId: 'medizin', index: 3 },
          { week: '2026-W42', columnId: 'medizin', index: 0 },
          { week: '2026-W42', columnId: 'medizin', index: 1 },
          { week: '2026-W42', columnId: 'medizin', index: 2 },
          { week: '2026-W42', columnId: 'medizin', index: 3 },
        ],
      ),
      points: autoScrollPoints(566, 390, Array.from({ length: 79 }, (_, i) => 5 * (i + 1))),
    },
  ];
}

// --- Handy: Spalten als Abschnitte untereinander (MobilePage: Kopf 44, Liste mit Abstand 8, unten 9, Abstand 12) ---
const MOBILE_CARDS: number[][] = [[44, 60, 44], [44, 60, 44], [60, 44], [44, 44, 60, 44], [44]];

function mobileGeometry(source: { section: number; index: number }, scrollY: number): MobileSeqGeometry {
  const cardYs = MOBILE_CARDS.map((hs) => hs.map((_, i) => hs.slice(0, i).reduce((a, h) => a + h + 8, 0)));
  const heights = MOBILE_CARDS.map((hs) => 44 + hs.reduce((a, h) => a + h, 0) + 8 * (hs.length - 1) + 9);
  const tops: number[] = [];
  heights.forEach((_, i) => tops.push(i === 0 ? 8 : tops[i - 1] + heights[i - 1] + 12));
  const ghostH = MOBILE_CARDS[source.section][source.index];
  return {
    sectionIds: COLS.slice(),
    tops, // 8 · 237 · 466 · 643 · 924
    heights, // 217 · 217 · 165 · 269 · 97
    count: MOBILE_CARDS.length,
    listOffset: 44,
    cardYs,
    cardHs: MOBILE_CARDS.map((hs) => hs.slice()),
    cardCounts: MOBILE_CARDS.map((hs) => hs.length),
    gapHeight: ghostH,
    spacing: 8,
    emptyHeight: 48, // EMPTY_LIST_H (useMobileDrag), wie der Controller es aufnimmt; zählt nur bei leerer Quelle oder leerem Ziel
    source,
    hitPoint: 'center',
    containerY: 120, // Topbar + Wochenkopf
    scrollY,
    grabY: ghostH / 2,
    ghostH,
  };
}

function mobileSeq(name: string, note: string, g: MobileSeqGeometry, x: number, ys: number[], targets: MobileSequence['expected']['targets']): MobileSequence {
  const cardY = g.cardYs[g.source.section][g.source.index] ?? Number.NaN; // der Generator erzeugt keine Löcher
  const y0 = g.tops[g.source.section] + g.listOffset + cardY + g.ghostH / 2 + g.containerY - g.scrollY;
  return { version: 1, name, view: 'mobile', note, liftAt: LIFT_MS, params: { ...PARAMS, nearest: true }, expected: { targets }, geometry: g, points: pointsFrom(x, y0, alongY(x, ys)) };
}

function mobileSequences(): MobileSequence[] {
  // medizin (Abschnitt 1, 237…454) letztes Kasterl: Mitte 423 (Finger 543); Grenze zu freizeit = Lückenmitte 460.
  const last = mobileGeometry({ section: 1, index: 2 }, 0);
  // sport (Abschnitt 3, Liste ab 687) Kasterl 1: Mitte 761; Mitten der anderen 709 · 821 · 881; scrollY 400 → Finger = y − 280.
  const sport = mobileGeometry({ section: 3, index: 1 }, 400);
  return [
    mobileSeq(
      'mobile-abschnittswechsel-langsam (synthetisch)',
      'Geste 2 am Handy: abwärts aus medizin nach freizeit, 2 px je Ereignis. Austritt erst über 468 (Lückenmitte 460 + 8), bei 469 freizeit über der ersten Mitte 540 → Index 0. Danach klappt medizin zu und freizeit öffnet die Lücke: Finger bleibt im Abschnitt, Index bleibt 0.',
      last,
      200,
      path([543, 616], 2),
      [{ section: 2, index: 0 }],
    ),
    mobileSeq(
      'mobile-zittern-abschnittsgrenze (synthetisch)',
      'Bis zur Abschnittsgrenze (Lückenmitte 460, Finger 580), dann 40 Ereignisse Zittern ±3 px: höchstens 463 < 468 → 0 Wechsel.',
      last,
      200,
      [...path([543, 580], 2), ...jitter(580, 3, 40, 7)],
      [],
    ),
    mobileSeq(
      'mobile-zickzack-umsortieren (synthetisch)',
      'Geste 1 am Handy im Abschnitt sport, y 761 → 823 → 790 → 828 → 780 → 800 → 763 → 790. Abwärts erst bei 826 (Mitte 821 + 4) auf Index 2; angezeigt rückt der Nachbar auf 769, aufwärts also erst bei 764 zurück auf Index 1.',
      sport,
      200,
      path([481, 543, 510, 548, 500, 520, 483, 510], 2),
      [
        { section: 3, index: 2 },
        { section: 3, index: 1 },
      ],
    ),
  ];
}

// --- Kalender: Woche im Stundenraster, 64 px je Stunde, Spalte 180 px ab x 72, auf 8:00 gescrollt ---
// Startminute = (Finger-y − 32 − 220 + 512) · 60/64 = (y + 260) · 0,9375; Raster 15 min, Totzone 4 px = 3,75 min
// → bisheriger Start hält, solange |roh − Start| < 7,5 + 3,75 = 11,25 min.
function calendarGeometry(): CalendarSeqGeometry {
  return {
    dayCount: 7,
    columnWidth: 180,
    gridLeft: 72,
    gridTop: 220,
    gridHeight: 560,
    allDayTop: 184,
    allDayHeight: 36,
    trayTop: 64,
    trayHeight: 72,
    timeRangesEnabled: false,
    sectionTops: [],
    sectionHeights: [],
    sectionCount: 0,
    pxPerMin: 64 / 60,
    snapMinutes: 15,
    durationMin: 60,
    hitPoint: 'center',
    scrollY: 512,
    grabX: 88,
    grabY: 32,
    ghostW: 176,
    ghostH: 64,
    start: { kind: CAL_TIME, day: 2, section: -1, startMin: 540 },
  };
}

const at = (day: number, startMin: number): CalendarTarget => ({ kind: CAL_TIME, day, section: -1, startMin });

// --- Kalender mit Zeitbändern (Stufe 3): Zeitbereiche wie seed.ts, Tageskörper 568 px hoch wie in Calendar.tsx ---
// layoutTimeRanges(…, 568 − 2 · 4) legt die Bänder, Calendar.tsx meldet sie 4 px tiefer (BAND_OFFSET): 4…164 · 204…364 ·
// 404…564. Mit `nearest` gehören die Lücken zum nächsten Band, die Grenzen liegen bei den Lückenmitten 184 und 384.
const SEED_RANGES: TimeRange[] = [
  { id: 'tr-vormittag', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 },
  { id: 'tr-nachmittag', name: 'Nachmittagsschicht', from: '13:00', to: '17:00', order: 1 },
  { id: 'tr-abend', name: 'Abendaktivität', from: '18:00', to: '22:00', order: 2 },
];
const BAND_OFFSET = 4;
const BAND_BODY_H = 568;

/** Ziel beim Lift wie im Controller: calendarTarget an der Down-Stelle ohne Vorziel → Band 1 (Nachmittagsschicht), Mittwoch. */
const BAND_START: CalendarTarget = { kind: CAL_RANGE, day: 2, section: 1, startMin: -1 };

function calendarBandGeometry(): CalendarSeqGeometry {
  const bands = layoutTimeRanges(SEED_RANGES, BAND_BODY_H - 2 * BAND_OFFSET).sections;
  return {
    ...calendarGeometry(),
    gridHeight: BAND_BODY_H,
    timeRangesEnabled: true,
    sectionTops: bands.map((s) => s.top + BAND_OFFSET),
    sectionHeights: bands.map((s) => s.height),
    sectionCount: bands.length,
    hitPoint: 'finger', // wie der Controller aufnimmt
    scrollY: 0,
    grabX: 90,
    grabY: 22,
    ghostW: 176,
    ghostH: 44,
    start: { ...BAND_START },
  };
}

function calendarSeq(name: string, note: string, moves: [number, number][], targets: CalendarTarget[]): CalendarSequence {
  return { version: 1, name, view: 'calendar', note, liftAt: LIFT_MS, params: { ...PARAMS }, expected: { targets }, geometry: calendarGeometry(), points: pointsFrom(522, 316, moves) };
}

/** Zittern in x und y zugleich (zwei feste Seeds), je Ereignis ein Punkt. */
function jitter2d(cx: number, cy: number, amp: number, n: number, seedX: number, seedY: number): [number, number][] {
  const xs = jitter(cx, amp, n, seedX);
  const ys = jitter(cy, amp, n, seedY);
  return xs.map((x, i) => [x, ys[i]]);
}

function calendarSequences(): CalendarSequence[] {
  return [
    calendarSeq(
      'calendar-tageswechsel-langsam (synthetisch)',
      'Geste 5: Block Mittwoch 9:00 waagrecht zum Donnerstag, 2 px je Ereignis. Tag 2 (x 432…612) hält bis 620, ab 622 Tag 3; die Startzeit bleibt 9:00.',
      alongX(path([522, 702], 2), 316),
      [at(3, 540)],
    ),
    calendarSeq(
      'calendar-zittern-rastergrenze (synthetisch)',
      'Bis zur Rastermitte 9:07,5 (y 324), dann 40 Ereignisse Zittern ±3 px (±2,8 min): Abstand zu 9:00 höchstens 10,3 < 11,25 min → 0 Wechsel.',
      alongY(522, [...path([316, 324], 1), ...jitter(324, 3, 40, 11)]),
      [],
    ),
    calendarSeq(
      'calendar-zickzack-raster (synthetisch)',
      'Geste 5, y 316 → 327,5 → 319,5 → 330,5 → 323,5 → 329,5 → 318,5 → 324,5 (halbe Pixel meiden die exakten Schwellen 328/320). Auf 9:15 erst bei 551,7 min (> 551,25), zurück auf 9:00 erst bei 543,3 min (< 543,75); dazwischen hält das Raster.',
      alongY(522, path([316, 327.5, 319.5, 330.5, 323.5, 329.5, 318.5, 324.5], 1)),
      [at(2, 555), at(2, 540)],
    ),
    {
      version: 1,
      name: 'calendar-zittern-ausgangsstelle-zeitband (synthetisch)',
      view: 'calendar',
      note: 'Stufe-3-Block im Band „Nachmittagsschicht“ am Mittwoch, Griff in der Blockmitte (522, 450) → Inhalts-y 230 in Band 1 (204…364, Grenzen 184/384), Tag 2 (x 432…612). geometry.start = Band 1 wie der Controller beim Lift (calendarTarget an der Down-Stelle). Danach 40 Ereignisse Zittern ±3 px in x und y an der Ausgangsstelle → 0 Wechsel. Ohne geometry.start wäre schon der erste Punkt ein Wechsel („kein Ziel“ → Band).',
      liftAt: LIFT_MS,
      params: { ...PARAMS },
      expected: { targets: [] },
      geometry: calendarBandGeometry(),
      points: pointsFrom(522, 450, jitter2d(522, 450, 3, 40, 21, 23)),
    },
  ];
}

function synthetic(): SequenceV1[] {
  return [...boardSequences(), ...mobileSequences(), ...calendarSequences()];
}

// Schreiben vor dem Einlesen, damit ein Schreiblauf die frischen Dateien gleich mitprüft
if (WRITE) {
  mkdirSync(DIR, { recursive: true });
  for (const seq of synthetic()) writeFileSync(join(DIR, sequenceFileName(seq.name)), sequenceToJson(seq));
}

function loadAll(): { file: string; seq: SequenceV1 }[] {
  return readdirSync(DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((file) => ({ file, seq: parseSequence(JSON.parse(readFileSync(join(DIR, file), 'utf8'))) }));
}

// ---------------------------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------------------------

describe('synthetische Sequenzen', () => {
  it('Dateien entsprechen dem Generator (APP_WRITE_SEQUENCES=1 schreibt sie neu)', () => {
    for (const seq of synthetic()) {
      const file = join(DIR, sequenceFileName(seq.name));
      expect(JSON.parse(readFileSync(file, 'utf8')), seq.name).toEqual(JSON.parse(sequenceToJson(seq)));
    }
  });

  it('Szenario im Namen: langsam → genau 1 Wechsel, Zittern → 0, Zickzack → mindestens 2', () => {
    for (const seq of synthetic()) {
      const n = seq.expected.targets.length;
      if (seq.name.includes('langsam')) expect(n, seq.name).toBe(1);
      if (seq.name.includes('zittern')) expect(n, seq.name).toBe(0);
      if (seq.name.includes('zickzack')) expect(n, seq.name).toBeGreaterThanOrEqual(2);
    }
  });

  it('Zittern bleibt innerhalb ±3 px (Plan §5.6)', () => {
    for (const [c, seed] of [
      [450, 42],
      [580, 7],
      [324, 11],
      [522, 21],
      [450, 23],
    ] as const) {
      for (const v of jitter(c, 3, 40, seed)) expect(Math.abs(v - c)).toBeLessThanOrEqual(3);
    }
  });

  it('Kalender-Bänder wie erwartet (Seed-Zeitbereiche, 4 px Versatz wie Calendar.tsx)', () => {
    const g = calendarBandGeometry();
    expect(g.sectionTops).toEqual([4, 204, 404]);
    expect(g.sectionHeights).toEqual([160, 160, 160]);
    expect(g.start).toEqual(BAND_START);
  });

  it('Board-Geometrie wie erwartet (Zeilen 188/256, Mitten der Quellzelle)', () => {
    const g = boardGeometry();
    const l = boardReplayLayout(g.rowModels, g.layoutParams, g.cellX, g.activeId);
    expect(l.heights.slice(0, 2)).toEqual([188, 256]);
    expect(g.cellX).toEqual([104, 416, 728, 1040, 1352]);
    expect(l.midYs[1 * COLS.length + 1]).toEqual([218, 338, 398]); // W41 medizin ohne das gezogene Kasterl
    expect(l.midYs[1 * COLS.length + 2]).toEqual([226, 286, 338]); // W41 freizeit
  });
});

describe('Wiedergabe gegen den Kern – tests/sequences/*.json', () => {
  const all = loadAll();

  it('mindestens sechs Sequenzen, alle drei Ansichten, synthetische als solche benannt', () => {
    expect(all.length).toBeGreaterThanOrEqual(6);
    expect(new Set(all.map((a) => a.seq.view))).toEqual(new Set(['board', 'mobile', 'calendar']));
    const names = new Set(synthetic().map((s) => s.name));
    for (const a of all) if (names.has(a.seq.name)) expect(a.seq.name).toContain('synthetisch');
    for (const a of all) expect(a.file).toBe(sequenceFileName(a.seq.name));
  });

  for (const { file, seq } of all) {
    it(`${file}: Zielwechsel wie erwartet`, () => {
      expect(replaySequence(seq)).toEqual(seq.expected.targets);
    });
  }
});

describe('Wiedergabe – Regeln', () => {
  const base = boardSequences()[0];

  it('Gegenprobe: ohne Hysterese und Totzone erzeugt dasselbe Zittern an einer Grenze Wechsel', () => {
    const shaky = synthetic().filter((s) => s.name.includes('zittern') && !s.name.includes('ausgangsstelle'));
    expect(shaky.map((s) => s.view).sort()).toEqual(['board', 'calendar', 'mobile']);
    for (const s of shaky) {
      expect(replaySequence(s), s.name).toEqual([]);
      expect(replaySequence({ ...s, params: { ...s.params, hysteresisPx: 0, deadzonePx: 0 } } as SequenceV1).length, s.name).toBeGreaterThan(0);
    }
  });

  it('Kalender: geometry.start ist das Startziel – Zittern an der Ausgangsstelle im Zeitband ergibt nur ohne Start einen Wechsel', () => {
    const band = calendarSequences().find((s) => s.name.startsWith('calendar-zittern-ausgangsstelle'));
    expect(band?.geometry.start?.kind).toBe(CAL_RANGE);
    if (!band) return;
    expect(replaySequence(band)).toEqual([]);
    // ohne Startziel beginnt die Wiedergabe bei „kein Ziel“: der erste Punkt nach dem Lift trifft das Band
    expect(replaySequence({ ...band, geometry: { ...band.geometry, start: undefined } })).toEqual([BAND_START]);
    // mitten im Band trägt das Zittern auch ohne Hysterese nicht über eine Grenze (Abstand zu 184/384 ≫ 3 px)
    expect(replaySequence({ ...band, params: { ...band.params, hysteresisPx: 0, deadzonePx: 0 } })).toEqual([]);
  });

  it('Punkte vor dem Lift zählen nicht', () => {
    const early: SeqPoint[] = [[0, 566, 390, POINT_DOWN], [100, 900, 390, POINT_MOVE], [LIFT_MS + 8, 566, 390, POINT_UP]];
    expect(replaySequence({ ...base, points: early })).toEqual([]);
    // ohne Haltezeit zählt der Abstecher nach freizeit; zurück in medizin gilt das angezeigte Layout ohne das gezogene
    // Kasterl (Mitten 218 · 270 · 330), cy 278 liegt dann hinter dem zweiten Nachbarn → Index 2 statt der Quelle 1
    expect(replaySequence({ ...base, liftAt: 0, points: early })).toEqual([
      { week: '2026-W41', columnId: 'freizeit', index: 1 },
      { week: '2026-W41', columnId: 'medizin', index: 2 },
    ]);
  });

  it("'cancel' beendet ohne Treffer, 'up' trifft noch einmal", () => {
    const cancel: SeqPoint[] = [[0, 566, 390, POINT_DOWN], [LIFT_MS, 566, 390, POINT_MOVE], [LIFT_MS + 8, 900, 390, POINT_CANCEL]];
    expect(replaySequence({ ...base, points: cancel })).toEqual([]);
    const up: SeqPoint[] = [[0, 566, 390, POINT_DOWN], [LIFT_MS + 8, 900, 390, POINT_UP], [LIFT_MS + 16, 1200, 390, POINT_MOVE]];
    expect(replaySequence({ ...base, points: up })).toEqual([{ week: '2026-W41', columnId: 'freizeit', index: 1 }]);
  });

  it('aufgezeichnetes scrollY (5. Wert) ersetzt den Scroll der Geometrie', () => {
    // scrollY 256 schiebt cy von 278 auf 534: medizin W42 (ab 444), Mitten 482 · 542 · 594 → Index 1
    const pts: SeqPoint[] = [[0, 566, 390, POINT_DOWN], [LIFT_MS + 8, 566, 390, POINT_MOVE, 256]];
    expect(replaySequence({ ...base, points: pts })).toEqual([{ week: '2026-W42', columnId: 'medizin', index: 1 }]);
  });

  it('Auto-Scroll: ohne Punkte aus den Scroll-Frames sieht die Wiedergabe die Wechsel nicht (darum recordPoint im Frame-Callback)', () => {
    const auto = boardSequences().find((s) => s.name.startsWith('board-autoscroll'));
    expect(auto?.expected.targets).toHaveLength(6);
    if (!auto) return;
    expect(replaySequence(auto)).toEqual(auto.expected.targets);
    // dieselbe Geste, wie sie ohne recordPoint im Auto-Scroll-Frame ankäme: Finger still, nur Up mit dem End-Scroll
    // (cy 673 liegt hinter W41 medizin und unter W42 → keine Zelle, Ziel bleibt)
    const onlyEvents: SeqPoint[] = [auto.points[0], auto.points[1], auto.points[auto.points.length - 1]];
    expect(replaySequence({ ...auto, points: onlyEvents })).toEqual([]);
  });

  it('Handy: Löcher in der Kasterl-Geometrie (NaN wie im Recorder) zählen wie in listHitTest', () => {
    // freizeit (Abschnitt 2) mit noch nicht gemessenem zweitem Kasterl: der Eintritt von oben trifft weiterhin Index 0
    const seq = mobileSequences()[0];
    const holes = { ...seq.geometry, cardYs: seq.geometry.cardYs.map((r, s) => (s === 2 ? [r[0], Number.NaN] : r)), cardHs: seq.geometry.cardHs.map((r, s) => (s === 2 ? [r[0], Number.NaN] : r)) };
    expect(replaySequence({ ...seq, geometry: holes })).toEqual(seq.expected.targets);
    // im JSON werden NaN-Löcher zu null
    expect(JSON.parse(JSON.stringify(holes.cardYs[2]))).toEqual([0, null]);
  });

  it('Handy-Aufnahme mit Löchern nach der JSON-Rundreise wiedergeben (parseSequence lässt null zu, replayMobile liest es als NaN)', () => {
    const seq = mobileSequences()[0];
    const hole = (rows: (number | null)[][]) => rows.map((r, s) => (s === 2 ? [r[0], Number.NaN] : r));
    const recorded: MobileSequence = { ...seq, geometry: { ...seq.geometry, cardYs: hole(seq.geometry.cardYs), cardHs: hole(seq.geometry.cardHs) } };
    const json = sequenceToJson(recorded);
    expect(json).toContain('null');
    const back = parseSequence(JSON.parse(json));
    expect(back.view).toBe('mobile');
    if (back.view !== 'mobile') return;
    expect(back.geometry.cardYs[2]).toEqual([0, null]);
    expect(back.geometry.cardHs[2]).toEqual([60, null]);
    expect(replaySequence(back)).toEqual(seq.expected.targets);
    expect(replaySequence(back)).toEqual(replaySequence(recorded));
  });

  it('Scroll-Anker wie relayout(): schrumpft die Quellzeile über dem oberen Rand, wandert scrollY mit', () => {
    // Wie nach Auto-Scroll: scrollY 450, oberer Rand in W42 (ab 444), Quellzeile W41 liegt darüber. cy = y − 112 + scrollY.
    // 1. Punkt y 162 → cy 500: medizin W42 (Mitten 482 · 542 · 594) → Index 1. Das Kasterl verlässt W41, die Zeile
    //    schrumpft von 256 auf 224, W42 beginnt bei 412 → Anker (Zeile 2) zieht scrollY um 32 auf 418.
    // 2. Punkt y 255 → cy 561 (mit Anker): Mitten jetzt 450 · 578 · 630 → Index bleibt 1.
    //    Ohne Anker wäre cy 593 > 578 + 4 → Index 2 – genau das zeigt die Variante mit aufgezeichnetem scrollY 450.
    const geometry = { ...base.geometry, scrollY: 450 };
    const pts: SeqPoint[] = [[0, 566, 162, POINT_DOWN], [LIFT_MS + 8, 566, 162, POINT_MOVE], [LIFT_MS + 16, 566, 255, POINT_MOVE]];
    expect(replaySequence({ ...base, geometry, points: pts })).toEqual([{ week: '2026-W42', columnId: 'medizin', index: 1 }]);
    const fixedScroll: SeqPoint[] = [[0, 566, 162, POINT_DOWN], [LIFT_MS + 8, 566, 162, POINT_MOVE, 450], [LIFT_MS + 16, 566, 255, POINT_MOVE, 450]];
    expect(replaySequence({ ...base, geometry, points: fixedScroll })).toEqual([
      { week: '2026-W42', columnId: 'medizin', index: 1 },
      { week: '2026-W42', columnId: 'medizin', index: 2 },
    ]);
  });
});

describe('Format', () => {
  const seq = synthetic()[0];

  it('JSON-Rundreise; Punkte je eine Zeile, points zuletzt', () => {
    const json = sequenceToJson(seq);
    expect(parseSequence(JSON.parse(json))).toEqual(JSON.parse(json));
    expect(json).toContain('\n    [0,566,390,0],\n');
    expect(json.trimEnd().endsWith(']\n}')).toBe(true);
    expect(sequenceToJson({ ...seq, points: [] })).toContain('"points": []');
  });

  it('Dateiname nur [a-z0-9-]', () => {
    expect(sequenceFileName('board-spaltenwechsel-langsam (synthetisch)')).toBe('board-spaltenwechsel-langsam-synthetisch.json');
    expect(sequenceFileName('Ärger!')).toBe('aerger.json');
    expect(sequenceFileName('???')).toBe('sequenz.json');
  });

  it('Prüfung mit Grund', () => {
    const ok = JSON.parse(sequenceToJson(seq)) as Record<string, unknown>;
    const bad = (patch: Record<string, unknown>) => () => parseSequence({ ...ok, ...patch });
    expect(() => parseSequence(null)).toThrow(/kein JSON-Objekt/);
    expect(bad({ name: '' })).toThrow(/name fehlt/);
    expect(bad({ version: 2 })).toThrow(/version muss 1/);
    expect(bad({ view: 'tabelle' })).toThrow(/view ist/);
    expect(bad({ liftAt: 'x' })).toThrow(/liftAt/);
    expect(bad({ params: { hysteresisPx: 8 } })).toThrow(/params.deadzonePx/);
    expect(bad({ params: { ...PARAMS, nearest: 'ja' } })).toThrow(/nearest/);
    expect(bad({ points: [] })).toThrow(/points fehlt/);
    expect(bad({ points: [[0, 1, 2]] })).toThrow(/points\[0\]/);
    expect(bad({ points: [[0, 1, 2, 9]] })).toThrow(/Art muss 0–3/);
    expect(bad({ points: [[5, 1, 2, 0], [4, 1, 2, 1]] })).toThrow(/rückwärts/);
    expect(bad({ geometry: { ...(ok.geometry as object), grabX: 'x' } })).toThrow(/geometry.grabX/);
    expect(bad({ geometry: { ...(ok.geometry as object), rowModels: [{ week: 'W', cells: [{ columnId: 'a', itemIds: ['x'], heights: [] }] }] } })).toThrow(/gleich lange/);
    expect(bad({ expected: { targets: [{ section: 1, index: 0 }] } })).toThrow(/passt nicht zur Ansicht board/);
    expect(bad({ expected: {} })).toThrow(/expected.targets/);
    const mob = JSON.parse(sequenceToJson(mobileSequences()[0])) as Record<string, unknown>;
    expect(() => parseSequence({ ...mob, geometry: { ...(mob.geometry as object), hitPoint: 'mitte' } })).toThrow(/hitPoint/);
    expect(() => parseSequence({ ...mob, geometry: { ...(mob.geometry as object), cardYs: [[0, 'x']] } })).toThrow(/geometry.cardYs/);
    expect(() => parseSequence({ ...mob, geometry: { ...(mob.geometry as object), cardHs: [[44, null]] } })).not.toThrow(); // Loch
    const cal = JSON.parse(sequenceToJson(calendarSequences()[0])) as Record<string, unknown>;
    expect(() => parseSequence({ ...cal, geometry: { ...(cal.geometry as object), start: { kind: 4 } } })).toThrow(/geometry.start/);
    expect(() => parseSequence({ ...cal, geometry: { ...(cal.geometry as object), timeRangesEnabled: 1 } })).toThrow(/timeRangesEnabled/);
  });
});
