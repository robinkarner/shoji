// Feder-Parameter (Plan §5.5, Konzept §7). Einheiten: Sekunden und Pixel, wie Reanimateds withSpring.
// energyThreshold 1e-4 = Amplitudenrest 1 % — mit dem Default 6e-9 liefe die Feder ≈ doppelt so lang.

export interface SpringParams {
  stiffness: number;
  damping: number;
  mass: number;
  energyThreshold: number;
}

const E = 1e-4;

export const SPRINGS = {
  reflow: { stiffness: 500, damping: 38, mass: 1, energyThreshold: E }, // ζ 0,85 ≈ 210 ms
  drop: { stiffness: 380, damping: 30, mass: 1, energyThreshold: E }, // ζ 0,77 ≈ 270 ms
  lift: { stiffness: 600, damping: 49, mass: 1, energyThreshold: E }, // ζ 1,00 ≈ 160 ms
  tilt: { stiffness: 2500, damping: 100, mass: 1, energyThreshold: E }, // ζ 1,00 ≈ 80 ms
  pager: { stiffness: 300, damping: 32, mass: 1, energyThreshold: E }, // ζ 0,92 ≈ 250 ms
  edge: { stiffness: 900, damping: 60, mass: 1, energyThreshold: E }, // ζ 1,00 ≈ 130 ms
  // checkbox fill and tick (r12s/p04: ≤ 160 ms, only opacity/transform); critically damped – an opacity must not overshoot.
  // 99 % of the way after 6.64 / ω₀ ≈ 156 ms (tests/unit/physics.test.ts). settleMs' rough 4 / (ζ·ω₀) = 94 ms understates a
  // critically damped spring (≈ 91 % there), so it is not the figure here. Measured in Chrome: 0.99 opacity 138–141 ms after
  // the first changed frame, 176–191 ms after the click (the first frame waits for the store commit) – README r12s/p04.
  toggle: { stiffness: 1800, damping: 85, mass: 1, energyThreshold: E }, // ζ 1.00, 99 % ≈ 156 ms
  // a card dropped on a delete zone (r12s/p05: „der Geist schrumpft auf die Fläche zu und verblasst“, ≤ 240 ms): position, scale
  // and opacity of the ghost together; critically damped – the opacity must not overshoot. 99 % after 6.64 / ω₀ ≈ 192 ms, so
  // that even counted from pointerup (the first frame comes 22–34 ms later, Chrome ×1) the ghost is gone within 240 ms; the first
  // version 900/60 (≈ 221 ms) measured 239–254 ms from pointerup (README r12s/p05).
  vanish: { stiffness: 1200, damping: 70, mass: 1, energyThreshold: E }, // ζ 1.01, 99 % ≈ 192 ms
  // the pinboard's programmatic camera moves (r12c/p17b requirement 2: fit, zoom menu, keys, goToCard, freeing a card from under
  // the details): critically damped – a camera must not overshoot (the world would swing past and back). 99 % after 6.64 / ω₀ ≈
  // 271 ms; a card under the panel is free (within 24 px of its place) after ≈ 160 ms for a 300-px move, so „spätestens 600 ms
  // nach dem Klick frei“ holds with the 350-ms double-click wait before the move (measured with 400/40: 594–606 ms, too close).
  camera: { stiffness: 600, damping: 49, mass: 1, energyThreshold: E }, // ζ 1.00, 99 % ≈ 271 ms
  // the calendar's tray drawer sliding in and out and the grid stepping aside for the details by whole days (r14-ka2, E15, E16):
  // critically damped – a panel and a grid must not swing past their place (the drawer's edge would bounce over the grid, a day
  // would peek out and back). 99 % after 6.64 / ω₀ ≈ 271 ms, about the details hull's 260 ms glide beside it.
  drawer: { stiffness: 600, damping: 49, mass: 1, energyThreshold: E }, // ζ 1.00, 99 % ≈ 271 ms
} as const satisfies Record<string, SpringParams>;

/**
 * r14-ws (E36, Robin N266 „es soll geil aussehen … Aber es muss halt super schnell sein, weil der User kann auch schnell
 * durchdrücken“): the chosen card's week step on the board – the card, the other cards and rows that make room and the board's
 * scroll move in ONE curve and time, so a card fixed at the edge stays where it is while the board scrolls under it. Not a spring:
 * a step interrupted every 60 ms goes on from where everything stands, and a curve that starts fast (ease-out, no overshoot) never
 * stops at the new press, where a spring from rest would (its start velocity is 0, and the card's velocity cannot travel to the
 * card's new mount in the next row). Quadratic, not cubic: its first frame covers 18.5 % of the way (16.7 ms × slope 2 / 180 ms),
 * within the board's rule against jumps (at most 20 % of a way in one frame, P07N-B1); cubic took 28 %. At rest after exactly
 * WEEK_STEP_MS.
 */
export const WEEK_STEP_MS = 180;

/**
 * Progress of a week step (0 … 1) at `t` (0 … 1 of WEEK_STEP_MS): ease-out quadratic (Reanimated's `Easing.out(Easing.quad)`), held
 * at 0 before the start and at 1 after the end – an animation's first frame can be timed before its start in the web (layoutMotion).
 */
export function weekStepEase(t: number): number {
  'worklet';
  const u = 1 - Math.max(0, Math.min(1, t));
  return 1 - u * u;
}

export const GESTURE = {
  holdMs: 250,
  holdToleranceMobile: 8,
  mouseMinDistance: 4,
  liftScale: 1.03,
  /** Scale the ghost shrinks to when it vanishes into a delete zone (r12s/p05): a card's width then fits well inside the field. */
  vanishScale: 0.4,
  /**
   * Over a delete zone (P05-B2) the ghost shrinks to this scale and fades to deleteHoverOpacity (spring SPRINGS.lift, once on
   * entering and leaving) – „ready to delete“ –
   */
  deleteHoverScale: 0.7,
  deleteHoverOpacity: 0.55,
  /** … and floats this far above the zone, so its bin and „Löschen“ stay in sight (hitTest.deleteHoverLift). */
  deleteHoverGap: 6,
  pagerFlipVelocity: 300, // px/s
  pagerFlipFraction: 0.35,
  /**
   * r13-gk5 (Robin N195 „mit Maus ziehen in die nächste Woche“, SPEZ-N195 §9.1 to §9.3): paging by dragging with the mouse. The
   * date bar and the all-day row take the drag from 8 px sideways (failed after 16 px up or down first), the day body's free area
   * from 12 px sideways while under 8 px up or down; a release pages from this way (or the page's pagerFlipFraction, the smaller)
   * or pagerFlipVelocity. The touch swipe keeps its own numbers (10 / 10, the fraction alone).
   */
  mouseSwipeHeadX: 8,
  mouseSwipeHeadFailY: 16,
  mouseSwipeBodyX: 12,
  mouseSwipeBodyFailY: 8,
  pagerFlipDistanceMouse: 120,
  /** Creating by a drag with the mouse starts from 8 px up or down (before 4; a block still lifts from mouseMinDistance). */
  createMouseDistance: 8,
  /**
   * r14-ka2 (E15, Frage 3 „Hebt man ein Element aus der Schublade, gleitet sie weg“): a chip lifted in the calendar's drawer lets it
   * glide away once it moves this far sideways from where it was pressed (or leaves the drawer) – a drag towards a day, also one
   * under the drawer; up and down within the drawer it sorts there as in the bar (the tray's sorting stays on every device).
   */
  drawerAwayX: 32,
} as const;

/**
 * A tap without a time limit (D4; r14-gf5, Robin N214-2): Gesture Handler needs a maxDuration and fails a tap held longer than it
 * (its default 500 ms – a slow tap did nothing) – one day, under setTimeout's limit of 2^31 ms. Every Tap that no hold competes with
 * takes it (the calendar since r13-kd3, the board's cell and table and the rest of the static guard's list since r14-gf5); where a
 * hold competes (the column head's menu, a lift), the hold's time is the limit, with its reason at the gesture.
 */
export const TAP_ANY_DURATION_MS = 24 * 60 * 60 * 1000;

/**
 * Holding until a menu opens (r14-gf17, GF17 requirement 8; Konsistenz K7: the column heads waited 450 ms, the phone's heads, the
 * library's rows and the undo button RN's 500): one time for every hold that opens a menu – the board's and the phone's column
 * heads, the library's rows, a routine's day, the undo button's history. 450: the board's, a hold that long is no part of a double
 * tap (ColumnHeader). A hold that lifts (useTunedHoldMs) or picks (DOC_CHIP_HOLD_MS) has its own time.
 */
export const MENU_HOLD_MS = 450;

/** Damping ratio ζ = d / (2·√(k·m)); used by springOffsetAt (the reveal spring: reveal.ts via springWithinMs) and settleMs. */
export function dampingRatio(p: SpringParams): number {
  return p.damping / (2 * Math.sqrt(p.stiffness * p.mass));
}

/** Grobe Setzzeit in ms ≈ 4 / (ζ·ω₀), ω₀ = √(k/m). Test oracle, not on the app path. */
export function settleMs(p: SpringParams): number {
  const omega = Math.sqrt(p.stiffness / p.mass);
  return (4 / (dampingRatio(p) * omega)) * 1000;
}

/**
 * Remaining offset of a spring released from rest, as a fraction of its way (1 at the start, 0 at the target), `ms` after its
 * start – the closed form Reanimated 4 uses in withSpring (springUtils: under-damped for ζ < 1, else its critically damped
 * formula), with its stop: once the energy left is at most `energyThreshold` of the start, the value sits on the target.
 * r12s/p07n: the board times the fade of returning cards with it (core/layout/reveal).
 */
export function springOffsetAt(p: SpringParams, ms: number): number {
  const t = Math.max(0, ms) / 1000;
  const omega0 = Math.sqrt(p.stiffness / p.mass);
  const zeta = dampingRatio(p);
  let x: number;
  let v: number;
  if (zeta < 1) {
    const omega1 = omega0 * Math.sqrt(1 - zeta * zeta);
    const env = Math.exp(-zeta * omega0 * t);
    const a = (zeta * omega0) / omega1;
    x = env * (Math.cos(omega1 * t) + a * Math.sin(omega1 * t));
    v = -env * (omega0 * omega0 / omega1) * Math.sin(omega1 * t);
  } else {
    const env = Math.exp(-omega0 * t);
    x = env * (1 + omega0 * t);
    v = -env * omega0 * omega0 * t;
  }
  // Reanimated's stop: energy (½·k·x² + ½·m·v²) against the start energy ½·k
  const energy = (p.stiffness * x * x + p.mass * v * v) / p.stiffness;
  return energy <= p.energyThreshold ? 0 : x;
}

/**
 * First time in ms (1-ms steps) from which a spring released from rest stays within `tolerance` of its target for good (as a
 * fraction of its way: 0.05 = within 5 %), overshoots included; 0 for a tolerance of 1 or more. Capped at `maxMs`.
 */
export function springWithinMs(p: SpringParams, tolerance: number, maxMs = 3000): number {
  if (tolerance >= 1) return 0;
  let lastOut = -1;
  for (let ms = 0; ms <= maxMs; ms++) {
    const x = springOffsetAt(p, ms);
    if (x === 0) break;
    if (Math.abs(x) > tolerance) lastOut = ms;
  }
  return Math.min(maxMs, lastOut + 1);
}
