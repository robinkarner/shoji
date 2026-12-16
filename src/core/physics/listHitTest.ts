// Hit-Test für vertikal gestapelte Abschnitte mit Kasterl-Listen (Plan §5.6, §6.3): Handy-Board (Spalten als
// Abschnitte untereinander) und Zeitband-Abschnitte im Kalender. Dieselbe Hysterese wie hitTest/insertionIndex:
// Austritt erst `hysteresis` Pixel hinter der Grenze (HYSTERESIS_PX), Listenindex wechselt `deadZone` Pixel hinter
// der Nachbar-Mitte (INSERT_DEADZONE_PX). Die Konstanten übergibt der Aufrufer, die Worklets schließen nur über Argumente.
// Robust gegen veraltete Geometrie: `count` begrenzt die gültigen Einträge; längere Arrays (Phantome einer anderen
// Seite) werden ignoriert, Abschnitte ohne Höhe zählen nicht. Ein Loch in der Kasterl-Geometrie (Kasterl noch nicht
// gemeldet) zählt beim Index nach Stapelreihenfolge mit: es liegt über y, sobald ein späteres gemessenes Kasterl über y
// liegt; Löcher hinter dem letzten gemessenen Kasterl über y gelten als darunter. Indizes sind damit Datenindizes wie in
// listReflow (makeReflowSpec, reflowGapTop) und beim Drop.
//
// Handy (listHitTest): getestet wird wie am Board gegen das ANGEZEIGTE Layout des aktuellen Ziels (Plan §5.6: sichtbare
// Nachbar-Mitte), also Ruhe-Geometrie + Reflow-Versätze der aktuellen ReflowSpec (Quelle geschlossen, Lücke offen).
// Beim Lift ist das Ziel die Quelle selbst (Lücke = Ghost-Höhe an der Quellstelle), die Anzeige gleich dem Ruhe-Layout:
// kein Sprung ohne Bewegung. Die Rückkopplung Ziel → Anzeige → Ziel schwingt nicht: nach einem Wechsel liegt die
// gekreuzte Nachbar-Mitte um die Lückenhöhe weiter weg, das Hysteresefenster wird nur breiter (wie insertionIndex am Board).

import { reflowCardShift, reflowSectionGrowth, reflowSectionShift, type ReflowSpec } from '../layout/listReflow';

export interface ListGeometry {
  /** Oberkante je Abschnitt in Inhaltskoordinaten des Ruhe-Layouts (ohne Reflow-Versätze), aufsteigend sortiert. */
  tops: ArrayLike<number>;
  heights: ArrayLike<number>;
  /** Zahl der gültigen Abschnitte. */
  count: number;
  /** Abstand Abschnittsoberkante → Listenoberkante (Abschnittskopf). */
  listOffset: number;
  /** r12s/p13: the offset per section where they differ (a column's compartments are sections of their own); else listOffset. */
  listOffsets?: ArrayLike<number>;
  /** Je Abschnitt: Kasterl-Oberkanten relativ zur Listenoberkante und Kasterl-Höhen (Ruhe-Layout). */
  cardYs: readonly ArrayLike<number>[];
  cardHs: readonly ArrayLike<number>[];
  /** Je Abschnitt die Zahl der Kasterl (Datenstand, Löcher eingeschlossen). */
  cardCounts: ArrayLike<number>;
}

/** Section top → list top of section `section` (listOffsets where given, else listOffset). */
export function listOffsetOf(g: Pick<ListGeometry, 'listOffset' | 'listOffsets'>, section: number): number {
  'worklet';
  const offs = g.listOffsets;
  return offs !== undefined && section >= 0 && section < offs.length ? offs[section] : g.listOffset;
}

export interface ListHit {
  section: number; // −1 = kein Abschnitt
  index: number; // Einfügeindex ohne das gehobene Kasterl gezählt; −1 ohne Abschnitt
}

/** Nächster gültiger Abschnitt (Höhe > 0) ab `from` in Richtung `dir`; −1, wenn keiner. */
function validNeighbor(heights: ArrayLike<number>, from: number, dir: number, n: number): number {
  'worklet';
  for (let i = from; i >= 0 && i < n; i += dir) if (heights[i] > 0) return i;
  return -1;
}

/** Angezeigte Oberkante eines Abschnitts: Ruhe-Oberkante plus Reflow-Versatz (`spec` null = Ruhe-Layout). */
function shownTop(tops: ArrayLike<number>, i: number, spec: ReflowSpec | null): number {
  'worklet';
  return spec ? tops[i] + reflowSectionShift(i, spec) : tops[i];
}

/** Angezeigte Höhe eines Abschnitts: Ruhe-Höhe plus Reflow-Wachstum (`spec` null = Ruhe-Layout). */
function shownHeight(heights: ArrayLike<number>, i: number, spec: ReflowSpec | null): number {
  'worklet';
  return spec ? heights[i] + reflowSectionGrowth(i, spec) : heights[i];
}

/** Obere Grenze eines Abschnitts; mit `nearest` die Mitte der Lücke zum Vorgänger, beim ersten −∞. */
function sectionLow(tops: ArrayLike<number>, heights: ArrayLike<number>, i: number, n: number, nearest: boolean, spec: ReflowSpec | null): number {
  'worklet';
  const top = shownTop(tops, i, spec);
  if (!nearest) return top;
  const p = validNeighbor(heights, i - 1, -1, n);
  return p < 0 ? -Infinity : (shownTop(tops, p, spec) + shownHeight(heights, p, spec) + top) / 2;
}

/** Untere Grenze eines Abschnitts; mit `nearest` die Mitte der Lücke zum Nachfolger, beim letzten +∞. */
function sectionHigh(tops: ArrayLike<number>, heights: ArrayLike<number>, i: number, n: number, nearest: boolean, spec: ReflowSpec | null): number {
  'worklet';
  const bottom = shownTop(tops, i, spec) + shownHeight(heights, i, spec);
  if (!nearest) return bottom;
  const q = validNeighbor(heights, i + 1, 1, n);
  return q < 0 ? Infinity : (bottom + shownTop(tops, q, spec)) / 2;
}

/** sectionAtY auf dem angezeigten Layout (`spec` null = Ruhe-Layout). Gültig ist ein Abschnitt mit Ruhe-Höhe > 0. */
function sectionIn(
  y: number,
  tops: ArrayLike<number>,
  heights: ArrayLike<number>,
  count: number,
  current: number,
  hysteresis: number,
  nearest: boolean,
  spec: ReflowSpec | null,
): number {
  'worklet';
  const n = Math.min(count, tops.length, heights.length);
  if (current >= 0 && current < n && heights[current] > 0) {
    const lo = sectionLow(tops, heights, current, n, nearest, spec);
    const hi = sectionHigh(tops, heights, current, n, nearest, spec);
    if (y >= lo - hysteresis && y <= hi + hysteresis) return current;
  }
  for (let i = 0; i < n; i++) {
    if (!(heights[i] > 0)) continue;
    if (y >= sectionLow(tops, heights, i, n, nearest, spec) && y < sectionHigh(tops, heights, i, n, nearest, spec)) return i;
  }
  return -1;
}

/**
 * Abschnitt unter `y` (Inhaltskoordinate). Eintritt: y in [Oberkante, Unterkante); Austritt aus `current` erst, wenn y
 * das um `hysteresis` vergrößerte Intervall verlässt. `nearest`: Lücken zwischen Abschnitten und die Ränder gehören zum
 * nächstgelegenen Abschnitt (Grenze = Lückenmitte, ebenfalls mit Hysterese); sonst liefert eine Lücke −1.
 */
export function sectionAtY(
  y: number,
  tops: ArrayLike<number>,
  heights: ArrayLike<number>,
  count: number,
  current: number,
  hysteresis: number,
  nearest: boolean,
): number {
  'worklet';
  return sectionIn(y, tops, heights, count, current, hysteresis, nearest, null);
}

/** Mitte eines Kasterls im angezeigten Layout; NaN bei einem Loch. `spec` null = Ruhe-Layout. */
function cardMid(offset: number, ys: ArrayLike<number>, hs: ArrayLike<number>, i: number, section: number, spec: ReflowSpec | null): number {
  'worklet';
  const mid = offset + ys[i] + hs[i] / 2;
  return spec ? mid + reflowCardShift(section, i, spec) : mid;
}

/** listInsertIndex auf dem angezeigten Layout eines Abschnitts (`spec` null = Ruhe-Layout). */
function insertIndexIn(
  y: number,
  offset: number,
  ys: ArrayLike<number>,
  hs: ArrayLike<number>,
  count: number,
  section: number,
  spec: ReflowSpec | null,
  skip: number,
  current: number,
  deadZone: number,
): number {
  'worklet';
  const n = Math.min(count, ys.length, hs.length);
  let candidate = 0;
  let holes = 0; // Löcher seit dem letzten gezählten Kasterl; zählen erst, wenn ein späteres Kasterl über y liegt
  let m = 0; // Einträge ohne skip, Löcher eingeschlossen
  for (let i = 0; i < n; i++) {
    if (i === skip) continue;
    m++;
    const mid = cardMid(offset, ys, hs, i, section, spec);
    if (mid !== mid) holes++;
    else if (mid < y) {
      candidate += holes + 1;
      holes = 0;
    }
  }
  if (current < 0 || current > m || candidate === current) return candidate;
  // Grenze = Mitte des Nachbarn, über den der Kandidat hinausgeht (wie insertionIndex): nach unten das letzte gemessene
  // Kasterl vor dem Kandidaten, nach oben das erste gemessene ab dem Kandidaten
  let lo = Number.NaN;
  let hi = Number.NaN;
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i === skip) continue;
    const mid = cardMid(offset, ys, hs, i, section, spec);
    if (mid === mid) {
      if (j < candidate) lo = mid;
      else if (hi !== hi) hi = mid;
    }
    j++;
  }
  const boundary = candidate > current ? lo : hi;
  if (boundary === boundary && Math.abs(y - boundary) < deadZone) return current;
  return candidate;
}

/**
 * Einfügeindex in einer Kasterl-Liste (Ruhe-Layout), gleiche Regel wie insertionIndex: Zahl der Nachbar-Mitten
 * oberhalb von `y`, Wechsel erst `deadZone` Pixel hinter der Nachbar-Mitte. Mitte = offset + cardYs[i] + cardHs[i] / 2;
 * `skip` ist das gehobene Kasterl (−1 = keins), `current` der bisherige Index in DIESER Liste (−1 nach einem
 * Abschnittswechsel). Löcher zählen nach Stapelreihenfolge (Kopfkommentar). Rechnet ohne Zwischen-Array.
 * Test oracle / reserve, not on the app path: listHitTest uses insertIndexIn (same rule on the displayed layout).
 */
export function listInsertIndex(
  y: number,
  offset: number,
  cardYs: ArrayLike<number>,
  cardHs: ArrayLike<number>,
  count: number,
  skip: number,
  current: number,
  deadZone: number,
): number {
  'worklet';
  return insertIndexIn(y, offset, cardYs, cardHs, count, -1, null, skip, current, deadZone);
}

/**
 * Abschnitt und Einfügeindex in einem Zug, gegen das angezeigte Layout: Ruhe-Geometrie `g` plus die Versätze der
 * aktuellen ReflowSpec `spec` (makeReflowSpec mit g.cardHs, g.cardCounts, g.count; dieselbe Spec, die die Kasterl
 * zeigen). Das gehobene Kasterl ist spec.srcSection/srcIndex (−1 = nicht auf dieser Seite) und zählt nicht mit; ohne
 * Ziel (dstSection −1) gilt das Ruhe-Layout mit der Quelle als Platzhalter. `currentSection`/`currentIndex` = bisheriges
 * Ziel (−1 = keins); der Index behält seine Totzone nur im selben Abschnitt.
 * r14-na (R14-L2, as the board's backAtStart): `y` over the lifted card's own place – its rest rectangle in its section, under
 * the section's shown top – gives the card's own index, before the dead zone. Past the next card and back, that card stood in
 * the card's place with its middle at or above the finger: the rule alone kept the swap („Umsortiert“ without a move).
 */
export function listHitTest(
  y: number,
  g: ListGeometry,
  spec: ReflowSpec,
  currentSection: number,
  currentIndex: number,
  hysteresis: number,
  deadZone: number,
  nearest: boolean,
): ListHit {
  'worklet';
  const section = sectionIn(y, g.tops, g.heights, g.count, currentSection, hysteresis, nearest, spec);
  if (section < 0) return { section: -1, index: -1 };
  const ys = section < g.cardYs.length ? g.cardYs[section] : undefined;
  const hs = section < g.cardHs.length ? g.cardHs[section] : undefined;
  const cnt = section < g.cardCounts.length ? g.cardCounts[section] : 0;
  if (!ys || !hs || !(cnt > 0)) return { section, index: 0 };
  const listTop = shownTop(g.tops, section, spec) + listOffsetOf(g, section);
  // R14-L2: over its own place the lifted card's own index (the cards before it), before the moved neighbours and the dead zone
  const src = spec.srcSection >= 0 && section === spec.srcSection ? spec.srcIndex : -1;
  if (src >= 0 && src < cnt && src < ys.length && src < hs.length) {
    const top = listTop + ys[src];
    if (top === top && y >= top && y < top + hs[src]) return { section, index: src };
  }
  const index = insertIndexIn(
    y,
    listTop,
    ys,
    hs,
    cnt,
    section,
    spec,
    spec.srcSection >= 0 && section === spec.srcSection ? spec.srcIndex : -1,
    section === currentSection ? currentIndex : -1,
    deadZone,
  );
  return { section, index };
}
