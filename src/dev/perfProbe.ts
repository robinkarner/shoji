// UI-Thread-Sonde für Gate A (Plan §10.1, §10.2, §0 A; Befunde worklet-arbeitszeit-p95, start-latenz-und-zielwechsel,
// framelogger-drop-semantik, perfhud-120hz-budget): die Drag-Controller (Board, Handy, Kalender) und der Frame-Callback
// des Perf-HUD rufen die Worklets unten; gesammelt wird in Modul-Singletons (makeMutable), gerechnet nur auf JS
// (perfStats.ts). Vitest lädt dieses Modul nicht – alle Rechenlogik steht in perfStats.ts.
//
// Kosten im Normalbetrieb: jedes Worklet prüft zuerst `perfEnabled` und kehrt sofort zurück, solange das HUD aus ist.
// Gesammelt wird in Arrays mit fester Obergrenze (PROBE_CAP) über modify(…, false): kein Kopieren je Frame, kein Auslösen
// von Mappern; was nicht mehr passt, zählt `overflow`.
// Lesen auf JS: am Ende einer Messung schickt der UI-Thread EINEN Schnappschuss per scheduleOnRN (kopiert einmal je Drag).
// That is the only read path: endDrag (phase idle or next lift) calls scheduleOnRN(onDragEndedJs, snapshot(), …) in the
// worklet, and onDragEndedJs hands the snapshot to collectFrom (on web the same call, Reanimated runs on the JS thread). `.value` auf JS
// wäre nativ falsch: mit USE_SYNCHRONIZABLE_FOR_MUTABLES (Default in Reanimated 4.5) holt JS nur Werte, deren `_value`
// gesetzt wurde – ein In-place-modify ohne forceUpdate gehört nicht dazu.
//
// Ablauf je Drag: probeDragStart (onStart direkt nach PHASE_LIFTED, Ende der Haltezeit) → probeFrame je Frame (HUD) und
// probeWorkBegin/End je onUpdate bzw. Auto-Scroll-Frame → probeTargetChange beim Zielwechsel im Controller → erste Nachbarbewegung dort, wo sie
// entsteht: Feder-Start in der Reaktion der View (probeViewAnimStart/probeAnimStart; Board: Card und WeekRow; Handy:
// reflowTo in MobileCard, Section, GapSlot und TrailingShift) bzw. ein Mapper der Anzeige ohne Feder (probeDeltasApplied
// in einer useAnimatedReaction, nur noch der Kalender-Geist) – nie im Controller selbst, sonst wäre der Abstand per
// Konstruktion 0
// → probeDragEnd (Loslassen: Drop vor dem Commit bzw. Cancel)
// → Frames laufen weiter, bis die Drop-/Cancel-Feder ausgelaufen und die Phase wieder idle ist → probeFrame(…, idle)
// beendet die Messung → JS: Messliste, Abonnenten (HUD).
// Messfenster bis idle (HUD-Befund der Parallel-Sitzung): Commit-Render und Landung fallen in die Drop-Feder; endete die
// Messung beim Loslassen, sähe das HUD ein Ruckeln beim Landen nie. Das Render-Fenster (renderProbe) schließt dagegen schon
// beim Loslassen – der Zeilen-Commit beim Drop ist erlaubt (Plan §4.2) und zählt nicht als „Renders während Ziehen“.
// Sicherheitsnetz: meldet der Controller kein Loslassen, endet die Messung trotzdem bei idle (Geste 0); läuft beim nächsten
// Lift noch eine Messung (kein Frame-Callback), wird sie dort abgeschlossen statt verworfen.
// Pausen-Schutz (perfStats.isPauseGap): geht die App während der Messung in den Hintergrund (bzw. wird der Tab verdeckt),
// bricht das OS die Berührung ab, die Cancel-Feder startet und die UI-Frames stehen still; der erste Frame danach trägt die
// ganze Pause. probeFrame beendet die Messung dort, ohne den Abstand zu zählen, und vermerkt ihn als `pausedMs`.
// Reihenfolge im Modul: SharedValues und Hilfs-Worklets stehen vor den Worklets, die sie benutzen (das Worklet-Plugin
// ersetzt Funktionsdeklarationen durch Konstanten und hält die Closure beim Laden des Moduls fest).

import { makeMutable, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { onDbWrite } from './perfMarks';
import {
  type DbExpectation,
  isPauseGap,
  matchDbWrite,
  summarize,
  trackDragEnd,
  trackNeighborMoved,
  trackTargetChange,
  type PerfSampleV2,
  type PerfView,
  type ProbeRaw,
  type TargetTrack,
} from './perfStats';
import { getTuning } from './tuning';

export { coldStartReport, markColdStart, recordDbWrite } from './perfMarks';

/** Obergrenze je Puffer (4096 Frames ≈ 34 s bei 120 Hz). */
export const PROBE_CAP = 4096;
/** Länge der Messliste auf JS. */
export const MAX_SAMPLES = 50;
/** Offene DB-Erwartungen (Drops mit Commit ohne Schreibzugriff) höchstens so viele und so lange (ms). */
const DB_EXPECT_MAX = 16;
const DB_EXPECT_TTL_MS = 60_000;

interface ProbeState extends TargetTrack {
  seq: number; // zählt Drags; jeder wird nur einmal eingesammelt
  active: number; // 1 = Messung läuft (vom Lift bis Phase idle)
  released: number; // 1 = losgelassen (probeDragEnd), Drop-/Cancel-Feder läuft noch
  releaseFrame: number; // frameIdx beim Loslassen, −1 = nicht losgelassen
  pausedMs: number; // Abstand, an dem der Pausen-Schutz die Messung beendet hat, −1 = keine Pause
  view: PerfView;
  gesture: number;
  commit: number; // 1 = Drop mit Commit (erwartet einen DB-Schreibzugriff)
  dropKind: number; // Zielart beim Drop (Kalender: CAL_*), −1 = keine Angabe
  startAt: number; // performance.now() bei probeDragStart (UI-Laufzeit)
  startFrameMs: number;
  ghostWait: number; // 1 = wartet auf den ersten Frame mit montiertem Ghost
  ghostFrameMs: number;
  frames: number[];
  work: number[];
  workFrame: number[];
  workAcc: number; // Arbeit seit dem letzten Frame
  animNow: number; // gleichzeitig federnde Views (probeAnimStart/End, probeViewAnimStart/End)
  animMax: number;
  animSeen: number; // 1 = mindestens ein probeAnimStart seit dem Einschalten
}

interface ProbeSnapshot {
  seq: number;
  active: number;
  view: PerfView;
  gesture: number;
  commit: number;
  dropKind: number;
  frameDeltas: number[];
  workMs: number[];
  workFrameMs: number[];
  startFrameMs: number;
  ghostFrameMs: number;
  targetChanges: number;
  targetToDeltaFrames: number[];
  targetUnresolved: number;
  overflow: number;
  animatedMax: number; // −1 = nicht gemessen
  releaseFrames: number; // −1 = nicht losgelassen
  pausedMs: number; // −1 = keine Pause
}

/** Erweiterung auf JS (renderProbe.ts): Drag-Beginn/-Ende und Ghost erfahren, Rohdaten ergänzen. */
export interface ProbeExtension {
  onDragBegin?: () => void;
  /** Ghost des laufenden Drags ist montiert (Ende des Lift-Commits). */
  onGhostReady?: () => void;
  /** Loslassen (probeDragEnd) bzw. Ende ohne Loslassen – das Ziehen ist vorbei, die Drop-Feder zählt nicht mehr dazu. */
  onDragEnd?: () => void;
  contribute?: (raw: ProbeRaw) => void;
  /**
   * Measurement switched on or off (setPerfEnabled); also called once on registration with the current state, so an
   * extension loaded after the switch still knows it (r12c/p15-mess: the general render window of renderProbe).
   */
  onEnabledChange?: (on: boolean) => void;
}

/** Erwarteter Schreibzugriff eines Drops mit Commit; `at` = Date.now() beim Loslassen (JS, vor dem Commit). */
interface DbExpect extends DbExpectation {
  seq: number;
}

// ---------------------------------------------------------------------------------------------
// Zustand: UI-Seite (SharedValues) und JS-Seite
// ---------------------------------------------------------------------------------------------

/** 1 = Messung an (HUD sichtbar). Nur über setPerfEnabled schreiben. */
export const perfEnabled = makeMutable(0);
/** 1 = Ghost des laufenden Drags ist montiert (probeGhostReady aus dem DragLayer). */
const ghostReady = makeMutable(0);
const probe = makeMutable<ProbeState>({
  seq: 0,
  active: 0,
  released: 0,
  releaseFrame: -1,
  pausedMs: -1,
  view: 'board',
  gesture: 0,
  commit: 0,
  dropKind: -1,
  startAt: 0,
  startFrameMs: -1,
  ghostWait: 0,
  ghostFrameMs: -1,
  frameIdx: 0,
  frames: [],
  work: [],
  workFrame: [],
  workAcc: 0,
  targetChanges: 0,
  pendingTarget: -1,
  ttd: [],
  targetUnresolved: 0,
  overflow: 0,
  animNow: 0,
  animMax: 0,
  animSeen: 0,
});

let enabledJs = false;
let lastCollectedSeq = 0;
const samples: PerfSampleV2[] = [];
/** Drag-Nummer je Eintrag von `samples` (gleiche Länge), damit ein später Schreibzugriff seine Messung findet. */
const sampleSeqs: number[] = [];
/** Drops mit Commit, deren Schreibzugriff noch aussteht. */
const dbExpected: DbExpect[] = [];
/** Write time of a drop whose measurement is still running (drop spring) – collectFrom picks it up. */
const dbPending = new Map<number, number>();
const listeners = new Set<() => void>();
const extensions = new Set<ProbeExtension>();

function notify(): void {
  for (const fn of listeners) fn();
}

/** JS: Drag hat begonnen (aus probeDragStart). */
function onDragBeganJs(): void {
  for (const e of extensions) e.onDragBegin?.();
}

/**
 * JS: losgelassen (aus probeDragEnd, VOR dem Commit des Controllers in derselben Warteschlange). Erweiterungen schließen
 * ihr Fenster; ein Drop mit Commit erwartet ab jetzt seinen Schreibzugriff.
 */
function onDragReleasedJs(seq: number, commit: boolean): void {
  for (const e of extensions) e.onDragEnd?.();
  if (!commit) return;
  const now = Date.now();
  for (let i = dbExpected.length - 1; i >= 0; i--) if (now - dbExpected[i].at > DB_EXPECT_TTL_MS) dbExpected.splice(i, 1);
  dbExpected.push({ seq, at: now });
  if (dbExpected.length > DB_EXPECT_MAX) dbExpected.shift();
}

/** JS: Messung vorbei (Phase idle bzw. nächster Lift) → ohne Loslassen erst die Erweiterungen schließen, dann einsammeln. */
function onDragEndedJs(snap: ProbeSnapshot, wasReleased: boolean): void {
  if (!wasReleased) for (const e of extensions) e.onDragEnd?.();
  collectFrom(snap);
}

// DB-Zeit nur einem Drop mit Commit zuordnen (perfStats.matchDbWrite): Schreibzugriffe ohne passenden Drop (Inspector,
// Undo) bleiben ohne Zuordnung, ein langsamer Zugriff landet auch nach dem nächsten Drop beim richtigen. Läuft die Messung
// des Drops noch (Drop-Feder), wartet die Zeit in dbPending; danach wird die Messung ergänzt.
onDbWrite((ms, at) => {
  for (let i = dbExpected.length - 1; i >= 0; i--) if (at - dbExpected[i].at > DB_EXPECT_TTL_MS) dbExpected.splice(i, 1);
  const k = matchDbWrite(dbExpected, ms, at);
  if (k < 0) return;
  const { seq } = dbExpected[k];
  dbExpected.splice(k, 1);
  const idx = sampleSeqs.lastIndexOf(seq);
  if (idx < 0) {
    if (seq > lastCollectedSeq) {
      dbPending.set(seq, ms);
      if (dbPending.size > DB_EXPECT_MAX) dbPending.delete(dbPending.keys().next().value as number);
    }
    return; // sonst schon aus der Messliste gefallen
  }
  samples[idx] = { ...samples[idx], dbWriteMs: ms };
  notify();
});

// ---------------------------------------------------------------------------------------------
// Worklets (UI-Thread)
// ---------------------------------------------------------------------------------------------

/** An einen Puffer anhängen, solange Platz ist; sonst den Überlauf zählen. */
function pushCapped(list: number[], v: number, s: ProbeState): void {
  'worklet';
  if (list.length < PROBE_CAP) list.push(v);
  else s.overflow++;
}

/** Zähler zurücksetzen (Ein-/Ausschalten, resetProbe); `seq` läuft weiter. */
function resetState(): void {
  'worklet';
  ghostReady.value = 0;
  probe.modify((s) => {
    'worklet';
    s.active = 0;
    s.released = 0;
    s.releaseFrame = -1;
    s.pausedMs = -1;
    s.gesture = 0;
    s.commit = 0;
    s.dropKind = -1;
    s.frames.length = 0;
    s.work.length = 0;
    s.workFrame.length = 0;
    s.workAcc = 0;
    s.ttd.length = 0;
    s.pendingTarget = -1;
    s.targetChanges = 0;
    s.targetUnresolved = 0;
    s.overflow = 0;
    s.animNow = 0;
    s.animMax = 0;
    s.animSeen = 0;
    return s;
  }, false);
}

/** Schnappschuss der Rohdaten als Kopie (einmal je Drag). */
function snapshot(): ProbeSnapshot {
  'worklet';
  const s = probe.value;
  return {
    seq: s.seq,
    active: s.active,
    view: s.view,
    gesture: s.gesture,
    commit: s.commit,
    dropKind: s.dropKind,
    frameDeltas: s.frames.slice(),
    workMs: s.work.slice(),
    workFrameMs: s.workFrame.slice(),
    startFrameMs: s.startFrameMs,
    ghostFrameMs: s.ghostFrameMs,
    targetChanges: s.targetChanges,
    targetToDeltaFrames: s.ttd.slice(),
    targetUnresolved: s.targetUnresolved,
    overflow: s.overflow,
    animatedMax: s.animSeen === 1 ? s.animMax : -1,
    releaseFrames: s.releaseFrame >= 0 ? s.frameIdx - s.releaseFrame : -1,
    pausedMs: s.pausedMs,
  };
}

/** Rest der Worklet-Arbeit seit dem letzten Frame als eigenen Frame-Wert ablegen. */
function flushWork(s: ProbeState): void {
  'worklet';
  if (s.workAcc > 0) {
    pushCapped(s.workFrame, s.workAcc, s);
    s.workAcc = 0;
  }
}

/**
 * Messung beenden (Phase idle bzw. nächster Lift) und den Schnappschuss an JS schicken. Ohne vorheriges Loslassen gelten
 * `gesture`/`commit`/`dropKind` (Sicherheitsnetz: 0, 0, −1); nach probeDragEnd bleiben dessen Angaben.
 */
function endDrag(gesture: number, commit: number, dropKind: number): void {
  'worklet';
  const wasReleased = probe.value.released === 1;
  probe.modify((s) => {
    'worklet';
    s.active = 0;
    if (s.released !== 1) {
      s.gesture = gesture;
      s.commit = commit;
      s.dropKind = dropKind;
      trackDragEnd(s);
    }
    flushWork(s);
    return s;
  }, false);
  scheduleOnRN(onDragEndedJs, snapshot(), wasReleased);
}

/**
 * Lift (onStart, Ende der Haltezeit): neue Messung. Board, Handy und Kalender rufen es im selben onStart direkt nach
 * `phase = PHASE_LIFTED` auf – nicht erst beim Übergang nach PHASE_DRAGGING (erste Bewegung), sonst fehlte die Zeit
 * zwischen Lift und erster Bewegung. `view` = 'board' | 'mobile' | 'calendar'.
 */
export function probeDragStart(view: PerfView): void {
  'worklet';
  if (perfEnabled.value !== 1) return;
  // Läuft noch eine Messung (kein Frame-Callback hat idle gesehen), wird sie abgeschlossen statt überschrieben.
  if (probe.value.active === 1) endDrag(0, 0, -1);
  const now = performance.now();
  ghostReady.value = 0;
  probe.modify((s) => {
    'worklet';
    s.seq++;
    s.active = 1;
    s.released = 0;
    s.releaseFrame = -1;
    s.pausedMs = -1;
    s.view = view;
    s.gesture = 0;
    s.commit = 0;
    s.dropKind = -1;
    s.startAt = now;
    s.startFrameMs = -1;
    s.ghostWait = 1;
    s.ghostFrameMs = -1;
    s.frameIdx = 0;
    s.frames.length = 0;
    s.work.length = 0;
    s.workFrame.length = 0;
    s.workAcc = 0;
    s.targetChanges = 0;
    s.pendingTarget = -1;
    s.ttd.length = 0;
    s.targetUnresolved = 0;
    s.overflow = 0;
    s.animMax = s.animNow;
    return s;
  }, false);
  scheduleOnRN(onDragBeganJs);
}

/**
 * Aus EINEM Frame-Callback (Perf-HUD) je Frame: `dt` = frame.timeSincePreviousFrame (null → 0, wird ignoriert), `idle` =
 * `d.phase.value === PHASE_IDLE`. Der erste Frame nach dem Lift setzt die Start-Latenz, der erste nach probeGhostReady
 * die Ghost-Latenz. Frames nach dem Loslassen zählen weiter (Drop-/Cancel-Feder); ist die Phase wieder idle, endet die
 * Messung hier – mit der Geste aus probeDragEnd bzw. Geste 0, wenn der Controller kein Loslassen gemeldet hat. Ein
 * Abstand über perfStats.PAUSE_GAP_MS (App im Hintergrund, Tab verdeckt) beendet die Messung ebenfalls, ohne zu zählen.
 */
export function probeFrame(dt: number, idle = false): void {
  'worklet';
  if (perfEnabled.value !== 1 || probe.value.active !== 1) return;
  if (idle) {
    endDrag(0, 0, -1);
    return;
  }
  if (isPauseGap(dt)) {
    probe.modify((s) => {
      'worklet';
      s.pausedMs = dt;
      return s;
    }, false);
    endDrag(0, 0, -1);
    return;
  }
  const now = performance.now();
  const ghost = ghostReady.value;
  probe.modify((s) => {
    'worklet';
    s.frameIdx++;
    if (dt > 0) pushCapped(s.frames, dt, s);
    flushWork(s);
    if (s.startFrameMs < 0) s.startFrameMs = now - s.startAt;
    if (s.ghostWait === 1 && ghost === 1) {
      s.ghostFrameMs = now - s.startAt;
      s.ghostWait = 0;
    }
    return s;
  }, false);
}

/** Anfang der Worklet-Arbeit (onUpdate, Auto-Scroll-Frame); −1, wenn nicht gemessen wird. */
export function probeWorkBegin(): number {
  'worklet';
  if (perfEnabled.value !== 1 || probe.value.active !== 1) return -1;
  return performance.now();
}

/** Ende der Worklet-Arbeit; `t0` aus probeWorkBegin. */
export function probeWorkEnd(t0: number): void {
  'worklet';
  if (t0 < 0) return;
  const ms = performance.now() - t0;
  probe.modify((s) => {
    'worklet';
    if (s.active === 1) {
      pushCapped(s.work, ms, s);
      s.workAcc += ms;
    }
    return s;
  }, false);
}

/** Zielwechsel erkannt (im Controller: Zelle/Index, Abschnitt/Index, Kalender-Ziel). Den Rückzug beim Cancel nicht melden. */
export function probeTargetChange(): void {
  'worklet';
  if (perfEnabled.value !== 1) return;
  probe.modify((s) => {
    'worklet';
    if (s.active === 1 && s.released !== 1) trackTargetChange(s);
    return s;
  }, false);
}

/**
 * Erste sichtbare Nachbarbewegung nach einem Zielwechsel, für Anzeigen ohne Feder: aus einer useAnimatedReaction auf die
 * SharedValues, die die Anzeige liest (Kalender: snapKind/snapDay/snapTop/snapSection des Geists). NIE im Controller
 * direkt nach dem Schreiben aufrufen – dort ist der Abstand per Konstruktion 0. Federnde Views melden sich über
 * probeViewAnimStart bzw. probeAnimStart (Board: Card, WeekRow; Handy: MobileCard, Section, GapSlot und TrailingShift über
 * reflowTo).
 */
export function probeDeltasApplied(): void {
  'worklet';
  if (perfEnabled.value !== 1) return;
  probe.modify((s) => {
    'worklet';
    if (s.active === 1) trackNeighborMoved(s, PROBE_CAP);
    return s;
  }, false);
}

/**
 * Loslassen, VOR scheduleOnRN(commit) bzw. am Anfang des Cancel-Zweigs (nach dem Phasen-Guard); nur der erste Aufruf je
 * Drag zählt (onFinalize nach onEnd ändert nichts mehr). `gesture` 1–5 oder 0 (classifyGesture(…) ?? 0); `commit` true,
 * wenn der Drop einen Commit auslöst (nur dann bekommt die Messung die DB-Schreibzeit); `dropKind` = Zielart beim Drop
 * (Kalender: CAL_*, sonst −1). Die Messung läuft weiter, bis die Phase wieder idle ist (Drop-/Cancel-Feder).
 */
export function probeDragEnd(gesture = 0, commit = false, dropKind = -1): void {
  'worklet';
  if (perfEnabled.value !== 1) return;
  const cur = probe.value;
  if (cur.active !== 1 || cur.released === 1) return;
  const seq = cur.seq;
  probe.modify((s) => {
    'worklet';
    s.released = 1;
    s.releaseFrame = s.frameIdx;
    s.gesture = gesture;
    s.commit = commit ? 1 : 0;
    s.dropKind = dropKind;
    trackDragEnd(s);
    flushWork(s);
    return s;
  }, false);
  scheduleOnRN(onDragReleasedJs, seq, commit);
}

/** Gemeinsamer Teil der Feder-Sonden: View in Bewegung zählen (`count`) und den offenen Zielwechsel auflösen. */
function animStart(count: boolean): void {
  'worklet';
  probe.modify((s) => {
    'worklet';
    if (count) {
      s.animNow++;
      s.animSeen = 1;
      if (s.active === 1 && s.animNow > s.animMax) s.animMax = s.animNow;
    }
    if (s.active === 1) trackNeighborMoved(s, PROBE_CAP);
    return s;
  }, false);
}

function animEnd(): void {
  'worklet';
  probe.modify((s) => {
    'worklet';
    if (s.animNow > 0) s.animNow--;
    return s;
  }, false);
}

/**
 * Eine View mit genau EINER federnden Achse beginnt eine Feder (z. B. WeekRow `shift`): direkt VOR der Zuweisung
 * `v.value = withSpring(…, cb)` aufrufen, probeAnimEnd im Feder-Callback. Für Views mit mehreren Achsen
 * probeViewAnimStart/End nehmen, sonst zählt eine View doppelt.
 */
export function probeAnimStart(): void {
  'worklet';
  if (perfEnabled.value !== 1) return;
  animStart(true);
}

/** Feder-Callback (finished true oder false – Reanimated ruft ihn auch beim Umlenken oder Überschreiben). */
export function probeAnimEnd(): void {
  'worklet';
  if (perfEnabled.value !== 1) return;
  animEnd();
}

/**
 * Feder-Start einer View mit mehreren Achsen (Card: x und y). `axes` = SharedValue<number>(0) je View-Instanz, zählt die
 * laufenden Federn dieser View; gezählt wird die View nur beim Übergang 0 → 1. Direkt VOR jeder Zuweisung
 * `x.value = withSpring(…, () => { 'worklet'; probeViewAnimEnd(axes); })` aufrufen. Den offenen Zielwechsel löst jeder
 * Aufruf auf, auch das Umlenken einer schon laufenden Feder. `axes` wird auch bei ausgeschalteter Messung geführt, damit
 * er beim Einschalten stimmt (eine Zahl je Feder, kein Mapper liest ihn).
 */
export function probeViewAnimStart(axes: SharedValue<number>): void {
  'worklet';
  const n = axes.value;
  axes.value = n + 1;
  if (perfEnabled.value !== 1) return;
  animStart(n === 0);
}

/** Feder-Callback zu probeViewAnimStart; die View gilt erst als ruhig, wenn alle ihre Achsen fertig sind. */
export function probeViewAnimEnd(axes: SharedValue<number>): void {
  'worklet';
  const n = axes.value;
  if (n <= 0) return;
  axes.value = n - 1;
  if (n === 1 && perfEnabled.value === 1) animEnd();
}

// ---------------------------------------------------------------------------------------------
// JS-API
// ---------------------------------------------------------------------------------------------

/** Schnappschuss auswerten und an die Messliste hängen; null, wenn die Messung noch läuft oder schon eingesammelt ist. */
function collectFrom(snap: ProbeSnapshot): PerfSampleV2 | null {
  if (snap.active === 1 || snap.seq === 0 || snap.seq <= lastCollectedSeq) return null;
  lastCollectedSeq = snap.seq;
  const raw: ProbeRaw = {
    at: new Date().toISOString(),
    view: snap.view,
    gesture: snap.gesture,
    dropKind: snap.dropKind,
    frameDeltas: snap.frameDeltas,
    workMs: snap.workMs,
    workFrameMs: snap.workFrameMs,
    startFrameMs: snap.startFrameMs,
    ghostFrameMs: snap.ghostFrameMs,
    targetChanges: snap.targetChanges,
    targetToDeltaFrames: snap.targetToDeltaFrames,
    targetUnresolved: snap.targetUnresolved,
    overflow: snap.overflow,
    animatedMax: snap.animatedMax >= 0 ? snap.animatedMax : null,
    dbWriteMs: dbPending.get(snap.seq) ?? null,
    releaseFrames: snap.releaseFrames,
    pausedMs: snap.pausedMs,
    tuning: { ...getTuning() },
  };
  dbPending.delete(snap.seq);
  for (const e of extensions) e.contribute?.(raw);
  const sample = summarize(raw);
  samples.push(sample);
  sampleSeqs.push(snap.seq);
  if (samples.length > MAX_SAMPLES) {
    samples.shift();
    sampleSeqs.shift();
  }
  notify();
  return sample;
}

/** Messung ein- oder ausschalten (HUD-Schalter bzw. HUD montiert/abgebaut). Setzt die Zähler zurück, die Messliste bleibt. */
export function setPerfEnabled(on: boolean): void {
  if (enabledJs === on) return;
  enabledJs = on;
  perfEnabled.value = on ? 1 : 0;
  scheduleOnUI(resetState);
  if (!on) for (const e of extensions) e.onDragEnd?.();
  for (const e of extensions) e.onEnabledChange?.(on);
}

/** Ghost des laufenden Drags ist montiert (DragLayer, useLayoutEffect bei gesetztem ghostItemId). */
export function probeGhostReady(): void {
  if (!enabledJs) return;
  ghostReady.value = 1;
  for (const e of extensions) e.onGhostReady?.();
}

export function getSamples(): readonly PerfSampleV2[] {
  return samples;
}

export function getLastSample(): PerfSampleV2 | null {
  return samples.length > 0 ? samples[samples.length - 1] : null;
}

/** Messliste leeren und die UI-Zähler zurücksetzen. */
export function resetProbe(): void {
  samples.length = 0;
  sampleSeqs.length = 0;
  dbExpected.length = 0;
  dbPending.clear();
  scheduleOnUI(resetState);
  notify();
}

/** Abo für neue oder ergänzte Messungen (HUD); liefert die Abmeldung. */
export function subscribeProbe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Erweiterung anmelden (renderProbe.ts meldet sich beim Laden an); liefert die Abmeldung. */
export function registerProbeExtension(ext: ProbeExtension): () => void {
  extensions.add(ext);
  ext.onEnabledChange?.(enabledJs);
  return () => {
    extensions.delete(ext);
  };
}
