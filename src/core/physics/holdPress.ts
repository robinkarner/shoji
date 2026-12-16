// The shared hold gesture's rules (Paket r14-gf2, Auftrag runde14-1.0.1 Paket GF2 requirement 2, decision E4: no patch of the
// gesture library). Natively a card lifts after a hold. Gesture Handler 2.32's Pan.activateAfterLongPress keeps its timer running
// after the pan failed and then lifts without an end (N214-3, diagnosis ziehen-touch). The hold gesture replaces it: a LongPress
// (UIKit's own timer, which never fires after the recognizer failed) lifts, and a Pan with manual activation takes over the moves
// and the end from the first move after the hold. src/ui/drag/holdGesture.ts builds it; these are its decisions, as bits of one
// state per press (the press's first finger begins a new one).

import { LIFT_NET, NET_CANCEL, NET_KEEP, NET_REARM, type NetVerdict } from './liftNet';

/** The hold fired and asked the site to lift (the site's onStart ran with the hold's event). */
export const HOLD_HELD = 1;
/** The pan became active (its onStart came): it owns the moves and the end of the drag. */
export const HOLD_TAKEN = 2;
/** The pan finished (failed, cancelled or ended) – before the hold, that is the press's end: it never lifts afterwards. */
export const HOLD_PAN_DONE = 4;
/** The hold finished (ended, failed or cancelled). */
export const HOLD_DONE = 8;
/** The pan was asked to activate (manager.activate) and its onStart has not come yet. */
export const HOLD_ACTIVATING = 16;
/** The pan finished before the hold while the hold owned the release: its finalize runs after the hold's end. */
export const HOLD_FINALIZE_WAITS = 32;
/** The site's onEnd ran for this press (from the pan, from the hold's release or from the net). */
export const HOLD_END_RAN = 64;
/** The site's onFinalize ran for this press: a lift of it is over, nothing ends it again. */
export const HOLD_FINAL_RAN = 128;
/** Every finger of the press left (up or cancelled): the end follows at once – if it does not, the net ends the lift. */
export const HOLD_GONE = 256;
/** The pan got the press's first finger (its onTouchesDown). */
export const HOLD_PAN_DOWN = 512;
/** The hold got the press's first finger (its onTouchesDown). */
export const HOLD_HOLD_DOWN = 1024;
/** The site refused the press's first finger (its onTouchesDown failed it): the other recognizer fails too. */
export const HOLD_REFUSED = 2048;

/** The net's looks at a lift of the hold (the gesture's own net, besides a controller's useLiftNet). */
export const HOLD_LOOK_GONE = 1;
export const HOLD_LOOK_SILENT = 2;

/**
 * Movement (pt) before the hold that gives the press to the scroll: the pan and the hold fail beyond it. 10 pt as Gesture Handler's
 * activateAfterLongPress on iOS (RNPanHandler.m shouldFailUnderCustomCriteria: „10 units is the default allowable movement for
 * UILongPressGestureRecognizer“) – the competition with the scroll stays as it was.
 */
export const HOLD_SLOP = 10;

/** The finger moved beyond HOLD_SLOP from where it went down. */
export function beyondHoldSlop(dx: number, dy: number): boolean {
  'worklet';
  return dx * dx + dy * dy > HOLD_SLOP * HOLD_SLOP;
}

/**
 * The first finger of a press reaches recognizer `me` (HOLD_PAN_DOWN or HOLD_HOLD_DOWN; `other` the partner): true when the
 * partner already got it – the same press, whose site callback ran once and whose refusal stands; false for a new press (the
 * recognizer had its own first finger before, or neither had one).
 */
export function partnerHadDown(state: number, me: number, other: number): boolean {
  'worklet';
  return (state & me) === 0 && (state & other) !== 0;
}

/** The hold fired: it lifts only while the pan is still in the press – after a fail or cancel of the pan never again. */
export function holdMayLift(state: number): boolean {
  'worklet';
  return (state & (HOLD_PAN_DONE | HOLD_REFUSED)) === 0;
}

/** A move of the pan: after the hold, the pan is asked to activate once (it takes over the moves and the end). */
export function panMayActivate(state: number): boolean {
  'worklet';
  return (state & HOLD_HELD) !== 0 && (state & (HOLD_TAKEN | HOLD_PAN_DONE | HOLD_ACTIVATING | HOLD_END_RAN | HOLD_FINAL_RAN)) === 0;
}

/**
 * A move before the hold beyond HOLD_SLOP: the press belongs to the scroll – pan and hold fail. Only for a press whose first
 * finger this gesture saw (its down point is known).
 */
export function failsBeforeHold(state: number, dx: number, dy: number): boolean {
  'worklet';
  return (state & HOLD_HELD) === 0 && (state & (HOLD_PAN_DOWN | HOLD_HOLD_DOWN)) !== 0 && beyondHoldSlop(dx, dy);
}

/** A move of a lift the net ended before the pan took over: the pan fails (the lift is over, the press goes to no one). */
export function panFailsAfterNet(state: number): boolean {
  'worklet';
  return (state & HOLD_TAKEN) === 0 && (state & HOLD_FINAL_RAN) !== 0;
}

/**
 * The hold ended: when it lifted, the pan never took over and no end ran yet, the hold's end is the release (the site's onEnd
 * runs with it).
 */
export function holdReleases(state: number): boolean {
  'worklet';
  return (state & HOLD_HELD) !== 0 && (state & (HOLD_TAKEN | HOLD_END_RAN)) === 0;
}

/** The pan finished while the hold lifted, the pan never took over and the hold still runs: the pan's finalize waits for it. */
export function panFinalizeWaits(state: number): boolean {
  'worklet';
  return holdReleases(state) && (state & HOLD_DONE) === 0;
}

/** A lift of the hold whose end has not run yet (the site's onFinalize did not come). */
export function holdLiftOpen(state: number): boolean {
  'worklet';
  return (state & HOLD_HELD) !== 0 && (state & HOLD_FINAL_RAN) === 0;
}

/**
 * The gesture's net looks at a lift (`kind` HOLD_LOOK_GONE after LIFT_NET.goneGraceMs, HOLD_LOOK_SILENT after LIFT_NET.silentMs)
 * armed for press `armed`; `press` is the gesture's press now, `tick` counts its touch events, `seen` the count when armed.
 * Another press or an ended lift: nothing. Gone: the fingers left and no end came – cancel. Silent: a lift the pan never took over
 * that got no touch event – cancel; events came – look again.
 */
export function holdNetLook(state: number, press: number, armed: number, kind: number, tick: number, seen: number): NetVerdict {
  'worklet';
  if (press !== armed || !holdLiftOpen(state)) return NET_KEEP;
  if (kind === HOLD_LOOK_GONE) return (state & HOLD_GONE) !== 0 ? NET_CANCEL : NET_KEEP;
  if ((state & HOLD_TAKEN) !== 0) return NET_KEEP;
  return tick === seen ? NET_CANCEL : NET_REARM;
}

/** How long the net waits for a look of `kind` (ms). */
export function holdLookDelay(kind: number): number {
  'worklet';
  return kind === HOLD_LOOK_GONE ? LIFT_NET.goneGraceMs : LIFT_NET.silentMs;
}
