// Auto-Scroll an den Rändern (Plan §5.6, Konzept §7): v = v_max · (Tiefe/Zone)³, Start nach 150 ms.

export const AUTO_SCROLL = {
  zoneMouse: 60,
  zoneTouch: 80,
  vmaxMouse: 1200, // px/s
  vmaxTouch: 900,
  startDelayMs: 150,
} as const;

/** Signierte Geschwindigkeit in px/s: negativ = nach oben/links, positiv = nach unten/rechts. */
export function autoScrollVelocity(pos: number, viewStart: number, viewEnd: number, zone: number, vmax: number): number {
  'worklet';
  const topDepth = viewStart + zone - pos;
  if (topDepth > 0) {
    const t = Math.min(1, topDepth / zone);
    return -vmax * t * t * t;
  }
  const bottomDepth = pos - (viewEnd - zone);
  if (bottomDepth > 0) {
    const t = Math.min(1, bottomDepth / zone);
    return vmax * t * t * t;
  }
  return 0;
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
