// r13-ms1 (MS1-E2, R13-U1-B2 rest): after the writing ends, the caret's paragraph stands where its writing line stood. The editor
// knows the scroll offset that would put it there (`target`); at the top of a pane it can be below 0 – the writing's toolbar
// pushed the text down and no scroll takes that back. Then the read text keeps the push as room above it (`lift`, its top margin),
// and the room shrinks before the scroll moves again. Pure TypeScript, deterministic.

/** Room above the read text and the scroll offset that together put the anchored line at its height. */
export interface AnchorLift {
  /** Room above the read text (px, ≥ 0). */
  lift: number;
  /** Scroll offset (px, ≥ 0). */
  scrollY: number;
}

/**
 * The room and the scroll for `target` – the scroll offset that puts the anchored line at its height, measured with the room
 * `lift` that stands now. Room only as much as the scroll cannot do (below 0); a room that stands shrinks first.
 */
export function anchorLift(target: number, lift: number): AnchorLift {
  const room = Math.max(0, lift);
  const next = Math.max(0, room - target);
  return { lift: next, scrollY: Math.max(0, target + next - room) };
}

/**
 * Once the reader scrolled at least the room's height down, the room goes and the scroll takes it back in the same step: the
 * text does not move. undefined while the room is still (partly) in view.
 */
export function liftScrolledPast(scrollY: number, lift: number): number | undefined {
  if (!(lift > 0) || scrollY < lift) return undefined;
  return scrollY - lift;
}
