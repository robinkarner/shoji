// Hit-Test des Kalenders (Plan §6.4, §5.6): Ablage-Zeile, Ganztägig-Zeile, Tagesspalte per x mit Hysterese,
// Zeitband-Abschnitt (Lücken zwischen den Bändern sind neutral und gehören zum nächsten Band, Drop = placeInTimeRange)
// oder Uhrzeit im Stundenraster. Die Uhrzeit rastet auf snapMinutes, mit Totzone hinter der Rastergrenze;
// Start ≤ maxStart, damit das Ende ≤ 23:59 bleibt (Entscheidung 7). Snap-Geist: calendarSnapTop/calendarSnapHeight; in einem
// Zeitbereich zeigt der Kalender nur den Umriss des Abschnitts und den Landeplatz (calendarDock, r12fs/fs3, rangeSections.ts).
// Extended-Griffe (Plan §6.4): snapResizeEnd/snapResizeStart rasten den gezogenen Rand, Mindestdauer wie moveRules.
// Dazu die Randzonen links/rechts am Tagesraster für das Rand-Verweilen; den Countdown rechnet edgeStep (edgePaging.ts).
// Alle Funktionen sind Worklets und schließen nur über Argumente; Zielarten als Zahlen (CAL_*), im Rumpf als Literale.

import { sectionAtY } from './listHitTest';

/** Zielarten, gleiche Nummern wie das Ziel-Label am Ghost (useCalendarDrag: SnapTargetHandler). */
export const CAL_NONE = 0;
export const CAL_TRAY = 1;
export const CAL_ALL_DAY = 2;
export const CAL_RANGE = 3;
export const CAL_TIME = 4;

/** Letzte Minute des Tages (23:59, Entscheidung 7). */
export const DAY_LAST_MIN = 24 * 60 - 1;

export interface CalendarHitGeometry {
  dayCount: number;
  columnWidth: number;
  gridLeft: number; // Fensterkoordinate der ersten Tagesspalte
  gridTop: number; // Fensterkoordinate der Oberkante des Tageskörpers (Scroll-Viewport)
  gridHeight: number;
  allDayTop: number; // Fensterkoordinate der Ganztägig-Zeile
  allDayHeight: number;
  trayTop: number; // Fensterkoordinate der Ablage-Zeile bzw. -Seitenleiste
  trayHeight: number;
  /** Linke Kante und Breite der Ablage (Seitenleiste am breiten Bildschirm); fehlen sie, reicht die Ablage über die volle Breite. */
  trayLeft?: number;
  trayWidth?: number;
  /**
   * r14-ka2 (E15): 1 = the tray stands open as the drawer over the grid – its window rectangle (drawerTop … drawerWidth) is the tray
   * then, besides the tray's handle (trayTop …), and nothing beneath it is a target. Missing or 0 = no open drawer.
   */
  drawerShown?: number;
  drawerTop?: number;
  drawerHeight?: number;
  drawerLeft?: number;
  drawerWidth?: number;
  timeRangesEnabled: boolean;
  /** Zeitband-Abschnitte in Inhaltskoordinaten des Tageskörpers (wie scrollY), nach Oberkante sortiert. */
  sectionTops: ArrayLike<number>;
  sectionHeights: ArrayLike<number>;
  sectionCount: number;
  pxPerMin: number; // nur Stundenraster (timeRangesEnabled false)
  snapMinutes: number;
  durationMin: number; // Dauer des gezogenen Elements
  /**
   * Landing places in the time ranges (r12fs/fs3, rangeDockRect), flat by `day · sectionCount + section`: top in content
   * coordinates like sectionTops, left relative to the day column, width and height (0 = none). Missing = no landing place.
   */
  dockTops?: ArrayLike<number>;
  dockLefts?: ArrayLike<number>;
  dockWidths?: ArrayLike<number>;
  dockHeights?: ArrayLike<number>;
  /** 1 = the section's one block steps aside for the place (rangeDockRect `split`); missing = never. */
  dockSplits?: ArrayLike<number>;
  /** r13-kd2: 1 = the place lies over blocks, drawn above them as an outline (rangeDockRect `over`); missing = never. */
  dockOvers?: ArrayLike<number>;
  /**
   * r13-kd2 (R13-KD2-B3): the hour grid's clock times at which the dragged item, dropped there, starts a joint lower (it starts
   * where another block ends and stands over it; core/layout/calendarPacking hourJointStarts), flat as `day · 1440 + minute`:
   * the time window of the drop stands as the block will. Missing = none.
   */
  jointStarts?: ArrayLike<number>;
  /** The joint's height in px (BLOCK_JOINT_PX) for jointStarts. */
  jointPx?: number;
  /**
   * r13-kd6b (R13-KD6B-B4): per day the time-range section open over the bands below it („+ n weitere“ clicked; −1 none) and its
   * card's height in px from the section's top (sectionTops). Over the card the target is that section – the bands beneath it are
   * covered. Missing = none open.
   */
  openSections?: ArrayLike<number>;
  openHeights?: ArrayLike<number>;
}

/** Landing place of a time-range target: top in content coordinates, left relative to the day column. */
export interface CalendarDockRect {
  top: number;
  left: number;
  width: number;
  height: number;
  /** 1 = the section's one block narrows to the left cell while the target holds (the split preview), else 0. */
  split: number;
  /** r13-kd2: 1 = the place lies over blocks (an outline above them), else 0. */
  over: number;
}

export interface CalendarTarget {
  kind: number; // CAL_*
  day: number; // −1 ohne Tag
  section: number; // nur CAL_RANGE, sonst −1
  startMin: number; // nur CAL_TIME, sonst −1
}

export const NO_CALENDAR_TARGET: CalendarTarget = { kind: 0, day: -1, section: -1, startMin: -1 };

/** Tagesspalte unter x mit Hysterese: die bisherige Spalte gilt bis `hysteresis` Pixel hinter ihren Rändern. */
export function dayAtX(x: number, gridLeft: number, columnWidth: number, dayCount: number, current: number, hysteresis: number): number {
  'worklet';
  if (dayCount <= 0 || !(columnWidth > 0)) return -1;
  if (current >= 0 && current < dayCount) {
    const left = gridLeft + current * columnWidth;
    if (x >= left - hysteresis && x <= left + columnWidth + hysteresis) return current;
  }
  const d = Math.floor((x - gridLeft) / columnWidth);
  return d >= 0 && d < dayCount ? d : -1;
}

/**
 * Startminute im Raster: rundet auf `snapMinutes`, klemmt auf [0, maxStart] mit
 * maxStart = ⌊(23:59 − Dauer) / Raster⌋ · Raster – Start bleibt auf dem Raster, Ende ≤ 23:59 (Entscheidung 7).
 * Hysterese: `current` (bisheriger Start, −1 = keiner) bleibt, bis die Rohzeit `deadZoneMin` hinter der Rastergrenze liegt.
 */
export function snapStartMinute(rawMin: number, snapMinutes: number, durationMin: number, current: number, deadZoneMin: number): number {
  'worklet';
  const step = snapMinutes > 0 ? snapMinutes : 1;
  const maxStart = Math.max(0, Math.floor((24 * 60 - 1 - durationMin) / step) * step);
  const candidate = Math.max(0, Math.min(maxStart, Math.round(rawMin / step) * step));
  if (current < 0 || current > maxStart || candidate === current) return candidate;
  if (Math.abs(rawMin - current) < step / 2 + deadZoneMin) return current;
  return candidate;
}

/** Ende beim Ziehen des unteren Rands: Raster, ≤ 23:59, mindestens Start + Mindestdauer (wie moveRules.resizeEnd). */
export function snapResizeEnd(rawEndMin: number, startMin: number, snapMinutes: number, minDurationMin: number): number {
  'worklet';
  const step = snapMinutes > 0 ? snapMinutes : 1;
  return Math.max(startMin + minDurationMin, Math.min(24 * 60 - 1, Math.round(rawEndMin / step) * step));
}

/**
 * Beginn beim Ziehen des oberen Rands: Raster, ≥ 00:00, höchstens Ende − Mindestdauer; das Ende bleibt fest
 * (wie moveRules.resizeStart). Die Mindestdauer schlägt das Raster.
 */
export function snapResizeStart(rawStartMin: number, endMin: number, snapMinutes: number, minDurationMin: number): number {
  'worklet';
  const step = snapMinutes > 0 ? snapMinutes : 1;
  return Math.min(endMin - minDurationMin, Math.max(0, Math.round(rawStartMin / step) * step));
}

function inSpan(v: number, start: number, size: number, grow: number): boolean {
  'worklet';
  return size > 0 && v >= start - grow && v < start + size + grow;
}

/**
 * r14-ka2: the pointer lies over the open drawer (E15) – false without one. The calendar's controller lets the drawer glide away as
 * soon as a lifted item is outside it (Frage 3), so the drag goes on over the whole grid.
 */
export function inDrawer(g: CalendarHitGeometry, px: number, py: number, grow = 0): boolean {
  'worklet';
  if (g.drawerShown !== 1 || g.drawerWidth === undefined) return false;
  return inSpan(py, g.drawerTop ?? 0, g.drawerHeight ?? 0, grow) && inSpan(px, g.drawerLeft ?? 0, g.drawerWidth, grow);
}

/**
 * r14-ka2 (Frage 3 „Hebt man ein Element aus der Schublade, gleitet sie weg“; Nachbesserung R14-KA2-B6 g, one rule for the
 * controller and its test): the open drawer lets a lifted item go – the pointer left it, or drew `awayX` px sideways from where it
 * was pressed (towards a day, also one under the drawer). Up and down inside it the item sorts there.
 */
export function drawerLetsGo(g: CalendarHitGeometry, px: number, py: number, downX: number, awayX: number): boolean {
  'worklet';
  return g.drawerShown === 1 && (Math.abs(px - downX) > awayX || !inDrawer(g, px, py));
}

/** Zeiger über der Ablage: Zeile über die volle Breite oder Seitenleiste links (dann auch waagrecht begrenzt); r14-ka2: die offene Schublade. */
function inTray(g: CalendarHitGeometry, px: number, py: number, grow: number): boolean {
  'worklet';
  if (inDrawer(g, px, py, grow)) return true;
  if (!inSpan(py, g.trayTop, g.trayHeight, grow)) return false;
  return g.trayWidth === undefined || inSpan(px, g.trayLeft ?? 0, g.trayWidth, grow);
}

function makeTarget(kind: number, day: number, section: number, startMin: number): CalendarTarget {
  'worklet';
  return { kind, day, section, startMin };
}

/**
 * r13-kd6b (R13-KD6B-B4): the section of `day` whose open card lies under `localY` (content coordinates like sectionTops), −1 none.
 * Defined before its user (worklet constants capture what they call when made).
 */
export function openSectionAt(g: CalendarHitGeometry, day: number, localY: number, sectionCount: number): number {
  'worklet';
  const opens = g.openSections;
  const heights = g.openHeights;
  if (opens === undefined || heights === undefined || day < 0 || day >= opens.length || day >= heights.length) return -1;
  const s = opens[day];
  if (s < 0 || s >= sectionCount) return -1;
  const top = g.sectionTops[s];
  return localY >= top && localY < top + heights[day] ? s : -1;
}

/**
 * Ziel im Tageskörper (Zeitbänder oder Stundenraster) für eine bereits bestimmte Tagesspalte.
 * Bänder: Abschnitt mit Hysterese; Lücken zwischen zwei Bändern sowie ober- und unterhalb aller Bänder gehören zum
 * nächsten Band (Grenze Lückenmitte, wie sectionIndexForMinute). Ohne gemessene Bänder kein Ziel.
 * Stundenraster: Oberkante der Box (`boxTopY`) rastet auf das Raster, Totzone `deadZonePx` in Minuten umgerechnet – es kennt nur
 * Uhrzeiten (r13-kf2: keine Bereichs-Zonen mehr).
 */
function gridTarget(
  g: CalendarHitGeometry,
  day: number,
  py: number,
  boxTopY: number,
  scrollY: number,
  prev: CalendarTarget,
  hysteresis: number,
  deadZonePx: number,
): CalendarTarget {
  'worklet';
  if (!g.timeRangesEnabled) {
    const ppm = g.pxPerMin > 0 ? g.pxPerMin : 1;
    const raw = (boxTopY - g.gridTop + scrollY) / ppm;
    return makeTarget(4, day, -1, snapStartMinute(raw, g.snapMinutes, g.durationMin, prev.kind === 4 ? prev.startMin : -1, deadZonePx / ppm));
  }
  const localY = py - g.gridTop + scrollY;
  const n = Math.min(g.sectionCount, g.sectionTops.length, g.sectionHeights.length);
  // R13-KD6B-B4: over a section's open card that section, whatever band lies beneath
  const open = openSectionAt(g, day, localY, n);
  if (open >= 0) return makeTarget(3, day, open, -1);
  const section = sectionAtY(localY, g.sectionTops, g.sectionHeights, n, prev.kind === 3 ? prev.section : -1, hysteresis, true);
  return section >= 0 ? makeTarget(3, day, section, -1) : makeTarget(0, -1, -1, -1);
}

/**
 * Kalender-Ziel unter dem Zeiger. `px`/`py` = Trefferpunkt in Fensterkoordinaten (Plan §5.6: Ghost-Mittelpunkt, der
 * Controller darf auch den Finger nehmen), `boxTopY` = Oberkante der Box (Stundenraster), `scrollY` = Scroll des
 * Tageskörpers, `prev` = bisheriges Ziel. Das bisherige Gebiet (Ablage, Ganztägig, Tageskörper) und die bisherige
 * Tagesspalte halten bis `hysteresis` Pixel hinter ihrer Grenze; der Eintritt in ein neues Gebiet gilt sofort.
 * Liefert je Aufruf ein neues Objekt; ein Zielwechsel ist `kind`, `day`, `section` oder `startMin` ungleich `prev`.
 */
export function calendarTarget(
  g: CalendarHitGeometry,
  px: number,
  py: number,
  boxTopY: number,
  scrollY: number,
  prev: CalendarTarget,
  hysteresis: number,
  deadZonePx: number,
): CalendarTarget {
  'worklet';
  const pk = prev.kind;
  const day = dayAtX(px, g.gridLeft, g.columnWidth, g.dayCount, pk >= 2 ? prev.day : -1, hysteresis);
  // 1. Bisheriges Gebiet mit Hysterese halten
  if (pk === 1 && inTray(g, px, py, hysteresis)) return makeTarget(1, -1, -1, -1);
  if (pk === 2 && day >= 0 && inSpan(py, g.allDayTop, g.allDayHeight, hysteresis)) return makeTarget(2, day, -1, -1);
  if (pk >= 3 && day >= 0 && inSpan(py, g.gridTop, g.gridHeight, hysteresis)) return gridTarget(g, day, py, boxTopY, scrollY, prev, hysteresis, deadZonePx);
  // 2. Eintritt ohne Hysterese: Ablage (Zeile oder Seitenleiste), dann Ganztägig und Tageskörper (nur über einer Tagesspalte)
  if (inTray(g, px, py, 0)) return makeTarget(1, -1, -1, -1);
  if (day < 0) return makeTarget(0, -1, -1, -1);
  if (inSpan(py, g.allDayTop, g.allDayHeight, 0)) return makeTarget(2, day, -1, -1);
  if (inSpan(py, g.gridTop, g.gridHeight, 0)) return gridTarget(g, day, py, boxTopY, scrollY, prev, hysteresis, deadZonePx);
  return makeTarget(0, -1, -1, -1);
}

/**
 * r13-kd2 (R13-KD2-B3): the joint a clock-time target starts with (jointStarts), else 0 – the block stands that much lower.
 * Defined before its users: the worklet plugin turns worklet functions into constants that capture what they call when made.
 */
export function snapJoint(g: CalendarHitGeometry, t: CalendarTarget): number {
  'worklet';
  const starts = g.jointStarts;
  const px = g.jointPx;
  if (t.kind !== 4 || t.day < 0 || starts === undefined || px === undefined || !(px > 0)) return 0;
  const key = t.day * 1440 + t.startMin;
  for (let i = 0; i < starts.length; i++) if (starts[i] === key) return px;
  return 0;
}

/**
 * Oberkante des Snap-Geists im Tageskörper (Inhaltskoordinaten wie scrollY): Band-Oberkante bei CAL_RANGE,
 * startMin · pxPerMin bei CAL_TIME (gibt es nur im Stundenraster); −1 ohne Ziel im Tageskörper.
 */
export function calendarSnapTop(g: CalendarHitGeometry, t: CalendarTarget): number {
  'worklet';
  if (t.kind === 3) return t.section >= 0 && t.section < g.sectionTops.length ? g.sectionTops[t.section] : -1;
  if (t.kind === 4) return t.startMin * g.pxPerMin + snapJoint(g, t);
  return -1;
}

/** Höhe des Snap-Geists: Bandhöhe bei CAL_RANGE, durationMin · pxPerMin bei CAL_TIME; 0 ohne Ziel im Tageskörper. */
export function calendarSnapHeight(g: CalendarHitGeometry, t: CalendarTarget): number {
  'worklet';
  if (t.kind === 3) return t.section >= 0 && t.section < g.sectionHeights.length ? g.sectionHeights[t.section] : 0;
  if (t.kind === 4) return g.durationMin * g.pxPerMin - snapJoint(g, t);
  return 0;
}

/**
 * Landing place of a time-range target (r12fs/fs3 Anf. 2, FS-E8): the rectangle published for its day and section, or null for
 * any other target, a missing or short table or a place of height 0.
 */
export function calendarDock(g: CalendarHitGeometry, t: CalendarTarget): CalendarDockRect | null {
  'worklet';
  if (t.kind !== 3 || t.day < 0 || t.day >= g.dayCount || t.section < 0 || t.section >= g.sectionCount) return null;
  const tops = g.dockTops;
  const lefts = g.dockLefts;
  const widths = g.dockWidths;
  const heights = g.dockHeights;
  if (tops === undefined || lefts === undefined || widths === undefined || heights === undefined) return null;
  const i = t.day * g.sectionCount + t.section;
  if (i >= tops.length || i >= lefts.length || i >= widths.length || i >= heights.length || !(heights[i] > 0)) return null;
  const splits = g.dockSplits;
  const split = splits !== undefined && i < splits.length && splits[i] === 1 ? 1 : 0;
  const overs = g.dockOvers;
  const over = overs !== undefined && i < overs.length && overs[i] === 1 ? 1 : 0;
  return { top: tops[i], left: lefts[i], width: widths[i], height: heights[i], split, over };
}

/** Gleiches Ziel? (Zielwechsel → Label, Haptik, Snap-Geist) */
export function sameCalendarTarget(a: CalendarTarget, b: CalendarTarget): boolean {
  'worklet';
  return a.kind === b.kind && a.day === b.day && a.section === b.section && a.startMin === b.startMin;
}

/** Anlegen per Zug: so viele Pixel muss der Zeiger mindestens vom Druckpunkt weg sein, auch wenn ein Rasterschritt kürzer ist. */
export const DRAG_CREATE_MIN_PX = 8;

/**
 * Anlegen per Zug auf freier Fläche (Plan §6.4, Google-Kalender-Verhalten, KAL-06): ist der Zeiger mindestens einen
 * Rasterschritt (in Rohminuten) UND mindestens DRAG_CREATE_MIN_PX Pixel vom Druckpunkt entfernt? Kürzer bleibt der Zug ein
 * Klick – Klick-Anlegen mit Standarddauer im Stundenraster, nur der Zeitbereich im Band-Modus. Die Pixel-Grenze zählt bei
 * feinem Raster und kleiner Stundenhöhe (5 min bei 48 px/h = 4 px): ein Klick mit leichtem Wackeln bleibt ein Klick.
 * `pxPerMin` ≤ 0: nur der Rasterschritt.
 */
export function dragCreateMoved(startRawMin: number, currentRawMin: number, snapMinutes: number, pxPerMin = 0): boolean {
  'worklet';
  const step = snapMinutes > 0 ? snapMinutes : 1;
  const minMin = pxPerMin > 0 ? Math.max(step, DRAG_CREATE_MIN_PX / pxPerMin) : step;
  return Math.abs(currentRawMin - startRawMin) >= minMin;
}

/**
 * Klick oder Zug (Tipp-Regel D4, Runde 11): liegt der Weg zwischen Druck und Loslassen (dx, dy in px) bei `slopPx` oder
 * darüber? Dann war es kein Klick – etwa ein waagrechter Zug über die freie Fläche, der kein Anlegen wurde (KAL-06).
 */
export function pressTravelled(dx: number, dy: number, slopPx: number): boolean {
  'worklet';
  return dx * dx + dy * dy >= slopPx * slopPx;
}

/**
 * Spanne eines per Zug angelegten Elements (KAL-06). Der Rasterschritt unter dem Druckpunkt gehört immer dazu (wie Google: die
 * angeklickte Zelle), das gezogene Ende rastet auf die nächste Rasterlinie (wie snapResizeEnd). Nach unten: Beginn = Druckpunkt
 * abgerundet, Ende = Zeigerminute gerundet. Nach oben (Ende über Start) kehrt die Spanne um: Ende = Ende des Druck-Rasterschritts,
 * Beginn = Zeigerminute gerundet. Mindestens `minDurationMin` und ein Rasterschritt; geklemmt auf [`dayStartMin`, `dayEndMin`]
 * (Tag: 00:00–23:59, Entscheidung 7; Zeitband: sein Von–Bis) – stößt eine Kante an, rückt die andere für die Mindestdauer nach.
 */
export function dragCreateSpan(
  startRawMin: number,
  currentRawMin: number,
  snapMinutes: number,
  minDurationMin: number,
  dayEndMin: number,
  dayStartMin = 0,
): { startMin: number; endMin: number } {
  'worklet';
  const step = snapMinutes > 0 ? snapMinutes : 1;
  const minDur = Math.max(step, minDurationMin);
  const anchor = Math.max(dayStartMin, Math.min(dayEndMin, startRawMin));
  const cur = Math.max(dayStartMin, Math.min(dayEndMin, currentRawMin));
  const cell = Math.floor(anchor / step) * step;
  // am Rand (Tag bzw. Band) gilt der Rand selbst – ein Band ab 08:10 bleibt bei 15-min-Raster sonst unerreichbar
  const snapped = cur <= dayStartMin ? dayStartMin : cur >= dayEndMin ? dayEndMin : Math.round(cur / step) * step;
  let startMin: number;
  let endMin: number;
  if (cur >= anchor) {
    startMin = cell;
    endMin = Math.max(startMin + minDur, snapped);
  } else {
    endMin = cell + step;
    startMin = Math.min(endMin - minDur, snapped);
  }
  if (startMin < dayStartMin) {
    startMin = dayStartMin;
    endMin = Math.max(endMin, startMin + minDur);
  }
  if (endMin > dayEndMin) {
    endMin = dayEndMin;
    startMin = Math.min(startMin, endMin - minDur);
  }
  // Bereich kürzer als die Mindestdauer: die Spanne füllt ihn (der Aufrufer entscheidet, ob das reicht)
  if (startMin < dayStartMin) startMin = dayStartMin;
  return { startMin, endMin };
}

/** Minute an der Höhe `y` eines Zeitband-Abschnitts (Inhaltskoordinaten): linear von `fromMin` (Oberkante) bis `toMin`, geklemmt. */
export function sectionMinuteAtY(y: number, top: number, height: number, fromMin: number, toMin: number): number {
  'worklet';
  if (!(height > 0)) return fromMin;
  const f = Math.max(0, Math.min(1, (y - top) / height));
  return fromMin + f * (toMin - fromMin);
}

/** Höhe einer Minute im Zeitband-Abschnitt (Vorschau beim Anlegen): Umkehrung von sectionMinuteAtY. */
export function sectionYAtMinute(minute: number, top: number, height: number, fromMin: number, toMin: number): number {
  'worklet';
  if (!(toMin > fromMin)) return top;
  const f = Math.max(0, Math.min(1, (minute - fromMin) / (toMin - fromMin)));
  return top + f * height;
}

/**
 * Rand des Tagesrasters unter dem Zeiger (Plan §6.4 „Bildschirmrand nach 350 ms Nachbartag/-woche“):
 * −1 links, 1 rechts, 0 keiner. Zone = `inside` Pixel innerhalb des Rasters bis `outside` Pixel davor bzw. dahinter
 * (Zeitachse links, Fensterrand rechts); vertikal nur über Ganztägig-Zeile und Tageskörper, nicht über der Ablage.
 * Der Countdown (Fortschritt 0..1 über EDGE.dwellMs, Sperre, Neustart nach dem Blättern) ist derselbe wie am Handy:
 * das Ergebnis geht je Frame als `side` in edgeStep (edgePaging.ts).
 */
export function calendarEdgeSide(px: number, py: number, g: CalendarHitGeometry, inside: number, outside: number): -1 | 0 | 1 {
  'worklet';
  if (g.dayCount <= 0 || !(g.columnWidth > 0)) return 0;
  const top = g.allDayHeight > 0 ? Math.min(g.allDayTop, g.gridTop) : g.gridTop;
  const bottom = g.gridTop + g.gridHeight;
  if (!(py >= top && py <= bottom)) return 0;
  const left = g.gridLeft;
  const right = g.gridLeft + g.dayCount * g.columnWidth;
  const inLeft = px >= left - outside && px < left + inside;
  const inRight = px > right - inside && px <= right + outside;
  if (inLeft && inRight) return px - left <= right - px ? -1 : 1;
  return inLeft ? -1 : inRight ? 1 : 0;
}
