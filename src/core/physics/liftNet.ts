// Safety net for a lift without an end (Paket r14-gf2, Auftrag runde14-1.0.1 Paket GF2 requirement 1; Robin N214: „dann freest
// es. Dann kann ich nicht mehr Drag and Drop machen“).
//
// Gesture Handler 2.32 can lift a card natively and never send the end: the timer of Pan.activateAfterLongPress fires after the
// pan has already failed in UIKit's arbitration, sends ACTIVE (onStart lifts), and the failed recognizer gets no further event
// (diagnosis .werkstatt/r16/diagnose/ziehen-touch/BERICHT.md). The phase stayed „lifted“ and every other card was refused. The net
// ends such a lift whatever started it – each controller keeps a serial of its lifts and looks at three signs:
//   gone    – the lifting gesture reported its finger up or cancelled (iOS sends the cancel when it resets the failed recognizer at
//             the end of the touch sequence, RNGestureHandlerPointerTracker reset → cancelPointers), but no end followed within
//             LIFT_NET.goneGraceMs: the lift is cancelled (the ghost springs home).
//   press   – a new press arrives while the lift is active and its finger has gone: the lift is cancelled at once, the press
//             goes on as any press after a cancel (it lifts once the ghost is home, r13-zh1).
//   silent  – touch only: a lift that never moved and got no event of its gesture for LIFT_NET.silentMs is cancelled.
// A real drag is never touched: its finger is down (no „gone“), its events keep it alive, and its end comes with the release.

export const LIFT_NET = {
  /**
   * After the lifting finger left, the gesture's end comes in the same touch dispatch (UIKit: touchesEnded, then the state
   * change; the web: pointerup sends the touch event, then the end). 400 ms leaves room for a busy JS thread between them.
   */
  goneGraceMs: 400,
  /**
   * A lift that never moved and got no event for this long is stale (touch only). A held finger sends move events with every
   * change of its contact; holding a lifted card perfectly still for 8 s is not a drag. With the mouse the net stays off (a lift
   * there needs 4 px of movement first, and a wheel scroll while holding moves nothing of the pointer).
   */
  silentMs: 8000,
} as const;

/** Verdict of a look: nothing to do. */
export const NET_KEEP = 0;
/** Verdict of a look: the lift is stale – cancel it. */
export const NET_CANCEL = 1;
/** Verdict of a look: the lift is alive – look again later. */
export const NET_REARM = 2;

export type NetVerdict = typeof NET_KEEP | typeof NET_CANCEL | typeof NET_REARM;

/**
 * A new press: the controller's own lift `serial` is active (`active`: lifted or moving, owned by this controller) and its finger
 * has gone (`gone` = the serial whose finger left; 0 = none) – then the lift is stale and the press ends it.
 */
export function staleOnPress(active: boolean, serial: number, gone: number): boolean {
  'worklet';
  return active && serial > 0 && gone === serial;
}

/** The look after the grace that followed the finger's leave of lift `looked`: still that lift, still active → cancel. */
export function afterGone(active: boolean, serial: number, gone: number, looked: number): NetVerdict {
  'worklet';
  return active && looked > 0 && serial === looked && gone === looked ? NET_CANCEL : NET_KEEP;
}

/**
 * The look at a lift that has not moved (`lifted`: still lifted, never moved, owned by this controller) after LIFT_NET.silentMs:
 * `tick` counts the events of its gesture, `seen` is the count at the previous look. Another lift or a moved one: nothing; no event
 * since: cancel; events came: look again.
 */
export function afterSilence(lifted: boolean, serial: number, looked: number, tick: number, seen: number): NetVerdict {
  'worklet';
  if (!lifted || looked <= 0 || serial !== looked) return NET_KEEP;
  return tick === seen ? NET_CANCEL : NET_REARM;
}
