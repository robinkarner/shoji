// The frame log of vergangenheit-laderand.spec.ts and its evaluation (Paket r14-gl5, Anf. 1, 2, 7; moved here in the Nacharbeit of
// Los 1.1-WN). Pure TypeScript without Playwright and DOM, so Vitest checks it (tests/unit/laderandProtokoll.test.ts); the browser
// part that writes the log is in the spec (protokollAn).
//
// Nacharbeit 1.1-WN (two cases red only in the whole suite under load, green alone):
// - Touch: under load Chrome hands the busy page two touch moves as one event (coalesced) while the compositor has scrolled them in
//   two frames. A growth frame then moved the rows by one move (30 px) and the page saw the finger go two (60 px) in that frame and
//   none in the three before – the rows had moved the other 30 px three frames earlier (with the CPU ×4 also up to three frames
//   later). Besides each frame's way, the rows' way and the finger's way are now compared over the frames i−m … i+n together (m, n
//   up to 3, as far as scroll and events drift apart): a growth that moves the rows on its own still shows in every window.
// - Mouse wheel with the snap on: when the wheel input stalls for 100 to 140 ms (the test's notches come over CDP; under load the
//   round trip takes that long), the snap ends the run and glides to the nearest week edge – maybe a few px back – until the next
//   notch stops it (src/ui/board/wheelSnap.web.ts, G14-E4). Such a step is the snap's, not a spring back (KP-6): the log notes the
//   snap's phase per frame (`window.__appWheelSnap`, only with the switch on), and a step back while a glide runs counts with the
//   snap (at most 72 px per glide), every other step back stays a finding.

/** One frame: time, the board's scroll top and height, the heads' top, every mounted row's top; the wheel snap's phase. */
export type Frame = {
  t: number;
  st: number;
  sh: number;
  head: number | null;
  rows: { w: string; t: number }[];
  /** The wheel snap glides (its phase at this frame), and how many glides it started so far. */
  gp?: boolean;
  gn?: number;
};

/** A touch event as the page saw it: its time and the first finger's y (null: lifted); `s` – a touchstart. */
export type Finger = { t: number; y: number | null; s?: true };

/**
 * Chrome's touch slop: a swipe's first move scrolls only by what goes beyond it (measured in the suite: the first move of 30 px
 * scrolled the rows by 15 px). A window with a swipe's first move in it may show the rows up to this much behind the finger.
 */
export const TOUCH_SLOP_PX = 15;

/**
 * One step of the log: how far the rows moved on the screen (the row both frames show nearest the top), and whether it grew;
 * `glide` – the number of the wheel snap's glide running in one of both frames. R14-GL5-B3: a growth frame's finger way while a
 * finger was down (`finger`: in this frame and – the compositor scrolls ahead of the page's look – in the three frames before;
 * `window`: of the rows' and the finger's way over the frames i−m … i+n together, m and n = 0 … WINDOW_FRAMES, the closest) and
 * the smallest deviation of both (`off`).
 */
export type Schritt = {
  i: number;
  dt: number;
  grew: boolean;
  week: string;
  glide?: number;
  afterRun?: boolean;
  finger?: number[];
  window?: { m: number; n: number; rows: number; finger: number; slop?: true };
  off?: number;
  around?: number[];
  events?: string[];
};

/** How many frames scroll and touch events may drift apart, either way (the compositor ahead; CPU ×4: behind). */
export const WINDOW_FRAMES = 3;

const round1 = (v: number) => Math.round(v * 10) / 10;

/** The finger's y at page time `t` (its last event before), null when lifted, undefined before the first. */
export function fingerAt(finger: readonly Finger[], t: number): number | null | undefined {
  let y: number | null | undefined;
  for (const f of finger) {
    if (f.t > t) break;
    y = f.y;
  }
  return y;
}

/** The finger's way between two frames (screen px, down > 0), undefined where it was not down at both. */
export function fingerWay(finger: readonly Finger[], from: number, to: number): number | undefined {
  const a = fingerAt(finger, from);
  const b = fingerAt(finger, to);
  return typeof a === 'number' && typeof b === 'number' ? b - a : undefined;
}

/**
 * The frame steps of a log. A row's top moves by the same amount as every other row (they only move with the scroll); scrolling
 * into the past moves them down (dt > 0). A frame in which the window grew (scrollHeight up by more than a row) is marked, and a
 * step while the wheel snap glides carries the glide's number.
 */
export function schritte(log: readonly Frame[]): Schritt[] {
  const out: Schritt[] = [];
  for (let i = 1; i < log.length; i++) {
    const a = log[i - 1];
    const b = log[i];
    const common = b.rows.filter((r) => a.rows.some((x) => x.w === r.w)).sort((x, y) => Math.abs(x.t) - Math.abs(y.t));
    const r = common[0];
    if (!r) continue;
    const before = a.rows.find((x) => x.w === r.w)!;
    const step: Schritt = { i, dt: round1(r.t - before.t), grew: b.sh > a.sh + 40, week: r.w };
    // the glide writes in its own frame callback: its move shows in the frame it ran in or the next one
    if (a.gp || b.gp) step.glide = (b.gp ? b.gn : a.gn) ?? 0;
    out.push(step);
  }
  return out;
}

export type Auswertung = {
  frames: number;
  growths: number;
  heightFrom: number;
  heightTo: number;
  back: Schritt[];
  snapBack: Schritt[];
  largest: number;
  growSteps: Schritt[];
  heads: number[];
};

/**
 * What the log says: growths, steps against the scroll (into the future), the largest step, the heads' tops. `snapFrom` (page time,
 * wheel runs): the last notch's moment – after it the snap may glide back to the nearest week edge within 72 px (G14-E4, never behind
 * the run's start); a step back there is the snap's, not a spring back (with the KW cell's year line, GPV6, rows of other years are
 * 74/80 px and a run of 100-px notches comes to rest past an edge more often). So is a step back while the snap glides within the
 * run (the wheel input stalled long enough to end the run: `glide`).
 */
export function auswerten(log: readonly Frame[], snapFrom = Infinity, finger: readonly Finger[] = []): Auswertung {
  const raw = schritte(log);
  const at = (j: number) => log[Math.max(0, j)]?.t ?? 0;
  const s = raw.map((x, k) => {
    const afterRun = at(x.i) > snapFrom;
    const step: Schritt = afterRun ? { ...x, afterRun } : x;
    if (!x.grew || finger.length === 0) return step;
    // the compositor scrolls ahead of the page's look, under load by up to three frames (a run of six: 30 px in a frame without a
    // touch event in it or the one before, the event one frame earlier) – this frame's way or one of the three before
    const ways = [0, 1, 2, 3].map((n) => fingerWay(finger, at(x.i - 1 - n), at(x.i - n))).filter((v): v is number => v !== undefined);
    if (!ways.length) return step;
    // coalesced touch events (Nacharbeit 1.1-WN): the rows' and the finger's way over the frames i−m … i+n together; with a
    // swipe's first move in the window the rows may be up to the touch slop behind
    let window: Schritt['window'];
    let windowOff = Infinity;
    for (let m = 0; m <= WINDOW_FRAMES; m++) {
      for (let n = 0; n <= WINDOW_FRAMES && x.i + n < log.length; n++) {
        const from = at(x.i - 1 - m);
        const to = at(x.i + n);
        const f = fingerWay(finger, from, to);
        if (f === undefined) continue;
        const rows = raw.filter((r) => r.i >= x.i - m && r.i <= x.i + n).reduce((sum, r) => sum + r.dt, 0);
        const slop = finger.some((e, j) => e.t > from && e.t <= to && finger[j - 1]?.s === true);
        const d = slop ? Math.max(0, f - TOUCH_SLOP_PX - rows, rows - f) : Math.abs(rows - f);
        if (d < windowOff) {
          windowOff = d;
          window = { m, n, rows: round1(rows), finger: round1(f), ...(slop ? { slop: true as const } : {}) };
        }
      }
    }
    const off = Math.min(...ways.map((f) => Math.abs(x.dt - f)), windowOff);
    // the data of a finding: the steps around it and the touch events of its frames (page time, y)
    const around = raw.slice(Math.max(0, k - 3), k + 4).map((r) => r.dt);
    const events = finger.filter((f) => f.t > at(x.i - 3) && f.t <= at(x.i + 1)).map((f) => `${Math.round(f.t - at(x.i))}:${f.y === null ? '–' : Math.round(f.y)}`);
    return { ...step, finger: ways.map(round1), ...(window ? { window } : {}), off: round1(off), around, events };
  });
  return {
    frames: log.length,
    growths: s.filter((x) => x.grew).length,
    heightFrom: log[0]?.sh ?? 0,
    heightTo: log[log.length - 1]?.sh ?? 0,
    back: s.filter((x) => x.dt < -1 && !x.afterRun && x.glide === undefined),
    snapBack: s.filter((x) => x.dt < -1 && (x.afterRun || x.glide !== undefined)),
    largest: s.reduce((m, x) => Math.max(m, Math.abs(x.dt)), 0),
    growSteps: s.filter((x) => x.grew),
    heads: [...new Set(log.map((f) => f.head).filter((h): h is number => h !== null))],
  };
}

/**
 * The snap's way back per glide (px, ≤ 0): the steps after the run's last notch together (as before), each glide within the run
 * on its own – each at most its capture (72 px, WHEEL_SNAP_CAPTURE_PX).
 */
export function snapBackPerGlide(snapBack: readonly Schritt[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const x of snapBack) {
    const key = x.afterRun ? 'nach dem Lauf' : `Gleiten ${x.glide}`;
    out.set(key, round1((out.get(key) ?? 0) + x.dt));
  }
  return out;
}
