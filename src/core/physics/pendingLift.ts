// A second lift right after a drop (Paket r13-zh1, ZH1-E2; R13-U8-B5: „Ein zweites Kasterl etwa 0,3 s nach einem Drop hebt nicht“).
//
// A press whose pan activates while the previous drag still lands (its ghost springs into place) or before the board has laid out
// the drop's data (models and geometry of the old layout: a lift there would take the wrong source and jump) used to be refused –
// the card stayed where it was although the finger kept holding it. Now such a press waits: it lifts as soon as the landing is done
// and the data stand, as long as it is held (the controllers keep it as their pending lift and look again whenever the phase or
// the data change). The first card lands undisturbed: nothing of its spring is cut short.

/** The press lifts at once. */
export const LIFT_NOW = 0;
/** The press waits for the landing and the drop's data; it lifts once they stand, if it is still held. */
export const LIFT_WAIT = 1;
/** Another drag is lifted or moved by the hand: this press never lifts (a second finger). */
export const LIFT_NEVER = 2;

export type LiftTiming = typeof LIFT_NOW | typeof LIFT_WAIT | typeof LIFT_NEVER;

/**
 * When a press that activated may lift. `free`: no drag is lifted, moving, landing or springing back (only presses); `active`: a
 * drag is lifted or moving; `commitPending`: a dropped drag's data are committed but not yet laid out; `layoutIsOld`: the layout the
 * controller would lift on is still the one from before that commit (the board: the geometry it wrote itself; the phone: always).
 */
export function liftTiming(free: boolean, active: boolean, commitPending: boolean, layoutIsOld: boolean): LiftTiming {
  'worklet';
  if (active) return LIFT_NEVER;
  if (!free) return LIFT_WAIT;
  return commitPending && layoutIsOld ? LIFT_WAIT : LIFT_NOW;
}
