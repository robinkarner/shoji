// r14-gl5 (Auftrag runde14-1.1-grundlagen Paket GL5 requirement 5; G-E13, Robin confirmed: open): the device log for the search of
// faults on Robin's iPad – the ring of entries and their text, pure TypeScript (tests/unit/deviceLog.test.ts). The writer that the
// app calls is src/dev/deviceLog.ts (returns at once while the switch is off); the switch and „Protokoll kopieren“ sit at the very
// bottom of the settings. Memory only: nothing here is stored, synced or sent, and no entry carries a title (only weeks, numbers,
// view names and causes).

import { APP_NAME } from '../domain/appName';

/** The ring's upper bound: about 2000 entries (requirement 5); the oldest go first. */
export const DEVICE_LOG_CAP = 2000;

export type LogValue = string | number | boolean | null | undefined;

/** One entry: its time in ms (since the log was switched on), the view it belongs to, its kind and its values. */
export interface LogEntry {
  t: number;
  view: string;
  kind: string;
  fields?: Readonly<Record<string, LogValue>>;
}

export interface LogRing {
  push(e: LogEntry): void;
  /** The entries oldest first. */
  entries(): LogEntry[];
  size(): number;
  /** How many entries the bound dropped since the ring was made. */
  dropped(): number;
}

/** A ring of at most `cap` entries: a full ring overwrites its oldest entry (no copying per push). */
export function createLogRing(cap: number = DEVICE_LOG_CAP): LogRing {
  const bound = Math.max(1, Math.floor(cap));
  const slots: LogEntry[] = [];
  let next = 0;
  let lost = 0;
  return {
    push(e) {
      if (slots.length < bound) slots.push(e);
      else {
        slots[next] = e;
        lost++;
      }
      next = (next + 1) % bound;
    },
    entries() {
      return slots.length < bound ? slots.slice() : [...slots.slice(next), ...slots.slice(0, next)];
    },
    size() {
      return slots.length;
    },
    dropped() {
      return lost;
    },
  };
}

/** The work counted per flow (requirement 5, KP-5 a): the board's `onMeasured` calls and its `computeBoardLayout` runs. */
export interface WorkCounts {
  measured: number;
  layouts: number;
}

/** One flow (the panel, a view switch, a swipe): from the tap to its first movement, the timer's lag meanwhile, the work done. */
export interface FlowSample {
  name: string;
  /** Tap (ms). */
  start: number;
  /** The first frame after the commit that starts the movement (ms); undefined when none came inside the flow's window. */
  moved?: number;
  /** The largest lateness of a 16 ms timer on the JS thread during the flow (ms). */
  lagMs: number;
  before: WorkCounts;
  after: WorkCounts;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/** The lateness of a timer that was due at `due` and fired at `fired` (never negative). */
export function timerLag(due: number, fired: number): number {
  return Math.max(0, fired - due);
}

/** The values of a flow's entry. */
export function flowFields(f: FlowSample): Record<string, LogValue> {
  return {
    flow: f.name,
    firstMoveMs: f.moved === undefined ? 'keine' : round1(f.moved - f.start),
    jsLagMs: round1(f.lagMs),
    measured: f.after.measured - f.before.measured,
    layouts: f.after.layouts - f.before.layouts,
  };
}

/** A value as text: numbers to one decimal, text with a space or quote in quotes, undefined left out by the caller. */
export function formatLogValue(v: LogValue): string {
  if (typeof v === 'number') return Number.isFinite(v) ? String(round1(v)) : String(v);
  if (typeof v === 'string') return v === '' || /[\s"=]/.test(v) ? JSON.stringify(v) : v;
  return String(v);
}

/** One line: time in ms (one decimal), view, kind, then `key=value` for every value that is not undefined. */
export function formatLogEntry(e: LogEntry): string {
  const values = e.fields
    ? Object.entries(e.fields)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => `${k}=${formatLogValue(v)}`)
        .join(' ')
    : '';
  return `${e.t.toFixed(1).padStart(10)}  ${e.view.padEnd(9)} ${e.kind.padEnd(13)} ${values}`.trimEnd();
}

export interface LogHead {
  /** When the log was switched on (ISO, the device's clock). */
  startedAt: string;
  platform: string;
  dropped: number;
}

/** The text „Protokoll kopieren“ hands over: a head, then one line per entry, oldest first. */
export function formatDeviceLog(entries: readonly LogEntry[], head: LogHead): string {
  const lines = [
    `${APP_NAME} · Protokoll für die Fehlersuche (nur bis zum Neustart, ohne Titel)`,
    `an seit ${head.startedAt} · ${head.platform} · ${entries.length} Einträge${head.dropped > 0 ? ` · ${head.dropped} ältere verworfen` : ''}`,
    `${'ms'.padStart(10)}  ${'Ansicht'.padEnd(9)} ${'Art'.padEnd(13)} Werte`,
    ...entries.map(formatLogEntry),
  ];
  return `${lines.join('\n')}\n`;
}
