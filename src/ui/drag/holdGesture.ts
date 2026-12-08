// The shared hold gesture (Paket r14-gf2, Auftrag runde14-1.0.1 Paket GF2 requirements 1 and 2, decision E4: without a patch of
// Gesture Handler). Natively an element lifts after a hold; until r14-gf2 that was Pan.activateAfterLongPress, whose iOS timer
// fires even after the pan failed in UIKit's arbitration and lifts without an end (N214-3: „dann freest es“; diagnosis
// ziehen-touch). All nine places that lift after a hold build their gesture with liftAfterHold: the board card, the phone card,
// the calendar's block and its create drag, the range axis's edge and band, the column head and the pinboard's card and ring.
//
// holdToDrag(pan, holdMs, site) takes a site's pan with all its callbacks and returns Simultaneous(hold, pan):
//   hold – a LongPress (minDuration = the hold time; UIKit's own timer, which never fires after the recognizer failed) without a
//          movement limit and not cancelled outside the element: when it fires it runs the site's onStart with its event (the
//          lift, as the pan's activation did). Before that it fails beyond HOLD_SLOP and wherever the site refuses the press.
//   pan  – the site's pan with manual activation: it fails beyond HOLD_SLOP before the hold (the scroll takes the press, as before)
//          and is asked to activate at its first move after the hold; from its onStart on it carries the moves and the end with the
//          site's callbacks. Its own onStart no longer lifts (the hold did).
// The release of a lift the pan never took over (held, let go without moving) is the hold's end: the site's onEnd runs with it
// (velocity 0) and the site's onFinalize after it, whichever of the two recognizers finishes first. After a fail or cancel of the
// pan the hold never lifts (core/physics/holdPress holdMayLift). Hold time, haptics (the site's lift), the competition with the
// scroll (the pan blocks it as before) and the short tap (an Exclusive or Race tap waits for both) stay as they were.
//
// The site's onTouchesDown runs once for the press's first finger – whichever recognizer gets it first; the other takes its
// refusal (R14-GF2-B1). For further fingers both run it: at all nine places it only reads, fails the manager or ends a stale lift
// (idempotent, checked in the Nachweis r14-gf2).
//
// The gesture's own net (requirement 1, besides the drag controllers' useLiftNet): a lift of the hold whose site end never comes
// is ended as Gesture Handler ends a cancelled pan – the site's onEnd(false) and onFinalize(false) – when its fingers left and no
// end followed within LIFT_NET.goneGraceMs, when the next press of the element begins, or when the lift was never taken over and
// got no touch event for LIFT_NET.silentMs. A late real end then changes nothing; the pan never activates after it.
//
// Only native: in the web liftAfterHold keeps Gesture Handler's activateAfterLongPress (its web pan activates only from BEGAN –
// a failed one never lifts). Per press one state (bits of core/physics/holdPress) and the points of the press, in mutables of
// this gesture (one gesture per element; worklets capture the single values).
//
// The web pan lifts by the hold's timer only (Nachbesserung r14-ks, R14-KS-B2: a slow swipe that began on an element lifted it and
// dropped it – „Umsortiert“, a block lost its time). Gesture Handler's web pan without its own minDistance keeps the default
// activation distance, which is its fail distance under activateAfterLongPress (DEFAULT_TOUCH_SLOP, 15 px): the pan fails only
// BEYOND 15 px but activates AT 15 px (PanGestureHandler shouldFail `>`, shouldActivate `>=`) – a finger whose move landed exactly
// 15 px from the press (integer touch points: every slow vertical swipe passes 15) activated the pan before the hold, and the
// lift followed. An activation distance out of reach leaves the timer as the only way in; beyond 15 px the pan fails as before and
// the swipe scrolls. A stylus still lifts from 4 px: its sites activate the pan themselves (manager.activate in onTouchesMove).

import { Platform } from 'react-native';
import { Gesture, type ComposedGesture, type GestureTouchEvent, type PanGesture, State } from 'react-native-gesture-handler';
import { makeMutable } from 'react-native-reanimated';
import { isWorkletFunction, scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import {
  failsBeforeHold,
  HOLD_ACTIVATING,
  HOLD_DONE,
  HOLD_END_RAN,
  HOLD_FINAL_RAN,
  HOLD_FINALIZE_WAITS,
  HOLD_GONE,
  HOLD_HELD,
  HOLD_HOLD_DOWN,
  HOLD_LOOK_GONE,
  HOLD_LOOK_SILENT,
  HOLD_PAN_DONE,
  HOLD_PAN_DOWN,
  HOLD_REFUSED,
  HOLD_TAKEN,
  holdLiftOpen,
  holdLookDelay,
  holdMayLift,
  holdNetLook,
  holdReleases,
  panFailsAfterNet,
  panFinalizeWaits,
  panMayActivate,
  partnerHadDown,
} from '@/core/physics/holdPress';
import { NET_CANCEL, NET_REARM } from '@/core/physics/liftNet';

type PanHandlers = PanGesture['handlers'];
type PanStateEvent = Parameters<NonNullable<PanHandlers['onEnd']>>[0];
type TouchPoint = GestureTouchEvent['allTouches'][number];

/**
 * A distance no finger reaches: natively the hold's movement limit once it fired (it ends with the release; before the hold it fails
 * beyond HOLD_SLOP itself), in the web the pan's activation distance (only the hold's timer activates it, R14-KS-B2).
 */
const NO_LIMIT = 1e6;
/** The state the net's end reports to the site (Gesture Handler's cancel). */
const CANCELLED = State.CANCELLED;
/** The press's points in its one mutable: where its first finger went down (window), its last point (window and element). */
const PT_DOWN_X = 0;
const PT_DOWN_Y = 1;
const PT_LAST_X = 2;
const PT_LAST_Y = 3;
const PT_LAST_LX = 4;
const PT_LAST_LY = 5;

/**
 * An element's pan that lifts after `holdMs` of holding: natively the shared hold gesture (holdToDrag), in the web Gesture
 * Handler's activateAfterLongPress with no activation by distance (R14-KS-B2, head comment). Call it last, with every callback of
 * the pan set; `site` names the place (development errors, tests).
 */
export function liftAfterHold(pan: PanGesture, holdMs: number, site: string): PanGesture | ComposedGesture {
  return Platform.OS === 'web' ? pan.minDistance(NO_LIMIT).activateAfterLongPress(holdMs) : holdToDrag(pan, holdMs, site);
}

/**
 * The site's `pan` (all callbacks set) under the shared hold: lifts after `holdMs` of holding, never after the pan failed, and
 * never stays lifted without an end. Returns the composed gesture for the element's GestureDetector.
 */
export function holdToDrag(pan: PanGesture, holdMs: number, site: string): ComposedGesture {
  const own = { ...pan.handlers };
  const siteDown = own.onTouchesDown;
  const siteMove = own.onTouchesMove;
  const siteUp = own.onTouchesUp;
  const siteCancelled = own.onTouchesCancelled;
  const siteStart = own.onStart;
  const siteEnd = own.onEnd;
  const siteFinalize = own.onFinalize;
  // The site's callbacks run inside the hold's worklets on the UI thread, so each must be a worklet (an inline callback of a gesture
  // chain is one: the Worklets plugin makes it so). The worklet guard (npm run check:worklets) cannot resolve them through
  // `handlers` and does not look into optional calls; this check does, whenever a gesture is built in development and Jest.
  if (__DEV__) {
    for (const [name, fn] of [
      ['onTouchesDown', siteDown],
      ['onTouchesMove', siteMove],
      ['onTouchesUp', siteUp],
      ['onTouchesCancelled', siteCancelled],
      ['onStart', siteStart],
      ['onEnd', siteEnd],
      ['onFinalize', siteFinalize],
    ] as const) {
      if (fn !== undefined && !isWorkletFunction(fn)) throw new Error(`holdToDrag(${site}): ${name} of the pan is no worklet`);
    }
  }
  // four mutables per element (a board mounts its cards' gestures as rows come into view): the state, the press (counts up with
  // each new first finger), the touch events of this gesture (for the net) and the press's points (PT_*)
  const state = makeMutable(0);
  const press = makeMutable(0);
  const tick = makeMutable(0);
  const pts = makeMutable([0, 0, 0, 0, 0, 0]);

  /** A touch event of the press: counted for the net; its point is the press's last (for the end the net gives the site). */
  const note = (t: TouchPoint | undefined, down = false) => {
    'worklet';
    tick.value += 1;
    if (!t) return;
    pts.modify((p) => {
      'worklet';
      if (down) {
        p[PT_DOWN_X] = t.absoluteX;
        p[PT_DOWN_Y] = t.absoluteY;
      }
      p[PT_LAST_X] = t.absoluteX;
      p[PT_LAST_Y] = t.absoluteY;
      p[PT_LAST_LX] = t.x;
      p[PT_LAST_LY] = t.y;
      return p;
    }, false);
  };

  /** The net's end of a lift whose site end never came: as Gesture Handler ends a cancelled pan (onEnd(false), onFinalize(false)). */
  const endOpenLift = () => {
    'worklet';
    const s = state.value;
    if (!holdLiftOpen(s)) return;
    state.value = s | HOLD_END_RAN | HOLD_FINAL_RAN;
    const p = pts.value;
    const ev = {
      handlerTag: -1,
      numberOfPointers: 0,
      state: CANCELLED,
      pointerType: 0,
      x: p[PT_LAST_LX],
      y: p[PT_LAST_LY],
      absoluteX: p[PT_LAST_X],
      absoluteY: p[PT_LAST_Y],
      translationX: 0,
      translationY: 0,
      velocityX: 0,
      velocityY: 0,
    } as unknown as PanStateEvent;
    if ((s & HOLD_END_RAN) === 0) siteEnd?.(ev, false);
    siteFinalize?.(ev, false);
  };
  const look = (kind: number, armed: number, seen: number) => {
    'worklet';
    const verdict = holdNetLook(state.value, press.value, armed, kind, tick.value, seen);
    if (verdict === NET_CANCEL) endOpenLift();
    else if (verdict === NET_REARM) scheduleOnRN(arm, kind, armed, tick.value);
  };
  // JS timer of a look (at most two per lift; a look of an earlier press or an ended lift does nothing)
  function arm(kind: number, armed: number, seen: number): void {
    setTimeout(() => scheduleOnUI(look, kind, armed, seen), holdLookDelay(kind));
  }
  /** Every finger of the press left: the end follows at once; if it does not, the net ends the lift after the grace. */
  const gone = () => {
    'worklet';
    const s = state.value;
    if (!holdLiftOpen(s) || (s & HOLD_GONE) !== 0) return;
    state.value = s | HOLD_GONE;
    scheduleOnRN(arm, HOLD_LOOK_GONE, press.value, 0);
  };

  /**
   * The press's first finger reaches recognizer `me`: true when the partner had it already (its refusal stands). Otherwise a new
   * press – a lift of the previous one that never ended ends now (the net), then a fresh state.
   */
  const firstDown = (e: GestureTouchEvent, me: number, other: number): boolean => {
    'worklet';
    const s = state.value;
    if (partnerHadDown(s, me, other)) {
      state.value = s | me;
      return true;
    }
    if (holdLiftOpen(s)) endOpenLift();
    state.value = me;
    press.value += 1;
    note(e.changedTouches.length > 0 ? e.changedTouches[0] : e.allTouches[0], true);
    return false;
  };
  const movedOff = (e: GestureTouchEvent) => {
    'worklet';
    const t = e.allTouches[0];
    const p = pts.value;
    return t !== undefined && failsBeforeHold(state.value, t.absoluteX - p[PT_DOWN_X], t.absoluteY - p[PT_DOWN_Y]);
  };
  const refuse = (first: boolean) => {
    'worklet';
    if (first) state.value |= HOLD_REFUSED;
  };

  pan
    .manualActivation(true)
    .onTouchesDown((e, manager) => {
      'worklet';
      const first = e.numberOfTouches === 1;
      if (first && firstDown(e, HOLD_PAN_DOWN, HOLD_HOLD_DOWN)) {
        if ((state.value & HOLD_REFUSED) !== 0) manager.fail();
        return;
      }
      if (!first) note(e.changedTouches[0]);
      siteDown?.(e, {
        handlerTag: manager.handlerTag,
        begin: () => manager.begin(),
        activate: () => manager.activate(),
        end: () => manager.end(),
        fail: () => {
          refuse(first);
          manager.fail();
        },
      });
    })
    .onTouchesMove((e, manager) => {
      'worklet';
      note(e.allTouches[0]);
      const s = state.value;
      if (panMayActivate(s)) {
        state.value = s | HOLD_ACTIVATING;
        manager.activate();
      } else if (panFailsAfterNet(s) || movedOff(e)) {
        manager.fail();
        return;
      }
      siteMove?.(e, manager);
    })
    .onTouchesUp((e, manager) => {
      'worklet';
      note(e.changedTouches[0]);
      siteUp?.(e, manager);
      if (e.numberOfTouches === 0) gone();
    })
    .onTouchesCancelled((e, manager) => {
      'worklet';
      note(e.changedTouches[0]);
      siteCancelled?.(e, manager);
      gone();
    })
    .onStart(() => {
      'worklet';
      // the pan takes over the moves and the end; the lift came with the hold
      state.value = (state.value | HOLD_TAKEN) & ~HOLD_ACTIVATING;
    })
    .onEnd((e, success) => {
      'worklet';
      const s = state.value;
      // the net ended this lift already: a late end changes nothing
      if ((s & HOLD_END_RAN) !== 0) return;
      state.value = s | HOLD_END_RAN;
      siteEnd?.(e, success);
    })
    .onFinalize((e, success) => {
      'worklet';
      const s = state.value;
      if ((s & HOLD_FINAL_RAN) !== 0) {
        state.value = s | HOLD_PAN_DONE;
        return;
      }
      if (panFinalizeWaits(s)) {
        // held, never taken over, the hold still runs: its end is the release, this finalize follows it
        state.value = s | HOLD_PAN_DONE | HOLD_FINALIZE_WAITS;
        return;
      }
      state.value = s | HOLD_PAN_DONE | HOLD_FINAL_RAN;
      siteFinalize?.(e, success);
    });

  const hold = Gesture.LongPress()
    .minDuration(holdMs)
    .maxDistance(NO_LIMIT)
    .shouldCancelWhenOutside(false)
    .onTouchesDown((e, manager) => {
      'worklet';
      const first = e.numberOfTouches === 1;
      if (first && firstDown(e, HOLD_HOLD_DOWN, HOLD_PAN_DOWN)) {
        if ((state.value & HOLD_REFUSED) !== 0) manager.fail();
        return;
      }
      if (!first) note(e.changedTouches[0]);
      // the site's refusal fails the hold (only `fail` reaches it; the hold is no pan to begin, activate or end)
      siteDown?.(e, {
        handlerTag: manager.handlerTag,
        begin: () => {},
        activate: () => {},
        end: () => {},
        fail: () => {
          refuse(first);
          manager.fail();
        },
      });
    })
    .onTouchesMove((e, manager) => {
      'worklet';
      note(e.allTouches[0]);
      if (movedOff(e)) manager.fail();
    })
    .onTouchesUp((e) => {
      'worklet';
      note(e.changedTouches[0]);
      if (e.numberOfTouches === 0) gone();
    })
    .onTouchesCancelled((e) => {
      'worklet';
      note(e.changedTouches[0]);
      gone();
    })
    .onStart((e) => {
      'worklet';
      const s = state.value;
      if (!holdMayLift(s)) return;
      state.value = s | HOLD_HELD;
      siteStart?.({ ...e, translationX: 0, translationY: 0, velocityX: 0, velocityY: 0 } as unknown as PanStateEvent);
      // the net: a lift the pan never takes over and that gets no touch event ends after the silence
      scheduleOnRN(arm, HOLD_LOOK_SILENT, press.value, tick.value);
    })
    .onFinalize((e, success) => {
      'worklet';
      const s = state.value;
      if (!holdReleases(s)) {
        state.value = s | HOLD_DONE;
        return;
      }
      // the release of a lift the pan never took over: the site's end, then its finalize if the pan finished first
      const waits = (s & HOLD_FINALIZE_WAITS) !== 0;
      state.value = s | HOLD_DONE | HOLD_END_RAN | (waits ? HOLD_FINAL_RAN : 0);
      const ev = { ...e, velocityX: 0, velocityY: 0, translationX: 0, translationY: 0 } as unknown as PanStateEvent;
      siteEnd?.(ev, success);
      if (waits) siteFinalize?.(ev, false);
    });
  // the hold is enabled and runs alongside other gestures as the pan does (a column head's pan rests outside the edit mode, a
  // pinboard card's pan runs alongside the surface's pinch); the pan alone blocks the scroll (it waits in BEGAN until it fails)
  if (pan.config.enabled === false) hold.enabled(false);
  const alongside = (pan.config.simultaneousWith ?? []).filter((g) => typeof g !== 'number') as Parameters<typeof hold.simultaneousWithExternalGesture>;
  if (alongside.length > 0) hold.simultaneousWithExternalGesture(...alongside);

  return Gesture.Simultaneous(hold, pan);
}
