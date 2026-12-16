// Gesten-Recorder (Plan §4.1 src/dev/gestureRecorder.ts, §9 ?record=1, §10.2; Befund gesture-recorder-sequenzen):
// zeichnet Pointer-Punkte eines Drags im UI-Thread auf und liefert beim Ende eine Sequenz im Format von
// sequenceFormat.ts (tests/sequences/*.json). Mit `expected.targets` = den live beobachteten Zielwechseln
// (recordTarget) wird jede echte Aufnahme sofort zum Vitest-Fall: Wiedergabe gegen den Kern muss dieselbe Folge ergeben.
//
// Ablauf je Geste: recordPoint(POINT_DOWN) in onBegin (beginnt eine Aufnahme) → recordBegin(meta) in onStart (Lift:
// Geometrie, Parameter, Ansicht) → recordPoint(POINT_MOVE) je onUpdate → recordTarget(ziel) bei jedem Zielwechsel →
// recordPoint(POINT_UP | POINT_CANCEL) in onEnd/onFinalize → recordEnd() (Sequenz an JS). Ohne Lift (Tipp) wird verworfen.
// Regel: jeder Treffer des Controllers braucht einen Punkt davor – auch die Treffer aus Frame-Callbacks. Der Auto-Scroll
// (Board, Handy) ruft darum nach scrollTo und vor hitAndRelayout()/hit() recordPoint(POINT_MOVE, Finger x/y, neues
// scrollY); ein stillstehender Finger liefert keine onUpdate-Ereignisse, ohne diese Punkte fände die Wiedergabe die
// Zielwechsel des Auto-Scrolls nicht. Kanten-Blättern am Handy (Geste 4) wechselt Abschnitte, Scroll und Container, das
// Rand-Blättern im Kalender die Tage – Format v1 kennt keinen Geometrie-Wechsel: die Aufnahme endet beim Flip mit
// recordEnd(Hinweis), alles danach fehlt.
// Kosten: alle Worklets kehren sofort zurück, solange recorderEnabled 0 ist (Schalter ?record=1 über seedSwitch).
// Gespeichert wird flach (fünf Zahlen je Punkt) in einem Array mit Obergrenze, beschrieben über modify(…, false);
// Reihenfolge im Modul wie in perfProbe.ts (SharedValues vor den Worklets).

import { Platform } from 'react-native';
import { makeMutable } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { recordingHolesNote, slug } from './perfStats';
import {
  type MobileSeqGeometry,
  POINT_DOWN,
  type SeqPoint,
  type SeqTarget,
  type SequenceParams,
  type SequenceV1,
  sequenceFileName,
  sequenceToJson,
} from './sequenceFormat';

export { POINT_CANCEL, POINT_DOWN, POINT_MOVE, POINT_UP } from './sequenceFormat';

/** Höchstens so viele Punkte je Aufnahme (≈ 34 s bei 120 Hz). */
export const RECORD_CAP = 4096;
const FIELDS = 5; // t, x, y, Art, scrollY
/** Aufnahmen auf JS (die neuesten zuerst verworfen, wenn mehr). */
export const MAX_RECORDINGS = 20;

/** Beim Lift übergeben: Ansicht, Kern-Eingaben (sequenceFormat: *SeqGeometry) und Parameter; device nur zur Benennung. */
export interface RecordMeta {
  view: SequenceV1['view'];
  geometry: SequenceV1['geometry'];
  params: SequenceParams;
  device?: string;
}

interface RecState {
  armed: number; // 1 = Down gesehen, Aufnahme läuft
  t0: number; // performance.now() beim Down
  liftAt: number; // ms seit dem Down, −1 = noch kein Lift
  meta: RecordMeta | null;
  pts: number[];
  lost: number; // Punkte über RECORD_CAP
  holes: number; // Handy: Löcher in der Kasterl-Geometrie beim Lift
  targets: SeqTarget[];
}

/** 1 = aufzeichnen. Nur über setRecorderEnabled schreiben. */
export const recorderEnabled = makeMutable(0);
const rec = makeMutable<RecState>({ armed: 0, t0: 0, liftAt: -1, meta: null, pts: [], lost: 0, holes: 0, targets: [] });

const recordings: SequenceV1[] = [];

function round1(v: number): number {
  'worklet';
  return Math.round(v * 10) / 10;
}

/** JS: fertige Aufnahme benennen und ablegen. */
function storeRecording(seq: SequenceV1): void {
  const stamp = new Date().toISOString().slice(0, 19);
  const named: SequenceV1 = { ...seq, name: slug(`${seq.view}-${seq.device ?? 'geraet'}-${stamp}`) };
  recordings.unshift(named);
  if (recordings.length > MAX_RECORDINGS) recordings.length = MAX_RECORDINGS;
}

function clearRec(): void {
  'worklet';
  rec.modify((r) => {
    'worklet';
    r.armed = 0;
    r.liftAt = -1;
    r.meta = null;
    r.pts.length = 0;
    r.lost = 0;
    r.holes = 0;
    r.targets.length = 0;
    return r;
  }, false);
}

/**
 * Kasterl-Geometrie je Abschnitt als dichte Kopie: Löcher (MobilePage setzt `cardYs.length = cardCount`, bis jedes
 * Kasterl gemeldet hat) werden ausdrücklich NaN – so rechnet listHitTest sie als Loch, auch in der Wiedergabe im Speicher.
 * Im JSON werden sie zu null; parseSequence lässt null dort zu, und die Wiedergabe liest es wieder als NaN
 * (tests/sequences/README.md, „Löcher in der Handy-Geometrie“).
 */
function denseRows(rows: readonly (readonly (number | null)[])[]): { rows: number[][]; holes: number } {
  'worklet';
  const out: number[][] = [];
  let holes = 0;
  for (let s = 0; s < rows.length; s++) {
    const src = rows[s];
    const row: number[] = [];
    const n = src ? src.length : 0;
    for (let i = 0; i < n; i++) {
      const v = src[i];
      if (typeof v === 'number' && Number.isFinite(v)) row.push(v);
      else {
        row.push(Number.NaN);
        holes++;
      }
    }
    out.push(row);
  }
  return { rows: out, holes };
}

/**
 * Punkt aufzeichnen: `kind` 0 down · 1 move · 2 up · 3 cancel; x/y = absoluteX/absoluteY bzw. d.pointerX/Y; `scrollY` =
 * Scroll zum Zeitpunkt des Treffers. Vor JEDEM Treffer des Controllers aufrufen, auch im Auto-Scroll-Frame (Kopfkommentar).
 */
export function recordPoint(kind: number, x: number, y: number, scrollY = Number.NaN): void {
  'worklet';
  if (recorderEnabled.value !== 1) return;
  const now = performance.now();
  rec.modify((r) => {
    'worklet';
    if (kind === POINT_DOWN) {
      r.armed = 1;
      r.t0 = now;
      r.liftAt = -1;
      r.meta = null;
      r.pts.length = 0;
      r.lost = 0;
      r.holes = 0;
      r.targets.length = 0;
    }
    if (r.armed !== 1) return r;
    if (r.pts.length + FIELDS > RECORD_CAP * FIELDS) {
      r.lost++;
      return r;
    }
    r.pts.push(now - r.t0, x, y, kind, scrollY);
    return r;
  }, false);
}

/**
 * Lift (onStart): Ansicht, Geometrie und Parameter festhalten. Ohne vorheriges Down beginnt die Aufnahme hier.
 * Handy: Löcher in cardYs/cardHs werden NaN und gezählt (Hinweis in `note`).
 */
export function recordBegin(meta: RecordMeta): void {
  'worklet';
  if (recorderEnabled.value !== 1) return;
  const now = performance.now();
  let m = meta;
  let holes = 0;
  if (meta.view === 'mobile') {
    const g = meta.geometry as MobileSeqGeometry;
    const ys = denseRows(g.cardYs);
    const hs = denseRows(g.cardHs);
    holes = Math.max(ys.holes, hs.holes);
    m = { ...meta, geometry: { ...g, cardYs: ys.rows, cardHs: hs.rows } };
  }
  rec.modify((r) => {
    'worklet';
    if (r.armed !== 1) {
      r.armed = 1;
      r.t0 = now;
      r.pts.length = 0;
      r.lost = 0;
      r.targets.length = 0;
    }
    r.meta = m;
    r.holes = holes;
    r.liftAt = now - r.t0;
    return r;
  }, false);
}

/** Live beobachteter Zielwechsel (dieselbe Form wie expected.targets der Ansicht). */
export function recordTarget(target: SeqTarget): void {
  'worklet';
  if (recorderEnabled.value !== 1) return;
  rec.modify((r) => {
    'worklet';
    if (r.armed === 1 && r.meta !== null) r.targets.push(target);
    return r;
  }, false);
}

/**
 * Aufnahme abschließen (nach dem letzten recordPoint); liefert die Sequenz (auch an JS) oder null ohne Lift.
 * `note` ergänzt den Hinweis, z. B. beim vorzeitigen Ende am Kanten-Flip des Handys (Geste 4): danach ignoriert der
 * Recorder alle Punkte und Ziele bis zum nächsten Down, das recordEnd() in onFinalize liefert dann null.
 */
export function recordEnd(note = ''): SequenceV1 | null {
  'worklet';
  if (recorderEnabled.value !== 1) return null;
  const r = rec.value;
  if (r.armed !== 1 || r.meta === null) {
    clearRec();
    return null;
  }
  const points: SeqPoint[] = [];
  for (let i = 0; i + FIELDS <= r.pts.length; i += FIELDS) {
    const t = round1(r.pts[i]);
    const x = round1(r.pts[i + 1]);
    const y = round1(r.pts[i + 2]);
    const kind = r.pts[i + 3];
    const sy = r.pts[i + 4];
    points.push(sy === sy ? [t, x, y, kind, round1(sy)] : [t, x, y, kind]);
  }
  const m = r.meta;
  let text = r.lost > 0 ? `Aufnahme: ${points.length} Punkte, ${r.lost} über der Obergrenze verworfen` : `Aufnahme: ${points.length} Punkte`;
  if (r.holes > 0) text += ` · ${recordingHolesNote(r.holes)}`;
  if (note) text += ` · ${note}`;
  const seq = {
    version: 1,
    name: m.view,
    view: m.view,
    device: m.device,
    note: text,
    liftAt: round1(r.liftAt),
    params: m.params,
    expected: { targets: r.targets.slice() },
    geometry: m.geometry,
    points,
  } as SequenceV1;
  clearRec();
  scheduleOnRN(storeRecording, seq);
  return seq;
}

// ---------------------------------------------------------------------------------------------
// JS-API
// ---------------------------------------------------------------------------------------------

let enabledJs = false;

/** Recorder ein-/ausschalten (?record=1 über seedSwitch, Schalter im Perf-HUD); verwirft eine halbe Aufnahme. */
export function setRecorderEnabled(on: boolean): void {
  recorderEnabled.value = on ? 1 : 0;
  if (Platform.OS === 'web') clearRec();
  else scheduleOnUI(clearRec);
  enabledJs = on;
}

/** Schalterstand auf JS (ohne Lesen des SharedValue). */
export function isRecorderEnabled(): boolean {
  return enabledJs;
}

/** Aufnahmen dieser Sitzung, neueste zuerst. */
export function getRecordings(): readonly SequenceV1[] {
  return recordings;
}

export function getLastRecording(): SequenceV1 | null {
  return recordings[0] ?? null;
}

/** Datei für tests/sequences/ (Export wie das HUD: saveTextFile(name, text, MIME.json) aus '@/platform/files'). */
export function recordingFile(seq: SequenceV1): { name: string; text: string } {
  return { name: sequenceFileName(seq.name), text: sequenceToJson(seq) };
}
