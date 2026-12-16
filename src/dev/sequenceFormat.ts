// Gesten-Sequenzen (Plan §4.1 tests/sequences/*.json, §10.2 Wiedergabe gegen hitTest/insertionIndex/relayout in Vitest,
// §3.2 P1-Gate „aufgezeichnete Gesten → erwartete Zielwechsel“; Befund gesture-recorder-sequenzen): Format, Prüfung und
// Wiedergabe als reines TypeScript. gestureRecorder.ts schreibt dieses Format im UI-Thread, tests/unit/sequences.test.ts
// spielt jede Datei gegen den Kern ab. Beschreibung des Formats: tests/sequences/README.md.
//
// Wiedergabe je Ansicht – dieselben Kern-Aufrufe wie der Controller:
//   board    – hitTest (Zelle, Hysterese) + insertionIndex (Totzone) gegen das Layout des aktuellen Ziels; beim Zielwechsel
//              moveItemInRows von den Modellen beim Lift aus, layoutRow/rowTops für alle Zeilen neu (Voll-Neubau). Der
//              Controller rechnet nur die betroffenen Zeilen (relayoutAffected) und schreibt sie fort (applyRelayoutDelta);
//              das Ergebnis ist dasselbe (tests/unit/geometry.test.ts „applyRelayoutDelta = Voll-Neubau“). Scroll-Anker wie
//              relayout(). Kein Treffer (Lücke zwischen Zellen) behält das Ziel.
//   mobile   – listHitTest gegen das angezeigte Layout (makeReflowSpec des aktuellen Ziels; r13-k2: with the holds of holdAboveTarget
//              as in the controller). Löcher in cardYs/cardHs (Kasterl
//              beim Lift noch nicht gemessen) hält der Recorder als NaN fest; im JSON werden sie null, die Wiedergabe liest
//              null wieder als NaN – listHitTest zählt sie wie im Controller nach Stapelreihenfolge.
//   calendar – calendarTarget mit dem bisherigen Ziel; Raster-Totzone in px wie im Controller.
// Ein Zielwechsel ist jedes Ergebnis ungleich dem bisherigen Ziel; Startziel ist die Quelle (Kalender: geometry.start).
// Punkte vor `liftAt` (Haltezeit) zählen nicht; 'up' trifft noch einmal (wie onEnd), 'cancel' beendet ohne Treffer.

import type { Id, IsoWeek } from '@/core/domain/types';
import { holdAboveTarget, makeReflowSpec } from '@/core/layout/listReflow';
import { layoutRow, moveItemInRows, rowTops, type LayoutParams, type RowModel } from '@/core/layout/relayoutWorklet';
import { calendarTarget, NO_CALENDAR_TARGET, sameCalendarTarget, type CalendarHitGeometry, type CalendarTarget } from '@/core/physics/calendarHit';
import { hitTest, type Rect } from '@/core/physics/hitTest';
import { insertionIndex } from '@/core/physics/insertionIndex';
import { listHitTest, type ListGeometry } from '@/core/physics/listHitTest';

import { PERF_VIEWS, slug, type PerfView } from './perfStats';

export const SEQUENCE_VERSION = 1;

/** Punktarten (recordPoint): 0 down · 1 move · 2 up · 3 cancel. */
export const POINT_DOWN = 0;
export const POINT_MOVE = 1;
export const POINT_UP = 2;
export const POINT_CANCEL = 3;

/** [t ms seit dem Pointer-Down, x, y in Fensterkoordinaten, Art] – optional als 5. Wert scrollY des Scroll-Containers. */
export type SeqPoint = [number, number, number, number] | [number, number, number, number, number];

/** Trefferpunkt: Ghost-Mittelpunkt (Plan §5.6) oder Finger. */
export type HitPoint = 'center' | 'finger';

export interface SequenceParams {
  hysteresisPx: number;
  deadzonePx: number;
  /** Handy: Lücken zwischen Abschnitten gehören zum nächsten Abschnitt (listHitTest `nearest`), Default true. */
  nearest?: boolean;
}

/** Board: genau die Eingaben von hitAndRelayout/relayout (Modelle beim Lift, Spalten, Container, Griff). */
export interface BoardSeqGeometry {
  layoutParams: LayoutParams;
  cellX: number[];
  rowModels: RowModel[];
  activeId: Id;
  source: { week: IsoWeek; columnId: Id; index: number };
  containerX: number;
  containerY: number;
  scrollY: number;
  grabX: number;
  grabY: number;
  ghostW: number;
  ghostH: number;
}

export interface BoardSeqTarget {
  week: IsoWeek;
  columnId: Id;
  index: number;
}

/**
 * Handy: ListGeometry (Ruhe-Layout) + ReflowSpec-Parameter + Container und Griff. Wie der Controller sie meldet: `tops`
 * aufsummiert (Abschnitte untereinander), eingeklappte Abschnitte mit Höhe 0 (kein Ziel), `emptyHeight` = Höhe der leeren
 * Liste (EMPTY_LIST_H, 48). In cardYs/cardHs steht ein Loch als NaN (im Speicher) bzw. null (im JSON).
 */
export interface MobileSeqGeometry {
  sectionIds?: Id[];
  tops: number[];
  heights: number[];
  count: number;
  listOffset: number;
  cardYs: (number | null)[][];
  cardHs: (number | null)[][];
  cardCounts: number[];
  gapHeight: number;
  spacing: number;
  emptyHeight: number;
  source: { section: number; index: number };
  hitPoint: HitPoint;
  containerY: number;
  scrollY: number;
  grabY: number;
  ghostH: number;
}

export interface MobileSeqTarget {
  section: number;
  index: number;
}

/** Kalender: CalendarHitGeometry + Scroll, Griff, Ghost; `start` = Ziel beim Lift (sonst kein Ziel). */
export interface CalendarSeqGeometry extends Omit<CalendarHitGeometry, 'sectionTops' | 'sectionHeights'> {
  sectionTops: number[];
  sectionHeights: number[];
  hitPoint: HitPoint;
  scrollY: number;
  grabX: number;
  grabY: number;
  ghostW: number;
  ghostH: number;
  start?: CalendarTarget;
}

interface SequenceBase {
  version: 1;
  name: string;
  device?: string;
  note?: string;
  /** Zeitpunkt des Lifts (ms seit dem Down); Punkte davor zählen nicht. Default 0. */
  liftAt?: number;
  params: SequenceParams;
  points: SeqPoint[];
}

export interface BoardSequence extends SequenceBase {
  view: 'board';
  expected: { targets: BoardSeqTarget[] };
  geometry: BoardSeqGeometry;
}

export interface MobileSequence extends SequenceBase {
  view: 'mobile';
  expected: { targets: MobileSeqTarget[] };
  geometry: MobileSeqGeometry;
}

export interface CalendarSequence extends SequenceBase {
  view: 'calendar';
  expected: { targets: CalendarTarget[] };
  geometry: CalendarSeqGeometry;
}

export type SequenceV1 = BoardSequence | MobileSequence | CalendarSequence;
export type SeqTarget = BoardSeqTarget | MobileSeqTarget | CalendarTarget;

// ---------------------------------------------------------------------------------------------
// Prüfung
// ---------------------------------------------------------------------------------------------

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isNumArray(v: unknown): v is number[] {
  return Array.isArray(v) && v.every(isNum);
}

/** Kasterl-Lagen am Handy: Zahlen, Löcher als null (JSON-Form von NaN). */
function isHoleyNumArray(v: unknown): v is (number | null)[] {
  return Array.isArray(v) && v.every((x) => x === null || isNum(x));
}

function isStrArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

class SequenceError extends Error {
  constructor(name: string, message: string) {
    super(`Sequenz „${name}“: ${message}`);
    this.name = 'SequenceError';
  }
}

function needNums(o: Obj, keys: readonly string[], where: string, name: string): void {
  for (const k of keys) if (!isNum(o[k])) throw new SequenceError(name, `${where}.${k} muss eine Zahl sein`);
}

function checkBoardGeometry(g: Obj, name: string): void {
  needNums(g, ['containerX', 'containerY', 'scrollY', 'grabX', 'grabY', 'ghostW', 'ghostH'], 'geometry', name);
  if (!isObj(g.layoutParams)) throw new SequenceError(name, 'geometry.layoutParams fehlt');
  needNums(g.layoutParams, ['columnWidth', 'maxSubColumns', 'rowMinHeight', 'cardGap'], 'geometry.layoutParams', name);
  if (!isNumArray(g.cellX)) throw new SequenceError(name, 'geometry.cellX muss ein Zahlen-Array sein');
  if (typeof g.activeId !== 'string' || g.activeId === '') throw new SequenceError(name, 'geometry.activeId fehlt');
  const s = g.source;
  if (!isObj(s) || typeof s.week !== 'string' || typeof s.columnId !== 'string' || !isNum(s.index)) {
    throw new SequenceError(name, 'geometry.source braucht week, columnId und index');
  }
  if (!Array.isArray(g.rowModels) || g.rowModels.length === 0) throw new SequenceError(name, 'geometry.rowModels fehlt');
  for (const row of g.rowModels) {
    if (!isObj(row) || typeof row.week !== 'string' || !Array.isArray(row.cells)) throw new SequenceError(name, 'rowModels: Zeile ohne week/cells');
    if (row.cells.length > g.cellX.length) throw new SequenceError(name, `rowModels ${row.week}: mehr Zellen als cellX`);
    for (const c of row.cells) {
      if (!isObj(c) || typeof c.columnId !== 'string' || !isStrArray(c.itemIds) || !isNumArray(c.heights) || c.itemIds.length !== c.heights.length) {
        throw new SequenceError(name, `rowModels ${row.week}: Zelle braucht columnId, itemIds und gleich lange heights`);
      }
    }
  }
}

function checkMobileGeometry(g: Obj, name: string): void {
  needNums(g, ['count', 'listOffset', 'gapHeight', 'spacing', 'emptyHeight', 'containerY', 'scrollY', 'grabY', 'ghostH'], 'geometry', name);
  for (const k of ['tops', 'heights', 'cardCounts']) if (!isNumArray(g[k])) throw new SequenceError(name, `geometry.${k} muss ein Zahlen-Array sein`);
  for (const k of ['cardYs', 'cardHs']) {
    const v = g[k];
    if (!Array.isArray(v) || !v.every(isHoleyNumArray)) throw new SequenceError(name, `geometry.${k} muss ein Array von Zahlen-Arrays sein (Löcher als null)`);
  }
  const s = g.source;
  if (!isObj(s) || !isNum(s.section) || !isNum(s.index)) throw new SequenceError(name, 'geometry.source braucht section und index');
  if (g.hitPoint !== 'center' && g.hitPoint !== 'finger') throw new SequenceError(name, "geometry.hitPoint ist 'center' oder 'finger'");
}

function isCalendarTarget(t: unknown): t is CalendarTarget {
  return isObj(t) && isNum(t.kind) && isNum(t.day) && isNum(t.section) && isNum(t.startMin);
}

function checkCalendarGeometry(g: Obj, name: string): void {
  needNums(
    g,
    ['dayCount', 'columnWidth', 'gridLeft', 'gridTop', 'gridHeight', 'allDayTop', 'allDayHeight', 'trayTop', 'trayHeight', 'sectionCount', 'pxPerMin', 'snapMinutes', 'durationMin', 'scrollY', 'grabX', 'grabY', 'ghostW', 'ghostH'],
    'geometry',
    name,
  );
  if (typeof g.timeRangesEnabled !== 'boolean') throw new SequenceError(name, 'geometry.timeRangesEnabled muss true oder false sein');
  if (!isNumArray(g.sectionTops) || !isNumArray(g.sectionHeights)) throw new SequenceError(name, 'geometry.sectionTops/sectionHeights müssen Zahlen-Arrays sein');
  if (g.hitPoint !== 'center' && g.hitPoint !== 'finger') throw new SequenceError(name, "geometry.hitPoint ist 'center' oder 'finger'");
  if (g.start !== undefined && !isCalendarTarget(g.start)) throw new SequenceError(name, 'geometry.start braucht kind, day, section, startMin');
}

function checkTarget(view: PerfView, t: unknown): boolean {
  if (view === 'board') return isObj(t) && typeof t.week === 'string' && typeof t.columnId === 'string' && isNum(t.index);
  if (view === 'mobile') return isObj(t) && isNum(t.section) && isNum(t.index);
  return isCalendarTarget(t);
}

/** Geparstes JSON prüfen und als Sequenz liefern; wirft mit Dateiname und Grund (deutsch). */
export function parseSequence(json: unknown): SequenceV1 {
  if (!isObj(json)) throw new SequenceError('?', 'kein JSON-Objekt');
  const name = typeof json.name === 'string' && json.name.trim() !== '' ? json.name : '';
  if (!name) throw new SequenceError('?', 'name fehlt');
  if (json.version !== SEQUENCE_VERSION) throw new SequenceError(name, `version muss ${SEQUENCE_VERSION} sein`);
  const view = json.view;
  if (typeof view !== 'string' || !(PERF_VIEWS as readonly string[]).includes(view)) throw new SequenceError(name, "view ist 'board', 'mobile' oder 'calendar'");
  if (json.liftAt !== undefined && !isNum(json.liftAt)) throw new SequenceError(name, 'liftAt muss eine Zahl sein');
  if (!isObj(json.params)) throw new SequenceError(name, 'params fehlt');
  needNums(json.params, ['hysteresisPx', 'deadzonePx'], 'params', name);
  if (json.params.nearest !== undefined && typeof json.params.nearest !== 'boolean') throw new SequenceError(name, 'params.nearest muss true oder false sein');
  if (!Array.isArray(json.points) || json.points.length === 0) throw new SequenceError(name, 'points fehlt oder ist leer');
  let lastT = -Infinity;
  json.points.forEach((p, i) => {
    if (!isNumArray(p) || (p.length !== 4 && p.length !== 5)) throw new SequenceError(name, `points[${i}] ist kein [t, x, y, Art] bzw. [t, x, y, Art, scrollY]`);
    if (!Number.isInteger(p[3]) || p[3] < POINT_DOWN || p[3] > POINT_CANCEL) throw new SequenceError(name, `points[${i}]: Art muss 0–3 sein`);
    if (p[0] < lastT) throw new SequenceError(name, `points[${i}]: Zeit läuft rückwärts`);
    lastT = p[0];
  });
  if (!isObj(json.geometry)) throw new SequenceError(name, 'geometry fehlt');
  if (view === 'board') checkBoardGeometry(json.geometry, name);
  else if (view === 'mobile') checkMobileGeometry(json.geometry, name);
  else checkCalendarGeometry(json.geometry, name);
  const expected = json.expected;
  if (!isObj(expected) || !Array.isArray(expected.targets)) throw new SequenceError(name, 'expected.targets fehlt');
  expected.targets.forEach((t, i) => {
    if (!checkTarget(view as PerfView, t)) throw new SequenceError(name, `expected.targets[${i}] passt nicht zur Ansicht ${view}`);
  });
  return json as unknown as SequenceV1;
}

// ---------------------------------------------------------------------------------------------
// Wiedergabe
// ---------------------------------------------------------------------------------------------

export interface BoardReplayLayout {
  rects: Rect[];
  /** Je Zelle die Mitten (Inhaltskoordinaten) ohne das gezogene Kasterl – Eingabe für insertionIndex. */
  midYs: number[][];
  cells: { week: IsoWeek; columnId: Id }[];
  tops: number[];
  heights: number[];
}

/**
 * Voll-Neubau aus den Modellen (gleiches Ergebnis wie relayoutAffected + applyRelayoutDelta im Controller): Zeilen legen,
 * Zellrechtecke in Inhaltskoordinaten, Mitten ohne `activeId`.
 */
export function boardReplayLayout(models: readonly RowModel[], p: LayoutParams, cellX: readonly number[], activeId: Id): BoardReplayLayout {
  const results = models.map((m) => layoutRow(m, p));
  const heights = results.map((r) => r.height);
  const tops = rowTops(heights);
  const rects: Rect[] = [];
  const midYs: number[][] = [];
  const cells: { week: IsoWeek; columnId: Id }[] = [];
  results.forEach((res, r) => {
    res.cells.forEach((cell, c) => {
      rects.push({ x: cellX[c], y: tops[r], w: p.columnWidth, h: res.height });
      const mids: number[] = [];
      cell.itemIds.forEach((id, i) => {
        if (id !== activeId) mids.push(tops[r] + cell.ys[i] + cell.heights[i] / 2);
      });
      midYs.push(mids);
      cells.push({ week: res.week, columnId: cell.columnId });
    });
  });
  return { rects, midYs, cells, tops, heights };
}

/** Scroll-Anker wie relayout(): die Zeile am oberen Viewport-Rand behält ihre Oberkante (nicht die erste Zeile). */
function anchoredScroll(scrollY: number, before: BoardReplayLayout, after: BoardReplayLayout): number {
  for (let i = 0; i < before.tops.length; i++) {
    if (scrollY >= before.tops[i] && scrollY < before.tops[i] + before.heights[i]) {
      return i > 0 ? scrollY + (after.tops[i] - before.tops[i]) : scrollY;
    }
  }
  return scrollY;
}

/** Höhe des gezogenen Kasterls aus den Modellen (wie cardTargets[id].h; ohne Fund 44 wie im Controller). */
function activeHeight(g: BoardSeqGeometry): number {
  for (const row of g.rowModels) {
    for (const cell of row.cells) {
      const i = cell.itemIds.indexOf(g.activeId);
      if (i >= 0) return cell.heights[i];
    }
  }
  return 44;
}

/** Punkte ab dem Lift; bricht bei 'cancel' ab (ohne Treffer) und nach 'up' (mit Treffer). */
function* activePoints(seq: SequenceV1): Generator<SeqPoint> {
  const lift = seq.liftAt ?? 0;
  for (const p of seq.points) {
    if (p[0] < lift) continue;
    if (p[3] === POINT_CANCEL) return;
    yield p;
    if (p[3] === POINT_UP) return;
  }
}

function replayBoard(seq: BoardSequence): BoardSeqTarget[] {
  const g = seq.geometry;
  const { hysteresisPx, deadzonePx } = seq.params;
  const src = g.source;
  const height = activeHeight(g);
  let layout = boardReplayLayout(g.rowModels, g.layoutParams, g.cellX, g.activeId);
  let cell = layout.cells.findIndex((c) => c.week === src.week && c.columnId === src.columnId);
  let index = src.index;
  let scrollY = g.scrollY;
  const targets: BoardSeqTarget[] = [];
  for (const p of activePoints(seq)) {
    const recordedScroll = p.length === 5;
    if (recordedScroll) scrollY = p[4];
    const cx = p[1] - g.grabX + g.ghostW / 2 - g.containerX;
    const cy = p[2] - g.grabY + g.ghostH / 2 - g.containerY + scrollY;
    const hit = hitTest(cx, cy, layout.rects, cell, hysteresisPx);
    if (hit < 0) continue; // Lücke zwischen den Zellen: Ziel bleibt
    const same = hit === cell;
    const next = insertionIndex(cy, layout.midYs[hit] ?? [], same ? index : -1, deadzonePx);
    if (same && next === index) continue;
    const before = layout;
    const target = layout.cells[hit];
    const moved = moveItemInRows(g.rowModels, {
      itemId: g.activeId,
      height,
      fromWeek: src.week,
      fromColumnId: src.columnId,
      toWeek: target.week,
      toColumnId: target.columnId,
      toIndex: next,
    });
    layout = boardReplayLayout(moved, g.layoutParams, g.cellX, g.activeId);
    cell = hit;
    index = next;
    targets.push({ week: target.week, columnId: target.columnId, index: next });
    if (!recordedScroll) scrollY = anchoredScroll(scrollY, before, layout);
  }
  return targets;
}

/** Löcher (null aus dem JSON) als NaN, wie der Controller sie im Speicher hält (gestureRecorder: denseRows). */
function holesAsNaN(rows: readonly (readonly (number | null)[])[]): number[][] {
  return rows.map((r) => r.map((v) => (v === null ? Number.NaN : v)));
}

function replayMobile(seq: MobileSequence): MobileSeqTarget[] {
  const g = seq.geometry;
  const { hysteresisPx, deadzonePx } = seq.params;
  const nearest = seq.params.nearest ?? true;
  const cardYs = holesAsNaN(g.cardYs);
  const cardHs = holesAsNaN(g.cardHs);
  const lg: ListGeometry = { tops: g.tops, heights: g.heights, count: g.count, listOffset: g.listOffset, cardYs, cardHs, cardCounts: g.cardCounts };
  let cur: MobileSeqTarget = { section: g.source.section, index: g.source.index };
  let scrollY = g.scrollY;
  const targets: MobileSeqTarget[] = [];
  const specFor = (t: MobileSeqTarget) => makeReflowSpec(cardHs, g.cardCounts, g.count, g.source.section, g.source.index, t.section, t.index, g.gapHeight, g.spacing, g.emptyHeight);
  // as the controller: the lift's spec has no holds, each hit holds what lies above it (r13-k2 holdAboveTarget)
  let spec = specFor(cur);
  for (const p of activePoints(seq)) {
    if (p.length === 5) scrollY = p[4];
    const y = g.hitPoint === 'finger' ? p[2] : p[2] - g.grabY + g.ghostH / 2;
    const hit = listHitTest(y - g.containerY + scrollY, lg, spec, cur.section, cur.index, hysteresisPx, deadzonePx, nearest);
    if (hit.section === cur.section && hit.index === cur.index) continue;
    cur = { section: hit.section, index: hit.index };
    spec = holdAboveTarget(spec, specFor(cur));
    targets.push(cur);
  }
  return targets;
}

function replayCalendar(seq: CalendarSequence): CalendarTarget[] {
  const g = seq.geometry;
  const { hysteresisPx, deadzonePx } = seq.params;
  let prev: CalendarTarget = { ...(g.start ?? NO_CALENDAR_TARGET) };
  let scrollY = g.scrollY;
  const targets: CalendarTarget[] = [];
  for (const p of activePoints(seq)) {
    if (p.length === 5) scrollY = p[4];
    const finger = g.hitPoint === 'finger';
    const px = finger ? p[1] : p[1] - g.grabX + g.ghostW / 2;
    const py = finger ? p[2] : p[2] - g.grabY + g.ghostH / 2;
    const t = calendarTarget(g, px, py, p[2] - g.grabY, scrollY, prev, hysteresisPx, deadzonePx);
    if (!sameCalendarTarget(t, prev)) targets.push(t);
    prev = t;
  }
  return targets;
}

/** Sequenz gegen den Kern abspielen; liefert die Zielwechsel in Reihenfolge (Vergleich mit expected.targets). */
export function replaySequence(seq: SequenceV1): SeqTarget[] {
  if (seq.view === 'board') return replayBoard(seq);
  if (seq.view === 'mobile') return replayMobile(seq);
  return replayCalendar(seq);
}

// ---------------------------------------------------------------------------------------------
// Datei
// ---------------------------------------------------------------------------------------------

/** JSON mit zwei Leerzeichen, Punkte eine Zeile je Punkt (lesbare Diffs); `points` steht zuletzt. */
export function sequenceToJson(seq: SequenceV1): string {
  const { points, ...rest } = seq;
  const head = JSON.stringify({ ...rest, points: [] }, null, 2);
  const body = points.map((p) => `    ${JSON.stringify(p)}`).join(',\n');
  return `${head.replace('"points": []', () => (points.length > 0 ? `"points": [\n${body}\n  ]` : '"points": []'))}\n`;
}

/** Dateiname unter tests/sequences/: nur [a-z0-9-] plus .json. */
export function sequenceFileName(name: string): string {
  return `${slug(name) || 'sequenz'}.json`;
}
