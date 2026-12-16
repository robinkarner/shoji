// Auto-Scroll an den Rändern (Plan §5.6, Konzept §7): v = v_max · (Tiefe/Zone)³, Start nach 150 ms.
// r14-gl8 (GPV4, Gebrauchsprobe vorher: the board ran away at the edge – a week passed every ~0.2 s from the first frame): where
// the caller passes the time at the edge, the limit v_max itself rises with it – about 150 px/s at the start, the full v_max not
// before 2 s (edgeRampSpeed). The depth stays a factor. Without a time (side scroll, the library's chip drag) v_max holds at once.

export const AUTO_SCROLL = {
  zoneMouse: 60,
  zoneTouch: 80,
  vmaxMouse: 1200, // px/s
  vmaxTouch: 900,
  startDelayMs: 150,
  /** r14-gl8 (GPV4): the limit when the scrolling starts (px/s, at full depth; times the depth factor below it). */
  startSpeed: 150,
  /** r14-gl8 (GPV4): from the start of the scrolling to the full v_max (ms; eased in, quadratic) – full after 2.65 s at the edge. */
  rampMs: 2500,
} as const;

/**
 * The speed at the edge (px/s, ≥ 0), r14-gl8 (GPV4): `heldMs` since the pointer entered the band (Infinity = no ramp), `depth`
 * px into the band of `zone` px. The limit rises from AUTO_SCROLL.startSpeed when the scrolling starts (startDelayMs) to `vmax`
 * after rampMs, eased in quadratically; the depth multiplies it as before ((depth/zone)³).
 */
export function edgeRampSpeed(heldMs: number, depth: number, zone: number, vmax: number): number {
  'worklet';
  if (!(depth > 0) || !(zone > 0)) return 0;
  const d = Math.min(1, depth / zone);
  const r = heldMs === Infinity ? 1 : Math.min(1, Math.max(0, (heldMs - AUTO_SCROLL.startDelayMs) / AUTO_SCROLL.rampMs));
  const start = Math.min(AUTO_SCROLL.startSpeed, vmax);
  const limit = r >= 1 ? vmax : start + (vmax - start) * r * r;
  return limit * d * d * d;
}

/**
 * Signierte Geschwindigkeit in px/s: negativ = nach oben/links, positiv = nach unten/rechts. `heldMs` (r14-gl8, GPV4): time since
 * the pointer entered the band – the speed ramps up with it (edgeRampSpeed); left out, v_max holds at once (as before).
 */
export function autoScrollVelocity(pos: number, viewStart: number, viewEnd: number, zone: number, vmax: number, heldMs = Infinity): number {
  'worklet';
  const topDepth = viewStart + zone - pos;
  if (topDepth > 0) return -edgeRampSpeed(heldMs, topDepth, zone, vmax);
  const bottomDepth = pos - (viewEnd - zone);
  if (bottomDepth > 0) return edgeRampSpeed(heldMs, bottomDepth, zone, vmax);
  return 0;
}

/** r14-gl8 (GPV4): the time at the edge for edgeRampSpeed – `now` minus the band's entry (autoScrollStep), 0 before the entry. */
export function heldAtEdge(enteredAt: number, now: number): number {
  'worklet';
  return enteredAt < 0 ? 0 : Math.max(0, now - enteredAt);
}

/**
 * Lower end of the view for the auto-scroll band when something fixed covers the bottom of the view (r12s/p05: the phone's
 * „Löschen“ bar while a card is lifted): the band then sits right above it, the bar itself is a drop target. `obstacleTop` in
 * the coordinates of `viewEnd` (local to the view); ≤ 0, NaN or below the view's end = nothing covers it.
 */
export function viewEndAbove(viewEnd: number, obstacleTop: number): number {
  'worklet';
  return obstacleTop > 0 && obstacleTop < viewEnd ? obstacleTop : viewEnd;
}

/**
 * The auto-scroll band moves content under the pointer (r12s/p05, P05-B5): `v` from autoScrollVelocity (or the sideways one) and
 * the scroll offset with its maximum. True only where the band can still scroll that way – at the start or the end of the content
 * nothing moves under the pointer. The board's delete zones do not count while this holds: a zone scrolling under a held pointer
 * filled and emptied every 120–150 ms, the ghost pulsed, and letting go in that moment deleted.
 */
export function scrollsUnderPointer(v: number, offset: number, max: number): boolean {
  'worklet';
  return (v < 0 && offset > 0.5) || (v > 0 && offset < max - 0.5);
}

interface AutoScrollStep {
  enteredAt: number; // Zeitpunkt des Betretens der Zone (ms, Frame-Uhr); -1 = außerhalb
  active: boolean; // in diesem Frame scrollen
}

/**
 * Startverzögerung je Frame: `v` aus autoScrollVelocity, `enteredAt` aus dem Vorframe. Der erste Frame in der Zone
 * merkt sich die Zeit, gescrollt wird erst ab `startDelayMs` danach; Verlassen der Zone (v = 0) setzt zurück.
 */
export function autoScrollStep(enteredAt: number, v: number, now: number, startDelayMs: number): AutoScrollStep {
  'worklet';
  if (v === 0) return { enteredAt: -1, active: false };
  if (enteredAt < 0) return { enteredAt: now, active: false };
  return { enteredAt, active: now - enteredAt >= startDelayMs };
}
