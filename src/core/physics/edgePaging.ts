// Wochen-Kanten am Handy (Plan §5.6, §6.3): Verweilen 350 ms → Seite blättert. r14-gf3 (Auftrag runde14-1.0.1 Paket GF3
// requirement 2; Robin N215-2 „man bekommt es nicht hin, das in die nächste oder in die letzte Kalenderwoche zu schieben“): one
// flip per visit of the edge – the next only after the pointer left it (before: the countdown restarted after each flip, and a
// finger that waited to see the new week landed two or three weeks on). The calendar's day and week edges share the rule.

export const EDGE = {
  dwellMs: 350,
  restWidth: 20,
  activeWidth: 44,
  restOpacity: 0.3,
  // Sperre nach einem Blättern = Setzzeit der Pager-Feder (§5.5): wer die Kante verlässt und sofort wieder betritt, blättert
  // frühestens nach dem Verweilen und nach der Feder. ≤ dwellMs, damit das Verweilen allein den Takt bestimmt.
  flipLockMs: 250,
} as const;

/**
 * r14-gf3: the entry time of an edge that has flipped and is still under the pointer – spent until the pointer leaves it (or goes to
 * the other side); it never counts down. Not -1 (no edge), which counts as a fresh entry.
 */
export const EDGE_SPENT = -2;

/** Fortschritt 0..1 seit Betreten der Kante; -1 = nicht an einer Kante. */
export function edgeProgress(enteredAt: number, now: number, dwellMs: number): number {
  'worklet';
  if (enteredAt < 0) return -1;
  return Math.min(1, Math.max(0, (now - enteredAt) / dwellMs));
}

/** Welche Kante liegt unter x? 'left' | 'right' | null. */
export function edgeAt(x: number, viewportWidth: number, edgeWidth: number): 'left' | 'right' | null {
  'worklet';
  if (x <= edgeWidth) return 'left';
  if (x >= viewportWidth - edgeWidth) return 'right';
  return null;
}

/** Kante als Zahl für SharedValues: -1 links · 0 keine · 1 rechts. */
export type EdgeSide = -1 | 0 | 1;

/** Arming of a drag's edge countdown: armed, or the reference point a push towards the edge is measured from (r13-k5). */
export interface EdgeArm {
  armed: boolean;
  refX: number;
  refY: number;
}

/**
 * One frame of arming a drag's edge countdown (r13-k5, R13-K5-D1, R13-K5-B1). Lifted outside the edge zones it counts at once
 * (`side` 0 arms). Lifted inside one – the phone card's 44-px grip reaches into the right zone – it counts once the pointer
 * leaves the zone or pushes sideways towards that screen edge: `tolerance` px deeper than the reference point and at least as
 * far as it moved along the edge (at most 45° off the horizontal). The reference starts where the lifting press went down (the
 * press, not the pan's activation, which may come only after some movement) and moves to the pointer whenever the pointer has
 * gone `tolerance` px another way – along the edge or back from it. So a finger resting where it lifted never flips (Plan §13:
 * lifted in the zone and held, nothing flips), nor does a vertical drag whose thumb drifts towards the edge (12–20 px over
 * 260 px), while a push to the edge does – straight away or after sorting up or down. `side` is the zone under the pointer now
 * (0 = none); `x`/`y` the pointer now, in the frame of `refX`/`refY`.
 *
 * The screen ends the push (R13-K5-B4): `minX`/`maxX` are the outermost pointer positions it allows (0 and the window width
 * − 1). Where the reference leaves less than `tolerance` px to that edge – the calendar's grip reaches x 384 of 390, and a thumb
 * drifts towards the edge while sorting – the push needs only the room that is left, but at least half the tolerance. The
 * reference itself still follows the finger, so a drift alone (well under 45°) never arms, and neither does jitter under half
 * the tolerance; a reference closer to the screen edge than that arms only by leaving the zone or after stepping back.
 */
export function edgeArmStep(arm: EdgeArm, side: EdgeSide, x: number, y: number, tolerance: number, minX: number, maxX: number): EdgeArm {
  'worklet';
  if (arm.armed) return arm;
  if (side === 0) return { armed: true, refX: arm.refX, refY: arm.refY };
  const deeper = side * (x - arm.refX);
  const along = Math.abs(y - arm.refY);
  const room = side === 1 ? maxX - arm.refX : arm.refX - minX;
  const need = Math.max(tolerance / 2, Math.min(tolerance, room));
  if (deeper >= need && deeper >= along) return { armed: true, refX: arm.refX, refY: arm.refY };
  if (along >= tolerance || deeper <= -tolerance) return { armed: false, refX: x, refY: y };
  return arm;
}

/** One frame of a visit's passage (edgePassStep): the reference x and whether the visit's countdown starts anew. */
export interface EdgePass {
  refX: number;
  restart: boolean;
}

/**
 * Passing a zone towards the grid is no dwelling (Nachbesserung r14-ks, R14-KS-B3). In the calendar's day view at the iPad the
 * tray stands beside the grid on the left: a chip drawn from it into a day crosses the left zone (the time axis and the day's first
 * 32 px, 92 px wide) – at a careful pace in more than EDGE.dwellMs, and the calendar paged to the day before under the moving
 * finger (the landing place then lay in that day). One frame, after arming (edgeArmStep): while the pointer is in a zone (`side`
 * ≠ 0), `refX` is the outermost point it reached there – towards that zone's screen edge; once the pointer lies `tolerance` px
 * further in (away from the edge), the visit begins anew (`restart`: its countdown starts from now) and the reference moves to the
 * pointer. Resting in the zone, pushing towards the edge or sorting up and down there keeps the countdown, as does jitter under
 * the tolerance; outside every zone the reference is the pointer (a zone entered from beyond its outer side – over the tray – is
 * measured from where the pointer came from).
 */
export function edgePassStep(side: EdgeSide, x: number, refX: number, tolerance: number): EdgePass {
  'worklet';
  if (side === 0) return { refX: x, restart: false };
  const outward = side * (x - refX);
  if (outward > 0) return { refX: x, restart: false };
  if (-outward >= tolerance) return { refX: x, restart: true };
  return { refX, restart: false };
}

export function edgeSideAt(x: number, viewportWidth: number, edgeWidth: number): EdgeSide {
  'worklet';
  const side = edgeAt(x, viewportWidth, edgeWidth);
  return side === 'left' ? -1 : side === 'right' ? 1 : 0;
}

export interface EdgeState {
  side: EdgeSide;
  enteredAt: number; // Betreten der Kante (ms, Frame-Uhr); -1 = an keiner Kante; EDGE_SPENT = an dieser Kante schon geblättert
  lockUntil: number; // bis hier kein weiteres Blättern
}

interface EdgeStep {
  state: EdgeState;
  progress: number; // 0..1 für den Kanten-Indikator
  flip: EdgeSide; // ≠ 0: in diesem Frame eine Seite in diese Richtung blättern
}

/**
 * Countdown je Frame (Plan §5.6): Kante betreten → progress 0 → 1 in `dwellMs`; bei 1 blättern, sofern die Sperre
 * abgelaufen ist. r14-gf3 (N215-2): one flip per visit – after it the edge is spent (EDGE_SPENT, progress 0) while the pointer
 * stays; leaving it or going to the other side starts a new visit. Verlassen oder Seitenwechsel → 0.
 */
export function edgeStep(state: EdgeState, side: EdgeSide, now: number, dwellMs: number, lockMs: number): EdgeStep {
  'worklet';
  const spent = state.enteredAt === EDGE_SPENT;
  if (side !== state.side || (side !== 0 && state.enteredAt < 0 && !spent)) {
    return { state: { side, enteredAt: side === 0 ? -1 : now, lockUntil: state.lockUntil }, progress: 0, flip: 0 };
  }
  if (side === 0 || spent) return { state, progress: 0, flip: 0 };
  const p = edgeProgress(state.enteredAt, now, dwellMs);
  if (p >= 1 && now >= state.lockUntil) {
    return { state: { side, enteredAt: EDGE_SPENT, lockUntil: now + lockMs }, progress: 0, flip: side };
  }
  return { state, progress: p, flip: 0 };
}
