// Mess-Auswertung (Plan §10.1, §10.2, §10.3): reine Rechenlogik für Perf-HUD, Export und Protokoll. Kein React, kein RN,
// kein Reanimated; jede Funktion deterministisch und in tests/unit/perfStats.test.ts geprüft. Die Sonden (perfProbe.ts,
// renderProbe.ts) sammeln im UI-Thread nur Rohdaten (ProbeRaw), gerechnet wird ausschließlich hier auf JS.
//
// Drop-Semantik (Befund framelogger-drop-semantik): ein Frame-Abstand dt überdeckt round(dt/Budget) VSyncs, davon sind
// round(dt/Budget) − 1 verpasst. Ein 100-ms-Hänger bei 60 Hz zählt 5 verpasste Frames und Folge 5 (nicht 1 Drop mit
// Folge 1). Anteil = verpasst / (Frames + verpasst), also bezogen auf alle VSyncs des Drags.
// Budget (Befund perfhud-120hz-budget, Plan §1.5): Median der Abstände → nächste Bildrate aus 60/90/120/144 Hz → 1000/Hz;
// iPhone Pro mit 120 Hz = 8,33 ms. Grenzfall: verpasst ein 120-Hz-Gerät mehr als jeden zweiten Frame, liegt der Median bei
// 16,7 ms und das Budget wird als 60 Hz geschätzt – dann das Budget fest vorgeben (ProbeRaw.budgetMs).
// Messfenster: vom Lift bis die Drop- bzw. Cancel-Feder ausgelaufen ist (Phase wieder idle). Die Frames nach dem Loslassen
// zählen mit (Commit-Render und Landung ruckeln sonst unbemerkt); `releaseFrames` sagt, wie viele davon nach dem Loslassen lagen.
// Pausen-Schutz (isPauseGap): ein Abstand über PAUSE_GAP_MS ist eine Pause (App im Hintergrund, Tab verdeckt), kein Ruckeln –
// die Sonde beendet die Messung dort, ohne ihn zu zählen; die Messung trägt ihn als `pausedMs`.

import { CAL_ALL_DAY, CAL_RANGE, CAL_TIME, CAL_TRAY } from '@/core/physics/calendarHit';

// The developer texts of the measuring display and the gesture recorder (r14-bg, E31: „Element“ for the item, never „Kasterl“) –
// here so that a test reads the words the app shows (Sammelrunde Los 1.0.2-C, R14-BG-B1)
/** PerfHud's empty text before the first measurement. */
export const PERF_HUD_EMPTY = 'Noch keine Messung – ein Element ziehen und loslassen.';
/** PerfHud's message when „Aufnahme sichern“ finds no recording. */
export const PERF_NO_RECORDING = 'Noch keine Aufnahme – Recorder an, dann ein Element ziehen';
/** The gesture recorder's note on positions not measured yet when the item was lifted (gestureRecorder takeRecording). */
export function recordingHolesNote(holes: number): string {
  'worklet';
  return `${holes} Löcher in cardYs/cardHs (Elemente beim Heben noch nicht gemessen, im JSON null, Wiedergabe als NaN)`;
}

export type PerfView = 'board' | 'mobile' | 'calendar';
/** Die fünf Gesten aus Plan §3.1 (Konzept §7): 1 Umsortieren · 2 Spaltenwechsel · 3 Woche per Scroll · 4 Woche per Kante · 5 Kalender-Raster. */
export type GestureNo = 1 | 2 | 3 | 4 | 5;

export const PERF_VIEWS: readonly PerfView[] = ['board', 'mobile', 'calendar'];
/** Bildraten, auf die das Budget rastet (Plan §1.5: 60 Hz und 120 Hz; 90/144 Hz für Android-Geräte). */
export const REFRESH_RATES: readonly number[] = [60, 90, 120, 144];

const DASH = '–';

// ---------------------------------------------------------------------------------------------
// Grundfunktionen
// ---------------------------------------------------------------------------------------------

/** Perzentil nach der Nearest-Rank-Methode, `p` in Prozent (0–100); nicht-endliche Werte zählen nicht; leer → 0. */
export function percentile(values: readonly number[], p: number): number {
  const xs = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (xs.length === 0) return 0;
  const q = Math.min(100, Math.max(0, Number.isFinite(p) ? p : 0));
  const rank = Math.ceil((q / 100) * xs.length);
  return xs[Math.min(xs.length - 1, Math.max(0, rank - 1))];
}

function maxOf(xs: readonly number[]): number {
  let m = 0;
  for (const x of xs) if (x > m) m = x;
  return m;
}

/** Frame-Abstände ohne Unsinn (null-Frames liefern 0, NaN aus abgebrochenen Callbacks). */
function validDeltas(deltas: readonly number[]): number[] {
  return deltas.filter((v) => Number.isFinite(v) && v > 0);
}

/** Arbeitszeiten dürfen 0 sein (Timer-Auflösung), negative und nicht-endliche Werte nicht. */
function validDurations(values: readonly number[]): number[] {
  return values.filter((v) => Number.isFinite(v) && v >= 0);
}

/** Bildrate aus dem Median der Abstände: nächste Rate aus REFRESH_RATES (Abstand in Hz); ohne Daten 60 Hz. */
export function detectHz(deltas: readonly number[]): number {
  const xs = validDeltas(deltas);
  if (xs.length === 0) return 60;
  const hz = 1000 / percentile(xs, 50);
  let best = REFRESH_RATES[0];
  for (const r of REFRESH_RATES) if (Math.abs(r - hz) < Math.abs(best - hz)) best = r;
  return best;
}

/** Frame-Budget in ms zur geschätzten Bildrate (60 Hz → 16,67 ms, 120 Hz → 8,33 ms). */
export function detectBudget(deltas: readonly number[]): number {
  return 1000 / detectHz(deltas);
}

export interface DragFrameStats {
  frames: number; // Zahl der Frame-Abstände
  missed: number; // verpasste VSyncs insgesamt
  dropRate: number; // missed / (frames + missed)
  longestRun: number; // größte Zahl verpasster VSyncs in Folge (innerhalb eines Abstands)
  budgetMs: number;
  hz: number;
  p50: number;
  p95: number;
  max: number;
  /** Abstände nach überdeckten VSyncs: [1, 2, 3, ≥ 4] – Grundlage des Drop-Histogramms im HUD. */
  histogram: [number, number, number, number];
}

/**
 * Grenze des Pausen-Schutzes (ms). Geht die App während eines Drags oder seiner Drop-/Cancel-Feder in den Hintergrund
 * (bzw. wird der Tab verdeckt), stehen die UI-Frames still; der erste Frame danach trägt die ganze Pause als Abstand
 * (30 s wären ≈ 1800 „verpasste“ VSyncs in Folge). 1 s liegt weit über jedem Ruckeln, das Gate A noch unterscheiden muss
 * (Folge ≤ 1, also ≤ 2 Budgets), und unter jeder echten Pause.
 */
export const PAUSE_GAP_MS = 1000;

/** Ist dieser Frame-Abstand eine Pause statt eines Ruckelns? Worklet: probeFrame prüft es je Frame im UI-Thread. */
export function isPauseGap(dt: number): boolean {
  'worklet';
  return dt > PAUSE_GAP_MS;
}

/** Frame-Statistik eines Drags; `budgetMs` fest vorgeben oder aus den Abständen schätzen lassen. */
export function analyzeDrag(deltas: readonly number[], budgetMs?: number): DragFrameStats {
  const xs = validDeltas(deltas);
  const budget = budgetMs !== undefined && Number.isFinite(budgetMs) && budgetMs > 0 ? budgetMs : detectBudget(xs);
  const histogram: [number, number, number, number] = [0, 0, 0, 0];
  let missed = 0;
  let longest = 0;
  for (const dt of xs) {
    const vsyncs = Math.max(1, Math.round(dt / budget));
    const m = vsyncs - 1;
    missed += m;
    if (m > longest) longest = m;
    histogram[Math.min(vsyncs, 4) - 1]++;
  }
  const frames = xs.length;
  return {
    frames,
    missed,
    dropRate: frames + missed > 0 ? missed / (frames + missed) : 0,
    longestRun: longest,
    budgetMs: budget,
    hz: Math.round(1000 / budget),
    p50: percentile(xs, 50),
    p95: percentile(xs, 95),
    max: maxOf(xs),
    histogram,
  };
}

// ---------------------------------------------------------------------------------------------
// Geste und Beschriftung
// ---------------------------------------------------------------------------------------------

export interface GestureFacts {
  weekChanged: boolean;
  columnChanged: boolean;
  /** Handy: Woche über die Kante gewechselt (Kanten-Paging). */
  viaEdge?: boolean;
  /** Kalender: Zielart beim Drop (CAL_* aus calendarHit.ts). */
  calendarKind?: number;
}

/**
 * Gesten-Nummer nach Plan §3.1 aus dem Drop: Board 3 (andere Woche) · 2 (andere Spalte) · 1 (Umsortieren);
 * Handy 4 (Woche über die Kante) · 2 · 1; Kalender 5 nur beim Drop auf das Uhrzeit-Raster, sonst keine der fünf Gesten.
 * Worklet: die Controller rufen es in onEnd (UI-Thread) für probeDragEnd(geste ?? 0).
 */
export function classifyGesture(view: PerfView, f: GestureFacts): GestureNo | null {
  'worklet';
  if (view === 'calendar') return f.calendarKind === CAL_TIME ? 5 : null;
  if (view === 'mobile' && (f.viaEdge || f.weekChanged)) return 4;
  if (view === 'board' && f.weekChanged) return 3;
  return f.columnChanged ? 2 : 1;
}

function isGestureNo(n: number): n is GestureNo {
  return n === 1 || n === 2 || n === 3 || n === 4 || n === 5;
}

/** Kalender-Drops ohne eigene Geste (Plan §3.2 Gate A′ misst den Abschnitt-Drop getrennt von Geste 5). */
const CALENDAR_DROP_LABEL: Readonly<Record<number, string>> = {
  [CAL_TRAY]: 'Ablage',
  [CAL_ALL_DAY]: 'Ganztägig',
  [CAL_RANGE]: 'Abschnitt',
};

/**
 * Beschriftung einer Messung: „board“, „board · Geste 2“; im Kalender ohne Geste die Zielart beim Drop (`dropKind`,
 * CAL_* aus calendarHit.ts): „calendar · Abschnitt“ · „calendar · Ganztägig“ · „calendar · Ablage“.
 */
export function formatLabel(view: PerfView, gesture: GestureNo | null, dropKind = -1): string {
  if (gesture !== null) return `${view} · Geste ${gesture}`;
  const drop = view === 'calendar' ? CALENDAR_DROP_LABEL[dropKind] : undefined;
  return drop ? `${view} · ${drop}` : view;
}

// ---------------------------------------------------------------------------------------------
// Zielwechsel → erste Nachbarbewegung (Plan §10.1 Zeile 4: ≤ 1 Frame, kein JS-Umweg)
// ---------------------------------------------------------------------------------------------

/**
 * Zählerstand je Drag, Teil des UI-Zustands in perfProbe (dort per modify(…, false) beschrieben). Die Regeln stehen hier
 * als reine Worklets, damit Vitest sie prüft. Gemessen wird in Frames des HUD-Frame-Callbacks (probeFrame zählt
 * `frameIdx`): Zielwechsel im Controller (Gesten-Ereignis oder Auto-Scroll-Frame) → erste Feder bzw. erster Mapper, der
 * die Nachbarn bewegt. Ohne JS-Umweg läuft der Mapper im nächsten Frame-Durchlauf: Ergebnis 0 oder 1, je nachdem, ob der
 * Wechsel aus einem Ereignis zwischen zwei Frames oder aus einem Frame-Callback kam. Ein React-Render dazwischen ergibt ≥ 2.
 */
export interface TargetTrack {
  frameIdx: number;
  targetChanges: number;
  /** Frame-Index des offenen Zielwechsels (noch keine Nachbarbewegung), −1 = keiner. */
  pendingTarget: number;
  ttd: number[];
  /** Zielwechsel ohne Nachbarbewegung bis zum nächsten Wechsel bzw. bis zum Drag-Ende. */
  targetUnresolved: number;
  overflow: number;
}

/**
 * Zielwechsel erkannt. Mehrere Wechsel im selben Frame teilen sich die Messung (der älteste zählt). Ist ein Wechsel aus
 * einem früheren Frame noch offen, hat er nichts bewegt (Ziel ohne Nachbarn, z. B. Ende einer Zelle in einer anderen
 * Zeile) oder lief über JS und wurde überholt: er zählt als offen, gemessen wird ab dem neuen.
 */
export function trackTargetChange(s: TargetTrack): void {
  'worklet';
  s.targetChanges++;
  if (s.pendingTarget >= 0 && s.pendingTarget < s.frameIdx) {
    s.targetUnresolved++;
    s.pendingTarget = s.frameIdx;
  } else if (s.pendingTarget < 0) {
    s.pendingTarget = s.frameIdx;
  }
}

/** Erste Nachbarbewegung nach dem offenen Zielwechsel (Feder-Start bzw. Mapper der Anzeige); `cap` = Puffergrenze. */
export function trackNeighborMoved(s: TargetTrack, cap: number): void {
  'worklet';
  if (s.pendingTarget < 0) return;
  if (s.ttd.length < cap) s.ttd.push(s.frameIdx - s.pendingTarget);
  else s.overflow++;
  s.pendingTarget = -1;
}

/** Drag-Ende: ein noch offener Zielwechsel zählt als offen. */
export function trackDragEnd(s: TargetTrack): void {
  'worklet';
  if (s.pendingTarget >= 0) {
    s.targetUnresolved++;
    s.pendingTarget = -1;
  }
}

// ---------------------------------------------------------------------------------------------
// DB-Schreibzeit dem Drop zuordnen (Plan §10.1 Zeile 7: Drop → DB-Write < 20 ms)
// ---------------------------------------------------------------------------------------------

/** Ein Drop mit Commit wartet auf seinen Schreibzugriff; `at` = Date.now() beim Einsammeln der Messung. */
export interface DbExpectation {
  at: number;
}

/** Der Schreibzugriff eines Drops beginnt spätestens so lange nach dem Einsammeln (Commit folgt in derselben Warteschlange). */
export const DB_WRITE_START_WINDOW_MS = 1000;
/** Uhren-Spiel: `at` (Date.now(), ganze ms) minus Dauer (performance.now(), Bruchteile) kann knapp vor dem Einsammeln liegen. */
const DB_CLOCK_SLACK_MS = 2;

/**
 * Zu welcher Erwartung gehört ein Schreibzugriff (`ms` Dauer, `at` = Date.now() am Ende)? Er beginnt bei at − ms und
 * gehört zur jüngsten Erwartung, die vor diesem Beginn eingesammelt wurde, sofern der Beginn höchstens `windowMs` danach
 * liegt. So landet ein langsamer Schreibzugriff auch dann beim richtigen Drop, wenn er erst nach dem nächsten Drop fertig
 * wird; Zugriffe ohne passenden Drop (Titel im Inspector, Undo) bleiben ohne Zuordnung. Liefert den Index oder −1.
 */
export function matchDbWrite(list: readonly DbExpectation[], ms: number, at: number, windowMs: number = DB_WRITE_START_WINDOW_MS): number {
  if (!Number.isFinite(ms) || ms < 0 || !Number.isFinite(at)) return -1;
  const start = at - ms;
  let best = -1;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e.at > start + DB_CLOCK_SLACK_MS || start - e.at > windowMs) continue;
    if (best < 0 || e.at >= list[best].at) best = i;
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// Rohdaten → Messung
// ---------------------------------------------------------------------------------------------

/** Raw data of one drag as perfProbe's collectFrom assembles it (numbers −1 = not measured). */
export interface ProbeRaw {
  at: string; // ISO-Zeitpunkt des Einsammelns (JS)
  view: PerfView;
  gesture: number; // 0 = unbekannt
  /** Zielart beim Drop (Kalender: CAL_*), −1 bzw. fehlend = keine Angabe. */
  dropKind?: number;
  frameDeltas: readonly number[];
  /** Worklet-Arbeitszeit je onUpdate-Aufruf (probeWorkBegin/End). */
  workMs: readonly number[];
  /** Dieselbe Arbeit je Frame summiert (mehrere Touch-Ereignisse pro Frame); leer ohne Frame-Callback. */
  workFrameMs: readonly number[];
  startFrameMs: number; // Aktivierung → erster Frame
  ghostFrameMs: number; // Aktivierung → erster Frame mit montiertem Ghost (probeGhostReady)
  targetChanges: number;
  /** Je Zielwechsel: Frames bis zur ersten Nachbarbewegung (probeTargetChange → Feder-Start bzw. probeDeltasApplied). */
  targetToDeltaFrames: readonly number[];
  targetUnresolved: number; // Zielwechsel ohne Nachbarbewegung bis zum nächsten Wechsel bzw. Drag-Ende
  overflow: number; // verworfene Einträge (Puffer voll)
  /** Renders je Komponente nach dem Lift-Commit (ab montiertem Ghost) bis zum Drag-Ende; null ohne Ghost-Meldung. */
  renders?: Readonly<Record<string, number>> | null;
  /**
   * Renders je Komponente vom Lift bis zum montierten Ghost (Lift-Commit: Ghost, pinnedRow, Platzhalter); ohne
   * Ghost-Meldung der ganze Drag.
   */
  rendersLift?: Readonly<Record<string, number>> | null;
  mountedMax?: number | null;
  animatedMax?: number | null;
  dbWriteMs?: number | null;
  /** Fest vorgegebenes Budget (z. B. bekannte 120 Hz); sonst aus den Abständen geschätzt. */
  budgetMs?: number;
  /** Frames nach dem Loslassen (probeDragEnd) bis Phase idle: Drop- bzw. Cancel-Feder; −1 bzw. fehlend = nicht losgelassen. */
  releaseFrames?: number;
  /** Abstand, an dem der Pausen-Schutz die Messung beendet hat (nicht in frameDeltas); −1 bzw. fehlend = keine Pause. */
  pausedMs?: number;
  tuning?: Readonly<Record<string, number>>;
}

export interface PerfSampleV2 {
  version: 2;
  at: string;
  label: string;
  view: PerfView;
  gesture: GestureNo | null;
  /** Zielart beim Drop (Kalender: CAL_*); null ohne Angabe. */
  dropKind: number | null;
  frames: number;
  missed: number;
  dropRate: number;
  longestRun: number;
  budgetMs: number;
  hz: number;
  frameP50: number;
  frameP95: number;
  frameMax: number;
  histogram: [number, number, number, number];
  workP50: number | null;
  workP95: number | null;
  workMax: number | null;
  /** 'frame' = je Frame summiert (Plan §10.1 „je Frame“), 'event' = je onUpdate (kein Frame-Callback lief). */
  workBasis: 'frame' | 'event' | null;
  workEvents: number;
  startLatencyMs: number | null;
  /** 'ghost' = bis zum ersten Frame mit montiertem Ghost, 'frame' = nur bis zum ersten Frame nach der Aktivierung. */
  startLatencyBasis: 'ghost' | 'frame' | null;
  targetChanges: number;
  /** Größte Frame-Zahl zwischen Zielwechsel und erster Nachbarbewegung (Ziel ≤ 1); null ohne gemessenen Wechsel. */
  targetToDeltaFrames: number | null;
  targetUnresolved: number;
  /**
   * Renders je Komponente während des Ziehens, ohne den Lift-Commit (useRenderProbe); null, wenn keine Komponente zählt
   * oder keine Ghost-Meldung (probeGhostReady) das Fenster getrennt hat – dann steht alles unter rendersLift.
   */
  rendersDuringDrag: Record<string, number> | null;
  /** Summe von rendersDuringDrag – die HUD-Zahl „Renders“ (Ziel: nur Zielwechsel und Fensterwechsel rendern). */
  rendersTotal: number | null;
  /** Renders je Komponente im Lift-Commit (Lift bis montierter Ghost). */
  rendersLift: Record<string, number> | null;
  rendersLiftTotal: number | null;
  /** Höchststand montierter Animated.Views während des Drags (useMountProbe); Grenze 300. */
  mountedViews: number | null;
  /** Höchststand gleichzeitig federnder Animated.Views (je View einmal, gleich wie viele Achsen); Grenze 50. */
  animatedViewsMax: number | null;
  dbWriteMs: number | null;
  overflow: number;
  /** Davon Frames nach dem Loslassen (Drop-/Cancel-Feder bis Phase idle); null, wenn der Controller kein Loslassen meldete. */
  releaseFrames: number | null;
  /** Messung am Pausen-Schutz beendet: Länge der Pause in ms (nicht mitgezählt); null = regulär bis Phase idle. */
  pausedMs: number | null;
  tuning?: Record<string, number>;
}

function sortedRecord(r: Readonly<Record<string, number>>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of Object.keys(r).sort()) out[k] = r[k];
  return out;
}

function finiteOrNull(v: number | null | undefined): number | null {
  return v === null || v === undefined || !Number.isFinite(v) ? null : v;
}

function sumOf(r: Readonly<Record<string, number>> | null): number | null {
  if (!r) return null;
  let total = 0;
  for (const k of Object.keys(r)) total += r[k];
  return total;
}

/** Rohdaten eines Drags auswerten (Frames, Worklet-Zeit, Start-Latenz, Zielwechsel, Renders, Views, DB). */
export function summarize(raw: ProbeRaw): PerfSampleV2 {
  const f = analyzeDrag(raw.frameDeltas, raw.budgetMs);
  const perFrame = validDurations(raw.workFrameMs);
  const perEvent = validDurations(raw.workMs);
  const work = perFrame.length > 0 ? perFrame : perEvent;
  const gesture = isGestureNo(raw.gesture) ? raw.gesture : null;
  const dropKind = raw.dropKind !== undefined && Number.isInteger(raw.dropKind) && raw.dropKind >= 0 ? raw.dropKind : null;
  const ghost = raw.ghostFrameMs >= 0 && Number.isFinite(raw.ghostFrameMs);
  const first = raw.startFrameMs >= 0 && Number.isFinite(raw.startFrameMs);
  const ttd = raw.targetToDeltaFrames.filter((v) => Number.isFinite(v) && v >= 0);
  const renders = raw.renders ? sortedRecord(raw.renders) : null;
  const rendersLift = raw.rendersLift ? sortedRecord(raw.rendersLift) : null;
  const sample: PerfSampleV2 = {
    version: 2,
    at: raw.at,
    label: formatLabel(raw.view, gesture, dropKind ?? -1),
    view: raw.view,
    gesture,
    dropKind,
    frames: f.frames,
    missed: f.missed,
    dropRate: f.dropRate,
    longestRun: f.longestRun,
    budgetMs: f.budgetMs,
    hz: f.hz,
    frameP50: f.p50,
    frameP95: f.p95,
    frameMax: f.max,
    histogram: f.histogram,
    workP50: work.length > 0 ? percentile(work, 50) : null,
    workP95: work.length > 0 ? percentile(work, 95) : null,
    workMax: work.length > 0 ? maxOf(work) : null,
    workBasis: perFrame.length > 0 ? 'frame' : perEvent.length > 0 ? 'event' : null,
    workEvents: perEvent.length,
    startLatencyMs: ghost ? raw.ghostFrameMs : first ? raw.startFrameMs : null,
    startLatencyBasis: ghost ? 'ghost' : first ? 'frame' : null,
    targetChanges: raw.targetChanges,
    targetToDeltaFrames: ttd.length > 0 ? maxOf(ttd) : null,
    targetUnresolved: raw.targetUnresolved,
    rendersDuringDrag: renders,
    rendersTotal: sumOf(renders),
    rendersLift,
    rendersLiftTotal: sumOf(rendersLift),
    mountedViews: finiteOrNull(raw.mountedMax),
    animatedViewsMax: finiteOrNull(raw.animatedMax),
    dbWriteMs: finiteOrNull(raw.dbWriteMs),
    overflow: raw.overflow,
    releaseFrames: raw.releaseFrames !== undefined && Number.isInteger(raw.releaseFrames) && raw.releaseFrames >= 0 ? raw.releaseFrames : null,
    pausedMs: raw.pausedMs !== undefined && Number.isFinite(raw.pausedMs) && raw.pausedMs > 0 ? raw.pausedMs : null,
  };
  if (raw.tuning) sample.tuning = { ...raw.tuning };
  return sample;
}

function fixed(v: number | null, digits: number): string {
  return v === null || !Number.isFinite(v) ? DASH : v.toFixed(digits);
}

/**
 * HUD-Zeile. Das Präfix „Frames N · Drops D (x %) · Folge L · p95 P ms · max M ms“ hat dieselbe Form und dieselben
 * Zahlenformate wie im alten PerfHud – Playwright parst es. Die Bedeutung ist neu (Befund framelogger-drop-semantik):
 * D = verpasste VSyncs, x = D / (N + D), L = verpasste VSyncs in Folge. Danach folgen die neuen Felder; „Renders“ zählt
 * nur das Ziehen nach dem Lift-Commit (rendersTotal). Fehlende Werte als „–“, damit die Zeile immer dieselbe Form hat.
 */
export function formatHudLine(s: PerfSampleV2): string {
  const head = `Frames ${s.frames} · Drops ${s.missed} (${(s.dropRate * 100).toFixed(1)} %) · Folge ${s.longestRun} · p95 ${s.frameP95.toFixed(1)} ms · max ${s.frameMax.toFixed(1)} ms`;
  const views = `${s.mountedViews ?? DASH}/${s.animatedViewsMax ?? DASH}`;
  return `${head} · Worklet p95 ${fixed(s.workP95, 2)} ms · Start ${fixed(s.startLatencyMs, 0)} ms · Renders ${s.rendersTotal ?? DASH} · Views ${views} · DB ${fixed(s.dbWriteMs, 1)} ms · ${s.hz} Hz`;
}

// ---------------------------------------------------------------------------------------------
// Gate A (Plan §0 A/C, §10.1)
// ---------------------------------------------------------------------------------------------

// dropRate und longestRun gelten für verpasste VSyncs im Fenster Lift → Drop-/Cancel-Feder ruht (siehe Kopf), also strenger
// als „ausgelassene Frames während Drag“ im Wortlaut von §10.1; Web-Zahlen vor HUD v2 (Lücken, nur `dragging`) sind nicht
// vergleichbar (tests/perf/PROTOKOLL.md, Hinweis oben).
export const GATE_A = {
  dropRate: 0.05, // < 5 % verpasste unter allen VSyncs: D / (N + D)
  longestRun: 1, // ≤ 1 verpasste VSyncs in einem Abstand
  workP95Ms60: 10, // < 10 ms
  workP95Ms120: 6, // < 6 ms bei 120 Hz
  startLatencyMs: 100, // < 100 ms nach Haltezeit
  targetToDeltaFrames: 1, // ≤ 1 Frame
  dbWriteMs: 20, // < 20 ms
  mountedViews: 300, // ≤ 300
  animatedViews: 50, // ≤ 50
} as const;

/** Grenze für die Worklet-Arbeitszeit p95 zur Bildrate: < 6 ms ab 120 Hz (auch 144 Hz), sonst < 10 ms. */
export function workLimitMs(hz: number): number {
  return hz >= 110 ? GATE_A.workP95Ms120 : GATE_A.workP95Ms60;
}

export interface GateInput {
  hz: number;
  dropRate: number;
  longestRun: number;
  workP95: number | null;
  startLatencyMs: number | null;
  targetToDeltaFrames: number | null;
  dbWriteMs: number | null;
  mountedViews: number | null;
  animatedViewsMax: number | null;
}

/** Je Metrik bestanden (true), verfehlt (false) oder nicht gemessen (null). */
export interface GateCheck {
  drops: boolean;
  run: boolean;
  work: boolean | null;
  start: boolean | null;
  neighbors: boolean | null;
  db: boolean | null;
  mounted: boolean | null;
  animated: boolean | null;
}

function under(v: number | null, limit: number, inclusive: boolean): boolean | null {
  if (v === null) return null;
  return inclusive ? v <= limit : v < limit;
}

export function gateCheck(s: GateInput): GateCheck {
  return {
    drops: s.dropRate < GATE_A.dropRate,
    run: s.longestRun <= GATE_A.longestRun,
    work: under(s.workP95, workLimitMs(s.hz), false),
    start: under(s.startLatencyMs, GATE_A.startLatencyMs, false),
    neighbors: under(s.targetToDeltaFrames, GATE_A.targetToDeltaFrames, true),
    db: under(s.dbWriteMs, GATE_A.dbWriteMs, false),
    mounted: under(s.mountedViews, GATE_A.mountedViews, true),
    animated: under(s.animatedViewsMax, GATE_A.animatedViews, true),
  };
}

/** Messungen je Beschriftung zusammengefasst (Protokoll-Zeile §10.3): Anteile gepoolt, sonst der schlechteste Wert. */
export interface PerfGroup extends GateInput {
  label: string;
  view: PerfView;
  gesture: GestureNo | null;
  count: number;
  frames: number;
  missed: number;
  frameP95Max: number;
  rendersMax: number | null;
  rendersLiftMax: number | null;
  gate: GateCheck;
}

function maxOrNull(values: readonly (number | null)[]): number | null {
  let m: number | null = null;
  for (const v of values) if (v !== null && (m === null || v > m)) m = v;
  return m;
}

/** Gruppen in der Reihenfolge des ersten Auftretens. Start-Latenz = Median der Drags, Drop-Anteil über alle VSyncs. */
export function groupSamples(samples: readonly PerfSampleV2[]): PerfGroup[] {
  const order: string[] = [];
  const by = new Map<string, PerfSampleV2[]>();
  for (const s of samples) {
    const list = by.get(s.label);
    if (list) list.push(s);
    else {
      by.set(s.label, [s]);
      order.push(s.label);
    }
  }
  return order.map((label) => {
    const list = by.get(label) ?? [];
    const frames = list.reduce((a, s) => a + s.frames, 0);
    const missed = list.reduce((a, s) => a + s.missed, 0);
    const starts = list.map((s) => s.startLatencyMs).filter((v): v is number => v !== null);
    const base: GateInput = {
      hz: maxOf(list.map((s) => s.hz)),
      dropRate: frames + missed > 0 ? missed / (frames + missed) : 0,
      longestRun: maxOf(list.map((s) => s.longestRun)),
      workP95: maxOrNull(list.map((s) => s.workP95)),
      startLatencyMs: starts.length > 0 ? percentile(starts, 50) : null,
      targetToDeltaFrames: maxOrNull(list.map((s) => s.targetToDeltaFrames)),
      dbWriteMs: maxOrNull(list.map((s) => s.dbWriteMs)),
      mountedViews: maxOrNull(list.map((s) => s.mountedViews)),
      animatedViewsMax: maxOrNull(list.map((s) => s.animatedViewsMax)),
    };
    return {
      ...base,
      label,
      view: list[0].view,
      gesture: list[0].gesture,
      count: list.length,
      frames,
      missed,
      frameP95Max: maxOf(list.map((s) => s.frameP95)),
      rendersMax: maxOrNull(list.map((s) => s.rendersTotal)),
      rendersLiftMax: maxOrNull(list.map((s) => s.rendersLiftTotal)),
      gate: gateCheck(base),
    };
  });
}

// ---------------------------------------------------------------------------------------------
// HUD-Detail (Plan §10.2: Drop-Histogramm, Worklet p50/p95/max, Folgen, Start-Latenz, Renders, DB-Zeit, Views, Kaltstart)
// ---------------------------------------------------------------------------------------------

/** Eine Zeile im aufgeklappten HUD: `ok` = Gate-A-Grenze gehalten (true), verfehlt (false) oder ohne Grenze/Messung (null). */
export interface HudRow {
  label: string;
  value: string;
  ok: boolean | null;
}

/** Kaltstart-Grenzen: Plan §0 C (< 2,5 s bis interaktiv am Handy) und §3.2 P0-Gate (1300 Elemente in < 300 ms geladen). */
export const COLD_START_LIMITS = { interactiveMs: 2500, loadMs: 300 } as const;

/** Mehrere Teilergebnisse zu einem: verfehlt, sobald eines verfehlt ist; null, wenn keines gemessen wurde. */
export function combineOk(...parts: (boolean | null)[]): boolean | null {
  let seen = false;
  for (const p of parts) {
    if (p === false) return false;
    if (p === true) seen = true;
  }
  return seen ? true : null;
}

/** Gruppe bzw. Messung hält alle gemessenen Grenzen (nicht gemessene zählen nicht). */
export function gateOk(g: GateCheck): boolean {
  return combineOk(g.drops, g.run, g.work, g.start, g.neighbors, g.db, g.mounted, g.animated) !== false;
}

/** Renders je Komponente kompakt, meiste zuerst (gleich viele: nach Name): „Card 3 · WeekRow 1 · +2 weitere“; leer → „–“. */
export function formatRenders(r: Readonly<Record<string, number>> | null, max = 4): string {
  if (!r) return DASH;
  const entries = Object.entries(r)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  if (entries.length === 0) return '0';
  const shown = entries.slice(0, Math.max(1, max)).map(([k, n]) => `${k} ${n}`);
  const rest = entries.length - shown.length;
  return rest > 0 ? `${shown.join(' · ')} · +${rest} weitere` : shown.join(' · ');
}

export interface HistogramRow {
  label: string;
  count: number;
  /** Anteil an allen Abständen (0–1), Grundlage der Balkenlänge. */
  share: number;
}

const HISTOGRAM_LABELS = ['1 VSync (pünktlich)', '2 VSyncs (1 verpasst)', '3 VSyncs (2 verpasst)', '≥ 4 VSyncs'] as const;

/** Drop-Histogramm: Frame-Abstände nach überdeckten VSyncs (analyzeDrag.histogram) mit Anteil. */
export function histogramRows(h: readonly [number, number, number, number]): HistogramRow[] {
  const total = h[0] + h[1] + h[2] + h[3];
  return HISTOGRAM_LABELS.map((label, i) => ({ label, count: h[i], share: total > 0 ? h[i] / total : 0 }));
}

function pct(rate: number): string {
  return (rate * 100).toFixed(1);
}

/** Zeilen der letzten Messung im aufgeklappten HUD, mit den Grenzen aus Plan §10.1 (gateCheck). */
export function hudDetailRows(s: PerfSampleV2): HudRow[] {
  const gate = gateCheck(s);
  const release = s.releaseFrames !== null ? ` · davon ${s.releaseFrames} nach dem Loslassen` : '';
  const workBasis = s.workBasis === 'frame' ? 'je Frame' : 'je Aufruf';
  const start = s.startLatencyBasis === 'ghost' ? 'bis Ghost' : 'bis erster Frame';
  // Renders gezählt, aber ohne Ghost-Meldung (probeGhostReady) kein Fenster „Ziehen“: alles steht unter „Lift“
  const liftOnly = s.rendersTotal === null && s.rendersLiftTotal !== null;
  const rendersDrag =
    s.rendersTotal !== null ? `${s.rendersTotal} · ${formatRenders(s.rendersDuringDrag)}` : liftOnly ? `${DASH} · ohne Ghost-Meldung nicht getrennt` : DASH;
  const rendersLiftValue = s.rendersLiftTotal === null ? DASH : `${s.rendersLiftTotal} · ${formatRenders(s.rendersLift)}${liftOnly ? ' · ganzer Drag' : ''}`;
  const rows: HudRow[] = [
    { label: 'Frames', value: `${s.frames} Abstände · ${s.hz} Hz · Budget ${s.budgetMs.toFixed(2)} ms${release}`, ok: null },
    { label: 'Verpasst', value: `${s.missed} VSyncs (${pct(s.dropRate)} %) · Ziel < ${GATE_A.dropRate * 100} %`, ok: gate.drops },
    { label: 'Längste Folge', value: `${s.longestRun} · Ziel ≤ ${GATE_A.longestRun}`, ok: gate.run },
    { label: 'Frame-Abstand', value: `p50 ${s.frameP50.toFixed(1)} · p95 ${s.frameP95.toFixed(1)} · max ${s.frameMax.toFixed(1)} ms`, ok: null },
    {
      label: 'Worklet',
      value:
        s.workP95 === null
          ? DASH
          : `p50 ${fixed(s.workP50, 2)} · p95 ${fixed(s.workP95, 2)} · max ${fixed(s.workMax, 2)} ms ${workBasis} (${s.workEvents} Aufrufe) · Ziel < ${workLimitMs(s.hz)} ms`,
      ok: gate.work,
    },
    {
      label: 'Start-Latenz',
      value: s.startLatencyMs === null ? DASH : `${fixed(s.startLatencyMs, 0)} ms ${start} · Ziel < ${GATE_A.startLatencyMs} ms`,
      ok: gate.start,
    },
    {
      label: 'Zielwechsel',
      value: `${s.targetChanges} · bis Nachbarn max ${s.targetToDeltaFrames ?? DASH} Frames · offen ${s.targetUnresolved} · Ziel ≤ ${GATE_A.targetToDeltaFrames}`,
      ok: gate.neighbors,
    },
    { label: 'Renders Ziehen', value: rendersDrag, ok: null },
    { label: 'Renders Lift', value: rendersLiftValue, ok: null },
    {
      label: 'Views',
      value: `montiert max ${s.mountedViews ?? DASH} (≤ ${GATE_A.mountedViews}) · animiert max ${s.animatedViewsMax ?? DASH} (≤ ${GATE_A.animatedViews})`,
      ok: combineOk(gate.mounted, gate.animated),
    },
    { label: 'DB-Schreibzeit', value: s.dbWriteMs === null ? DASH : `${fixed(s.dbWriteMs, 1)} ms · Ziel < ${GATE_A.dbWriteMs} ms`, ok: gate.db },
  ];
  if (s.overflow > 0) rows.push({ label: 'Überlauf', value: `${s.overflow} Einträge verworfen (Puffer voll)`, ok: false });
  if (s.pausedMs !== null) {
    rows.push({ label: 'Pause', value: `Messung nach ${fixed(s.pausedMs, 0)} ms ohne Frame beendet (App im Hintergrund, Tab verdeckt) – nicht gezählt`, ok: null });
  }
  return rows;
}

/** Kaltstart im HUD: Abschnitte aus coldStartFromMarks mit den Grenzen aus COLD_START_LIMITS; fehlende Marken als „–“. */
export function coldStartRows(r: ColdStartReport): HudRow[] {
  const ms = (v: number | null) => (v === null ? DASH : `${v.toFixed(0)} ms`);
  const rows: HudRow[] = [
    {
      label: 'Kaltstart',
      value: r.jsToInteractiveMs === null ? DASH : `${ms(r.jsToInteractiveMs)} JS → interaktiv · Ziel < ${COLD_START_LIMITS.interactiveMs} ms`,
      ok: under(r.jsToInteractiveMs, COLD_START_LIMITS.interactiveMs, false),
    },
    { label: 'DB öffnen', value: ms(r.dbOpenMs), ok: null },
    {
      label: 'Laden',
      value: r.loadMs === null ? DASH : `${ms(r.loadMs)} · ${r.items ?? DASH} Elemente · Ziel < ${COLD_START_LIMITS.loadMs} ms`,
      ok: under(r.loadMs, COLD_START_LIMITS.loadMs, false),
    },
    { label: 'Erster Render', value: ms(r.firstRenderMs), ok: null },
  ];
  if (r.sinceOriginMs !== null) rows.push({ label: 'seit Navigation', value: ms(r.sinceOriginMs), ok: null });
  return rows;
}

/** Eine Zeile je Gruppe (Protokoll-Zeile §10.3): „board · Geste 2 ×5 · Drops 3.4 % · Folge 1 · Worklet p95 0.42 ms · Start 48 ms“. */
export function formatGroupLine(g: PerfGroup): string {
  return `${g.label} ×${g.count} · Drops ${pct(g.dropRate)} % · Folge ${g.longestRun} · Worklet p95 ${fixed(g.workP95, 2)} ms · Start ${fixed(g.startLatencyMs, 0)} ms · Renders ${g.rendersMax ?? DASH}`;
}

// ---------------------------------------------------------------------------------------------
// Export (Plan §10.2: tests/perf/<gerät>-<datum>.json)
// ---------------------------------------------------------------------------------------------

/** Build-Art (Plan §1.3, §10.3: Expo Go ohne Flags, Android Release mit Flags; Web-Dev vs. Web-Export). */
export type BuildKind = 'expo-go' | 'dev-build' | 'release' | 'web-dev' | 'web-export';

/**
 * Build-Art aus Plattform, expo-constants `executionEnvironment` ('storeClient' = Expo Go, 'bare', 'standalone')
 * und `__DEV__`. Ein Dev-Build mit `--no-dev` meldet sich als 'release'; das Feld `dev` im Export trennt beides.
 * Achtung: expo-constants meldet auch einen Dev-Client (expo-dev-client) als 'storeClient' – das HUD übergibt darum
 * 'storeClient' nur, wenn isRunningInExpoGo() aus 'expo' zustimmt.
 */
export function detectBuildKind(platform: string, executionEnvironment: string | undefined, dev: boolean): BuildKind {
  if (platform === 'web') return dev ? 'web-dev' : 'web-export';
  if (executionEnvironment === 'storeClient') return 'expo-go';
  return dev ? 'dev-build' : 'release';
}

/**
 * Kaltstart-Marken (Befund kaltstart-und-ladezeit). Die Messpunkte trennen Öffnen, Lesen und ersten Render, damit loadMs
 * nur das Lesen des Bestands misst (nicht Migration, Seed oder Undo-Laden):
 *   jsStart     – erster Import von _layout.tsx (Seiteneffekt-Modul src/dev/markJsStart.ts), vor allen anderen Modulen der
 *                 Wurzel; StoreBoot setzt die Marke beim Laden nur als Rückfall (später, nach PerfHud, DbGate, Store …)
 *   dbOpen      – Repository offen: nach dem ersten erfolgreichen `await r.loadMeta()` in appStore.init (Öffnen, Migration,
 *                 erster Lesezugriff)
 *   loadStart   – Anfang von reload() (nach Seed/Spalten-Anlage, vor dem Lesen des Bestands)
 *   dataLoaded  – direkt nach `await r.allItems()` in reload(), mit der Zahl der Elemente
 *   interactive – erstes Layout der Startansicht (requestAnimationFrame)
 */
export type ColdStartMark = 'jsStart' | 'dbOpen' | 'loadStart' | 'dataLoaded' | 'interactive';
export const COLD_START_MARKS: readonly ColdStartMark[] = ['jsStart', 'dbOpen', 'loadStart', 'dataLoaded', 'interactive'];

/** Kaltstart (Plan §0 C < 2,5 s am Handy; §3.2 P0-Gate: 1300 Elemente in < 300 ms geladen). Werte in ms. */
export interface ColdStartReport {
  marks: Partial<Record<ColdStartMark, number>>; // performance.now() je Marke
  items: number | null; // Elemente beim Laden
  jsToInteractiveMs: number | null; // jsStart → interactive (nativ kommt der Anteil vor JS aus `adb shell am start -W`)
  dbOpenMs: number | null; // jsStart → dbOpen: Repository öffnen inkl. Migration und erstem Lesezugriff
  /** loadStart → dataLoaded: Meta und alle Elemente lesen – das P0-Gate (1300 Elemente < 300 ms). Seed und Undo-Laden fehlen. */
  loadMs: number | null;
  firstRenderMs: number | null; // dataLoaded → interactive: Undo-Stapel laden, Zustand setzen, erstes Layout
  /** Web: interactive seit Navigationsbeginn (performance.now startet dort); nativ null (Ursprung unbekannt). */
  sinceOriginMs: number | null;
}

function span(a: number | undefined, b: number | undefined): number | null {
  return a !== undefined && b !== undefined && Number.isFinite(a) && Number.isFinite(b) && b >= a ? b - a : null;
}

export function coldStartFromMarks(marks: Partial<Record<ColdStartMark, number>>, items: number | null, originIsNavigation: boolean): ColdStartReport {
  const m: Partial<Record<ColdStartMark, number>> = {};
  for (const k of COLD_START_MARKS) if (marks[k] !== undefined) m[k] = marks[k];
  const interactive = m.interactive;
  return {
    marks: m,
    items,
    jsToInteractiveMs: span(m.jsStart, interactive),
    dbOpenMs: span(m.jsStart, m.dbOpen),
    loadMs: span(m.loadStart, m.dataLoaded),
    firstRenderMs: span(m.dataLoaded, interactive),
    sinceOriginMs: originIsNavigation && interactive !== undefined && Number.isFinite(interactive) ? interactive : null,
  };
}

export interface PerfExportMeta {
  device: string; // deviceLabel(…)
  platform: string; // Platform.OS
  os: string; // Platform.Version bzw. User-Agent
  build: BuildKind;
  dev: boolean; // __DEV__
  minify?: boolean;
  reanimatedFlags: boolean; // *_SYNCHRONOUSLY_UPDATE_UI_PROPS wirksam (nicht in Expo Go)
  hz: number;
  items: number;
  date: string; // ISO-Zeitpunkt (UTC); der Dateiname nimmt das lokale Datum (perfFileName)
  appVersion: string; // Constants.expoConfig?.version ?? 'unbekannt'
  /** expo-constants `executionEnvironment` roh ('storeClient' heißt Expo Go ODER Dev-Client; `build` trennt beides). */
  executionEnvironment?: string;
  /** isRunningInExpoGo() aus 'expo' – die einzige sichere Erkennung von Expo Go (Reanimated-Flags dort nicht wirksam). */
  expoGo?: boolean;
  /** Fenstergröße in dp/px beim Export – trennt iPad hoch (768–1023) und quer (1024–1194), Handy- und Matrix-Board. */
  window?: { width: number; height: number };
  seed?: string; // z. B. „seed=42&weeks=26&cols=5&perCell=10“
  tuning?: Record<string, number>;
  coldStart?: ColdStartReport;
}

/**
 * Frame-Block im Format des alten Frame-Loggers (frameLogger.FrameStats): tests/web/perf.spec.ts liest im Export
 * `samples[i].stats.frames/.drops/.p95` und vergleicht sie mit der HUD-Zeile. `drops` = verpasste VSyncs, `dropRate` =
 * missed / (frames + missed) – dieselben Zahlen wie „Drops D (x %)“ im HUD.
 */
export interface LegacyFrameStats {
  frames: number;
  drops: number;
  dropRate: number;
  longestRun: number;
  p50: number;
  p95: number;
  max: number;
  budgetMs: number;
}

export function legacyStats(s: PerfSampleV2): LegacyFrameStats {
  return { frames: s.frames, drops: s.missed, dropRate: s.dropRate, longestRun: s.longestRun, p50: s.frameP50, p95: s.frameP95, max: s.frameMax, budgetMs: s.budgetMs };
}

/** Messung im Export: alle Felder von PerfSampleV2 plus der Kompatibilitätsblock `stats`. */
export interface PerfExportSample extends PerfSampleV2 {
  stats: LegacyFrameStats;
}

/** Format of the measuring files (r13-rb1, N191: neutral; files written before say „boardy-perf“ and keep it – nobody reads the field). */
export const PERF_EXPORT_FORMAT = 'perf-hud';

export interface PerfExport {
  format: typeof PERF_EXPORT_FORMAT;
  version: 2;
  meta: PerfExportMeta;
  groups: PerfGroup[];
  samples: PerfExportSample[];
}

/** Export-Objekt für tests/perf/<gerät>-<datum>.json; Aufrufer serialisiert mit JSON.stringify(…, null, 2). */
export function buildExport(meta: PerfExportMeta, samples: readonly PerfSampleV2[]): PerfExport {
  return {
    format: PERF_EXPORT_FORMAT,
    version: 2,
    meta: { ...meta },
    groups: groupSamples(samples),
    samples: samples.map((s) => ({ ...s, stats: legacyStats(s) })),
  };
}

/** Eingaben für deviceLabel – alles, was die App ohne Zusatzpaket kennt (Platform, navigator, Fenster). */
export interface DeviceInfo {
  platform: string; // Platform.OS
  /** Platform.Version: Android API-Stufe, iOS Systemversion. */
  version?: string | number;
  /** Platform.constants: Android Model/Brand/Manufacturer/Release, iOS interfaceIdiom. */
  constants?: { Model?: string; Brand?: string; Manufacturer?: string; Release?: string; interfaceIdiom?: string };
  /** Web: navigator.userAgent. */
  userAgent?: string;
  /** Web: Fenstergröße (window.innerWidth/innerHeight). */
  viewport?: { width: number; height: number };
}

function browserOf(ua: string): string {
  const pick = (re: RegExp, name: string, suffix = ''): string | null => {
    const m = re.exec(ua);
    return m ? `${name} ${m[1]}${suffix}` : null;
  };
  return (
    pick(/Edg(?:A|iOS)?\/(\d+)/, 'Edge') ??
    pick(/OPR\/(\d+)/, 'Opera') ??
    pick(/(?:Firefox|FxiOS)\/(\d+)/, 'Firefox') ??
    pick(/HeadlessChrome\/(\d+)/, 'Chrome', ' headless') ??
    pick(/(?:Chrome|CriOS)\/(\d+)/, 'Chrome') ??
    pick(/Version\/(\d+)[.\d]* (?:Mobile\/\S+ )?Safari\//, 'Safari') ??
    'Browser'
  );
}

function uaSystem(ua: string): string | null {
  if (/Android/.test(ua)) return 'Android';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Mac OS X|Macintosh/.test(ua)) return 'macOS';
  if (/Linux|CrOS/.test(ua)) return 'Linux';
  return null;
}

/**
 * Gerätename für Export und Dateinamen (Plan §10.2 tests/perf/<gerät>-<datum>.json), ohne persönliche Daten (kein
 * Constants.deviceName): Web „Web · Chrome 141 · Windows · 1440×900“, Android „Google Pixel 9a“ (Brand nur, wenn das Modell
 * sie nicht schon nennt), iOS „iPhone · iOS 18.1“ (das Modell kennt RN ohne expo-device nicht).
 */
export function deviceLabel(info: DeviceInfo): string {
  const c = info.constants ?? {};
  if (info.platform === 'web') {
    const ua = info.userAgent ?? '';
    const parts = ['Web', browserOf(ua)];
    const sys = uaSystem(ua);
    if (sys) parts.push(sys);
    const vp = info.viewport;
    if (vp && Number.isFinite(vp.width) && Number.isFinite(vp.height) && vp.width > 0 && vp.height > 0) parts.push(`${Math.round(vp.width)}×${Math.round(vp.height)}`);
    return parts.join(' · ');
  }
  if (info.platform === 'android') {
    const model = (c.Model ?? '').trim();
    const brand = (c.Brand ?? c.Manufacturer ?? '').trim();
    const brandName = brand ? brand.charAt(0).toUpperCase() + brand.slice(1) : '';
    if (model) return brandName && !model.toLowerCase().includes(brand.toLowerCase()) ? `${brandName} ${model}` : model;
    return brandName ? `${brandName} Android` : 'Android';
  }
  if (info.platform === 'ios') {
    const kind = c.interfaceIdiom === 'pad' ? 'iPad' : c.interfaceIdiom === 'phone' ? 'iPhone' : 'iOS-Gerät';
    return info.version !== undefined && String(info.version).trim() !== '' ? `${kind} · iOS ${String(info.version).trim()}` : kind;
  }
  return info.platform || 'Gerät';
}

const UMLAUT: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };

/** Dateinamen-Teil aus beliebigem Text: nur [a-z0-9-], Umlaute ausgeschrieben, höchstens 60 Zeichen. */
export function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[äöüß]/g, (c) => UMLAUT[c])
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
}

/**
 * '<gerät>-<datum>.json' (Plan §10.2). `localDate` = lokales Datum YYYY-MM-DD, also todayLocal(new Date()) aus
 * '@/core/domain/isoWeek' – NICHT new Date().toISOString() (UTC: zwischen 00:00 und 02:00 MESZ wäre es der Vortag).
 * Von einem längeren Text zählen nur die ersten zehn Zeichen, sofern sie ein Datum sind.
 */
export function perfFileName(device: string, localDate: string): string {
  const d = slug(device) || 'geraet';
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(localDate.trim());
  const date = m ? m[1] : slug(localDate) || 'ohne-datum';
  return `${d}-${date}.json`;
}
