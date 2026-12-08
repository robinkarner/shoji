// Gentle snap after the mouse wheel (r13-g14, Robin V395 N088 „man scrollt am pc nämlich immer sehr ungeau und hat aktelle woche
// fast nie in einer linie“, V418 N097 „Knopf und sanftes Einrasten“; Auftrag runde13-gestaltung Paket G14, G14-E2 to E4).
// When a run of wheel events has ended, the board may glide the last few pixels to the nearest week boundary – the top of a week
// flush under the column heads, where "Aktuelle KW" puts it. Pure rules here; the web hook (src/ui/board/wheelSnap.web.ts) decides
// when a run has ended and drives the glide.
//
// Target rule (G14-E3): the nearest boundary within WHEEL_SNAP_CAPTURE_PX and at most WHEEL_SNAP_VIEW_SHARE of the visible height;
// never back to or behind the offset the run started at (one notch away from a flush boundary is never pulled back, and the hand
// always gets further); boundaries beyond the largest offset do not count; two equally near ones: the one in the scroll direction.
// None that near (tall weeks, reading inside a week): the board stays. The end of the range is a rest of its own (r13-g14 decision):
// a run that ran into the end stays there – gliding back up from it would work against a hand that just pushed to the end.

/** Farthest a boundary may lie from the resting offset to be snapped to (px). Less than one notch (100–120 px). */
export const WHEEL_SNAP_CAPTURE_PX = 72;
/** …and at most this share of the visible height of the rows (a short window snaps less far). */
export const WHEEL_SNAP_VIEW_SHARE = 0.25;
/** A run of wheel events has ended after this long without a wheel or scroll event (ms; the browser glides after a notch). */
export const WHEEL_SNAP_IDLE_MS = 140;
/** Glide: base duration plus WHEEL_SNAP_GLIDE_PER_PX_MS per px of distance, at most WHEEL_SNAP_GLIDE_MAX_MS (G14-E4). */
export const WHEEL_SNAP_GLIDE_BASE_MS = 120;
export const WHEEL_SNAP_GLIDE_PER_PX_MS = 1;
export const WHEEL_SNAP_GLIDE_MAX_MS = 200;
/** Closer than this the board counts as flush (px): nothing glides. */
export const WHEEL_SNAP_FLUSH_PX = 0.5;
/**
 * `scrollend` ends a run early only this long after its last wheel event (ms; R13-G14-B1). Where the browser scrolls a notch at
 * once (no smooth scrolling: Chrome headless, possibly a browser with animations off – not verified which), it reports
 * `scrollend` after every notch; taken at once, one run fell apart into one run per notch, and glides started between the notches
 * against the hand. A smooth-scrolled notch glides longer than this, so there `scrollend` still ends the run early; else the idle
 * time (WHEEL_SNAP_IDLE_MS) does.
 */
export const WHEEL_SNAP_SCROLLEND_QUIET_MS = 100;

/**
 * The offset a run began at (Nacharbeit Los 1.0.2-C): the wheel's listener is passive, so where the page is busy the browser may
 * have scrolled the run's first notch before the listener runs – measured in the web suite: the start one notch (120 px) late,
 * in 3 of 6 runs at 6 parallel runs, with it the rule „never back to where the run began“ one notch off. `now` – the offset the
 * listener reads; `seen` – the offset at the node's last scroll event or the app's own last write (null: none known); `deltaPx` –
 * the notch in px (null: lines or pages, unknown in px). Where the offset moved since `seen` in the notch's direction by at most
 * the notch, that move is this notch's: the run began at `seen`; else (no move, the other way, farther – the app's own scroll
 * whose event is still due) at `now`, as before.
 */
export function wheelRunStart(now: number, seen: number | null, deltaPx: number | null): number {
  if (seen === null || deltaPx === null || deltaPx === 0) return now;
  const moved = now - seen;
  if (Math.abs(moved) < WHEEL_SNAP_FLUSH_PX || Math.sign(moved) !== Math.sign(deltaPx)) return now;
  return Math.abs(moved) <= Math.abs(deltaPx) + 1 ? seen : now;
}

/** Whether a `scrollend` `sinceWheelMs` after the run's last wheel event ends the run (G14-E2, R13-G14-B1). */
export function scrollEndEndsRun(sinceWheelMs: number): boolean {
  return sinceWheelMs >= WHEEL_SNAP_SCROLLEND_QUIET_MS;
}

/**
 * The device's choice in Einstellungen › Board, „Mausrad rastet an Wochen ein“ (G14-E5): a key of the repository's flag store –
 * never exported, never synced, no field in Settings (that would lift the sync schema). Absent = on, '0' = off.
 */
export const WHEEL_SNAP_FLAG = 'view.wheelSnap';

/** The stored flag value → on (absent or anything but '0') or off. */
export function wheelSnapFromFlag(raw: string | undefined): boolean {
  return raw !== '0';
}

/** The value to store for on or off. */
export function wheelSnapFlagValue(on: boolean): string {
  return on ? '1' : '0';
}

export interface WheelSnapInput {
  /** Scroll offset where the run of wheel events began (before its first notch). */
  start: number;
  /** Scroll offset where it came to rest. */
  rest: number;
  /** Week boundaries: the resting tops of the rows, in content px (scroll offset that shows the row flush under the heads). */
  rowTops: readonly number[];
  /** Largest scroll offset of the board. */
  maxScroll: number;
  /** Visible height of the rows (below the column heads), px. */
  viewportH: number;
}

/** How far a boundary may lie from the resting offset: WHEEL_SNAP_CAPTURE_PX, at most WHEEL_SNAP_VIEW_SHARE of the view. */
export function wheelSnapCapture(viewportH: number): number {
  return Math.min(WHEEL_SNAP_CAPTURE_PX, WHEEL_SNAP_VIEW_SHARE * Math.max(0, viewportH));
}

/** The offset to glide to after a run of wheel events, or null: the board stays where it came to rest. */
export function wheelSnapTarget({ start, rest, rowTops, maxScroll, viewportH }: WheelSnapInput): number | null {
  const moved = rest - start;
  if (Math.abs(moved) < WHEEL_SNAP_FLUSH_PX) return null;
  const dir = moved > 0 ? 1 : -1;
  const end = Math.max(0, maxScroll);
  // ran into the end of the range: that is where the hand wanted to be
  if (dir > 0 && rest >= end - WHEEL_SNAP_FLUSH_PX) return null;
  const capture = wheelSnapCapture(viewportH);
  if (capture <= 0) return null;
  let best: number | null = null;
  let bestDist = Infinity;
  for (const t of rowTops) {
    if (t < 0 || t > end + WHEEL_SNAP_FLUSH_PX) continue;
    // never back to or behind where the run began
    if (dir > 0 ? t <= start + WHEEL_SNAP_FLUSH_PX : t >= start - WHEEL_SNAP_FLUSH_PX) continue;
    const dist = Math.abs(t - rest);
    if (dist > capture) continue;
    const tie = Math.abs(dist - bestDist) < 1e-6;
    if (dist < bestDist && !tie) {
      best = t;
      bestDist = dist;
    } else if (tie && best !== null && (dir > 0 ? t > best : t < best)) best = t;
  }
  if (best === null) return null;
  const target = Math.min(best, end);
  return Math.abs(target - rest) < WHEEL_SNAP_FLUSH_PX ? null : target;
}

/** Duration of the glide over `distance` px: 120 ms plus 1 ms per px, at most 200 ms (G14-E4). */
export function wheelSnapGlideMs(distance: number): number {
  return Math.min(WHEEL_SNAP_GLIDE_MAX_MS, WHEEL_SNAP_GLIDE_BASE_MS + WHEEL_SNAP_GLIDE_PER_PX_MS * Math.abs(distance));
}

/** A wheel event that may start or continue a snapping run (G14-E1): vertical, without Ctrl (zoom), Shift (sideways), Alt, Meta. */
export function wheelCounts(e: { deltaX: number; deltaY: number; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean; buttons: number }): boolean {
  if (e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return false;
  // a button held: something is being dragged or selected (a card, a column, a document chip, text)
  if (e.buttons !== 0) return false;
  return Math.abs(e.deltaY) > Math.abs(e.deltaX);
}
