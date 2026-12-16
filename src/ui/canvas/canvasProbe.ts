// Measuring the pinboard's gestures (r12c/p17b requirement 1: „Fläche und Karte tragen useRenderProbe; die Fläche meldet das
// Messfenster ihrer Gesten (Karte ziehen, Ausschnitt, Zoom) selbst“; GEMEINSAM „Messen“). Every gesture of the surface – a card
// drag, a pan (one finger, the middle mouse button), a pinch, a wheel pan, a Ctrl/Cmd+wheel zoom – opens the general render
// window of renderProbe at its start and closes it at its end (only while the measurement is on, ?hud=1). Its end opens a
// second window: for a drag the drop up to its commit (the moved card renders: the counter case), for a zoom the switch of the
// semantic zoom level up to its commit. Besides the renders it counts what the criteria ask for: how often the culling was
// computed (reculls), how often that changed the mounted cards (mountChanges, mountedNew = cards mounted anew) and how often the
// zoom level changed during the gesture (stageChangesDuring, criterion (a): never before the end), and the commits of surface,
// cards and faces (commits, noteCanvasCommit from their layout effects). U-ABN-1 (Los H2): under load React throws a transition's
// render away and starts it again (an interrupted render) – renderProbe counts every call, so the surface showed 6 renders for
// 5 changes of the buffer with 5 commits; „once per change of the buffer“ and „only when mounted anew“ are checked on commits.
// Web: window.__appCanvas keeps the last records and reads the camera and the mounted cards for the tests (registered by the
// surface). No React here; the counting costs a few additions per computation, nothing per frame.

import { Platform } from 'react-native';

import type { Camera } from '@/core/canvas/geometry';
import { probeWindowStart, probeWindowStop } from '@/dev/renderProbe';

import { useCanvasUi } from './canvasUi';
import { useCardHeights } from './cardHeights';
import { pendingFaces } from './faceQueue';

export type CanvasGestureKind = 'drag' | 'pan' | 'pinch' | 'wheel-pan' | 'wheel-zoom';

export interface CanvasGestureRecord {
  kind: CanvasGestureKind;
  /** Renders per probe name during the gesture; null while the measurement is off. */
  renders: Record<string, number> | null;
  /** Renders after the end up to the commit it caused (drop, zoom level); null without such a window or measurement. */
  endRenders: Record<string, number> | null;
  reculls: number;
  mountChanges: number;
  mountedNew: number;
  /** Commits per component during the gesture (CanvasSurface, CanvasCard, CanvasCardFace); a render thrown away and restarted counts in `renders` only. */
  commits: Record<string, number>;
  /** Changes of the semantic zoom level during the gesture (must be 0) and at its end. */
  stageChangesDuring: number;
  stageChangesAtEnd: number;
  /** Drag: what the release did. */
  outcome?: 'moved' | 'unchanged' | 'cancelled';
  /** Drag: the committed move, world units. */
  delta?: { x: number; y: number };
}

interface Running {
  kind: CanvasGestureKind;
  windowOpen: boolean;
  reculls: number;
  mountChanges: number;
  mountedNew: number;
  commits: Record<string, number>;
  stageChangesDuring: number;
  stageChangesAtEnd: number;
  renders: Record<string, number> | null;
  ended: boolean;
  endWindowOpen: boolean;
  outcome?: CanvasGestureRecord['outcome'];
  delta?: { x: number; y: number };
}

const MAX_RECORDS = 30;
const records: CanvasGestureRecord[] = [];
let count = 0;
let current: Running | null = null;
let totalReculls = 0;

interface SurfaceAccess {
  camera(): Camera;
  mounted(): number;
  /** The world rectangles of the cards as drawn (tests compare them with the DOM). */
  rects?: () => readonly { id: string; x: number; y: number; width: number; height: number }[];
  /** Cards drawn as shapes over the mounting budget (P17B-B2). */
  sketched?: () => readonly string[];
  /** Cards whose height comes from a measurement of their face, not from the estimate (FS10-PINNWAND-B4). */
  measured?: () => readonly string[];
  /** The connections of the shown pinboard (r13-z0): id, the two cards, the arrow ends. */
  edges?: () => readonly { id: string; from: string; to: string; ends: string }[];
}
let surface: SurfaceAccess | null = null;

function publish(): void {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const w = window as unknown as { __appCanvas?: unknown };
  w.__appCanvas = {
    count,
    records,
    last: records[records.length - 1] ?? null,
    reculls: totalReculls,
    running: current?.kind ?? null,
    camera: () => surface?.camera() ?? null,
    mounted: () => surface?.mounted() ?? 0,
    // the choice and the edit in place (canvasUi; also while the list shows instead of the surface)
    ui: () => {
      const u = useCanvasUi.getState();
      // r13-gk4: the tool and the card touched in it
      return { selected: u.selected, editing: u.editing ? { id: u.editing.id, kind: u.editing.kind } : undefined, selectMode: u.selectMode, listMode: u.listMode, tool: u.tool, touched: u.touched };
    },
    // the staged faces still waiting and the measurements published so far: a test waits for quiet before its next gesture
    pendingFaces: () => pendingFaces(),
    heights: () => useCardHeights.getState().version,
    rects: () => surface?.rects?.() ?? [],
    sketched: () => surface?.sketched?.() ?? [],
    measured: () => surface?.measured?.() ?? [],
    edges: () => surface?.edges?.() ?? [],
  };
}

function finish(run: Running): void {
  records.push({
    kind: run.kind,
    renders: run.renders,
    endRenders: null,
    reculls: run.reculls,
    mountChanges: run.mountChanges,
    mountedNew: run.mountedNew,
    commits: run.commits,
    stageChangesDuring: run.stageChangesDuring,
    stageChangesAtEnd: run.stageChangesAtEnd,
    ...(run.outcome ? { outcome: run.outcome } : {}),
    ...(run.delta ? { delta: run.delta } : {}),
  });
  if (records.length > MAX_RECORDS) records.shift();
  count += 1;
  publish();
}

/** The last record gets the renders of its end window. */
function finishEnd(run: Running, endRenders: Record<string, number> | null): void {
  finish(run);
  records[records.length - 1].endRenders = endRenders;
  publish();
}

/** The surface registers how the tests read its camera and its mounted cards (web). */
export function registerCanvasSurface(access: SurfaceAccess | null): void {
  surface = access;
  publish();
}

/** A gesture starts: a running one (another kind) is finished first; the render window opens. */
export function canvasGestureStart(kind: CanvasGestureKind): void {
  if (current) canvasGestureFinish();
  current = { kind, windowOpen: probeWindowStart(`canvas-${kind}`), reculls: 0, mountChanges: 0, mountedNew: 0, commits: {}, stageChangesDuring: 0, stageChangesAtEnd: 0, renders: null, ended: false, endWindowOpen: false };
  publish();
}

/** The kind of the running gesture, if any (a wheel gesture asks whether it continues). */
export function runningCanvasGesture(): CanvasGestureKind | null {
  return current && !current.ended ? current.kind : null;
}

/**
 * The gesture ends: its window closes. `endWindow` = something it caused commits afterwards (the drop, a new zoom level): a
 * second window spans it until canvasGestureSettled; otherwise the record is written now.
 */
export function canvasGestureEnd(opts: { endWindow?: boolean; outcome?: CanvasGestureRecord['outcome']; delta?: { x: number; y: number } } = {}): void {
  const run = current;
  if (!run || run.ended) return;
  run.ended = true;
  if (opts.outcome) run.outcome = opts.outcome;
  if (opts.delta) run.delta = opts.delta;
  run.renders = run.windowOpen ? probeWindowStop() : null;
  run.windowOpen = false;
  if (opts.endWindow) {
    run.endWindowOpen = probeWindowStart(`canvas-${run.kind}-end`);
    return;
  }
  current = null;
  finish(run);
}

/** What the end caused has committed: the end window closes, the record is written. */
export function canvasGestureSettled(): void {
  const run = current;
  if (!run || !run.ended) return;
  current = null;
  finishEnd(run, run.endWindowOpen ? probeWindowStop() : null);
}

/** Finishes whatever runs (a new gesture starts, the surface unmounts). */
export function canvasGestureFinish(): void {
  const run = current;
  if (!run) return;
  if (!run.ended) canvasGestureEnd();
  else canvasGestureSettled();
}

export function noteRecull(): void {
  totalReculls += 1;
  if (current && !current.ended) current.reculls += 1;
}

export function noteMountChange(added: number): void {
  if (!current || current.ended) return;
  current.mountChanges += 1;
  current.mountedNew += added;
}

/** A component of the surface committed a render (its layout effect without dependencies): counted while a gesture runs. */
export function noteCanvasCommit(name: 'CanvasSurface' | 'CanvasCard' | 'CanvasCardFace'): void {
  if (current && !current.ended) current.commits[name] = (current.commits[name] ?? 0) + 1;
}

export function noteStageChange(): void {
  if (!current) return;
  if (current.ended) current.stageChangesAtEnd += 1;
  else current.stageChangesDuring += 1;
}

publish();
