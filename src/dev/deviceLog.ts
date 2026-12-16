// r14-gl5 (Auftrag runde14-1.1-grundlagen Paket GL5 requirement 5; G-E13): the writer of the device log. Every call returns at once
// while the switch is off – no work per frame, no store subscription, no render (the switch is a module value; the settings row
// keeps its own state). Switched on, the entries go into the ring of core/devlog/deviceLog (about 2000, memory only, until the
// restart – switching off drops them). Also in the release build. Who writes what (each with time and view):
//   Board.tsx       layout (board widths from onLayout, the GL1 deviation), scrollTo with its cause, mount, leave/return with
//                   contentOffset.y, window growth (from, to, keptRow before and after)
//   viewMemory.ts   enterView: the weeks read and handed over; the view switch's flow
//   index.tsx       window size and rotation, the swap of board and phone board with the week handed on
//   appStore select the panel's flow (a selection from none); useSidePanel its first movement
//   MobileBoard     the swipe's flow
// The work of a flow is counted here in one place (countWork: the board's onMeasured and computeBoardLayout), so that a later
// package that moves the layout keeps one call. Playwright switches the log on before the app's code runs with the global
// `__APP_DEVICE_LOG__ = true`; only then the text is readable as `__appDeviceLog()` (never on Robin's devices).

import { createLogRing, flowFields, formatDeviceLog, type FlowSample, type LogEntry, type LogRing, type LogValue, timerLag, type WorkCounts } from '@/core/devlog/deviceLog';

export const DEVICE_LOG_SWITCH = '__APP_DEVICE_LOG__';

/** How long a flow's timer runs after the tap (ms): the panel's and the switch's glides end well within it. */
const FLOW_WINDOW_MS = 1000;
/** The timer's step on the JS thread (ms): one frame at 60 Hz. */
const FLOW_TICK_MS = 16;

let on = false;
let ring: LogRing | null = null;
let startedAt = '';
let origin = 0;
const counts: WorkCounts = { measured: 0, layouts: 0 };
const flows = new Map<string, { sample: FlowSample; view: string; timer: ReturnType<typeof setTimeout> | null; movePending: boolean }>();

const now = (): number => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());

/** Is the log switched on? */
export function deviceLogOn(): boolean {
  return on;
}

/** Switch the log on (a new, empty ring) or off (the entries go, running flows end without an entry). */
export function setDeviceLog(next: boolean): void {
  if (next === on) return;
  on = next;
  for (const f of flows.values()) if (f.timer) clearTimeout(f.timer);
  flows.clear();
  counts.measured = 0;
  counts.layouts = 0;
  if (!next) {
    ring = null;
    return;
  }
  ring = createLogRing();
  origin = now();
  startedAt = new Date().toISOString();
}

/** One entry (nothing while off). `fields` without titles: weeks, numbers, views, causes. */
export function logDevice(view: string, kind: string, fields?: Record<string, LogValue>): void {
  if (!on || !ring) return;
  ring.push({ t: now() - origin, view, kind, fields });
}

/** Count one piece of a flow's work: the board's `onMeasured` or a run of `computeBoardLayout` (nothing while off). */
export function countWork(kind: 'measured' | 'layout'): void {
  if (!on) return;
  if (kind === 'measured') counts.measured++;
  else counts.layouts++;
}

/**
 * A flow starts with the tap (the panel: a selection from none; a view switch; a swipe). Its timer measures the JS thread's lag for
 * FLOW_WINDOW_MS, then the flow's entry is written (time to the first movement, lag, work). A flow of the same name still running
 * ends first.
 */
export function startFlow(name: string, view: string): void {
  if (!on) return;
  endFlow(name);
  const t0 = now();
  const flow = { sample: { name, start: t0, lagMs: 0, before: { ...counts }, after: { ...counts } } as FlowSample, view, timer: null as ReturnType<typeof setTimeout> | null, movePending: false };
  flows.set(name, flow);
  let due = t0 + FLOW_TICK_MS;
  const tick = () => {
    const t = now();
    flow.sample.lagMs = Math.max(flow.sample.lagMs, timerLag(due, t));
    if (t - t0 >= FLOW_WINDOW_MS) {
      flow.timer = null;
      endFlow(name);
      return;
    }
    due = t + FLOW_TICK_MS;
    flow.timer = setTimeout(tick, FLOW_TICK_MS);
  };
  flow.timer = setTimeout(tick, FLOW_TICK_MS);
}

/**
 * The commit that starts the flow's movement is done (a layout effect): its first frame is the first movement. `view`: the view
 * that moves, when the tap could not tell it (the panel's flow starts in the store).
 */
export function flowMoved(name: string, view?: string): void {
  if (!on) return;
  const flow = flows.get(name);
  if (!flow || flow.sample.moved !== undefined || flow.movePending) return;
  flow.movePending = true;
  if (view) flow.view = view;
  requestAnimationFrame(() => {
    if (flows.get(name) === flow && flow.sample.moved === undefined) flow.sample.moved = now();
  });
}

function endFlow(name: string): void {
  const flow = flows.get(name);
  if (!flow) return;
  flows.delete(name);
  if (flow.timer) clearTimeout(flow.timer);
  flow.sample.after = { ...counts };
  logDevice(flow.view, 'flow', flowFields(flow.sample));
}

/** The entries oldest first (tests). */
export function deviceLogEntries(): LogEntry[] {
  return ring ? ring.entries() : [];
}

/** The text „Protokoll kopieren“ hands over; empty while off. */
export function deviceLogText(platform: string): string {
  if (!on || !ring) return '';
  return formatDeviceLog(ring.entries(), { startedAt, platform, dropped: ring.dropped() });
}

// the tests' switch (Playwright's init script runs before this module): on from the start, the text readable for the spec
const scope = globalThis as unknown as Record<string, unknown>;
if (scope[DEVICE_LOG_SWITCH] === true) {
  setDeviceLog(true);
  scope.__appDeviceLog = () => deviceLogText('test');
}
