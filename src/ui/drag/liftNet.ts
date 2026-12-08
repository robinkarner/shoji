// The lift net of a drag controller (Paket r14-gf2, GF2 requirement 1; rules and reasons in src/core/physics/liftNet.ts): a lift
// that gets no end any more is cancelled – after its finger left (grace), at the next press, or after a long silence (touch).
// Each controller calls `lifted` when it lifts, `live` for every event of the lifting card's gesture, `gone` when that gesture's
// finger is up or cancelled, and asks `staleOnPress` at every press; `cancelStale` is its own cancel (a worklet that checks
// ownership itself). Two JS timers at most per lift (the grace and the silence), nothing per frame; the SharedValues are its own.

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { type SharedValue, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { afterGone, afterSilence, LIFT_NET, NET_CANCEL, NET_REARM, staleOnPress } from '@/core/physics/liftNet';

import { isDragActive, PHASE_LIFTED } from './DragContext';

export interface LiftNet {
  /** Worklet: this controller lifted (after `phase` and `owner` are set). */
  lifted: () => void;
  /** Worklet: an event of the lifting card's gesture (a touch moved or went up, an update). */
  live: () => void;
  /** Worklet: the lifting card's gesture reported its finger up or cancelled. */
  gone: () => void;
  /** Worklet: a press arrives – true when the own active lift is stale (its finger left, no end came); the caller cancels it. */
  staleOnPress: () => boolean;
}

type Look = (looked: number, seen: number) => void;
const NO_LOOK: Look = () => {};

/**
 * `phase` of the drag context; `owner` = 1 while this controller owns the drag; `cancelStale` cancels the own drag (a worklet; the
 * controllers name theirs alike, so the worklet guard resolves the name); `silent` = the silence net is on (touch input).
 */
export function useLiftNet(phase: SharedValue<number>, owner: SharedValue<number>, cancelStale: () => void, silent: boolean): LiftNet {
  const serial = useSharedValue(0);
  const goneSerial = useSharedValue(0);
  const tick = useSharedValue(0);

  // JS timers of the looks; all cleared when the controller unmounts
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const set = timers.current;
    return () => {
      for (const t of set) clearTimeout(t);
      set.clear();
    };
  }, []);
  // the looks run on the UI thread; a timer takes the latest one (the cancel changes with the controller's renders)
  const lookGoneRef = useRef<Look>(NO_LOOK);
  const lookSilentRef = useRef<Look>(NO_LOOK);
  const later = useCallback((ms: number, look: { current: Look }, looked: number, seen: number) => {
    const t = setTimeout(() => {
      timers.current.delete(t);
      scheduleOnUI(look.current, looked, seen);
    }, ms);
    timers.current.add(t);
  }, []);
  const armGoneJs = useCallback((looked: number) => later(LIFT_NET.goneGraceMs, lookGoneRef, looked, 0), [later]);
  const armSilentJs = useCallback((looked: number, seen: number) => later(LIFT_NET.silentMs, lookSilentRef, looked, seen), [later]);

  const lookGone = useCallback(
    (looked: number) => {
      'worklet';
      if (afterGone(owner.value === 1 && isDragActive(phase.value), serial.value, goneSerial.value, looked) === NET_CANCEL) cancelStale();
    },
    [owner, phase, serial, goneSerial, cancelStale],
  );
  const lookSilent = useCallback(
    (looked: number, seen: number) => {
      'worklet';
      const verdict = afterSilence(owner.value === 1 && phase.value === PHASE_LIFTED, serial.value, looked, tick.value, seen);
      if (verdict === NET_CANCEL) cancelStale();
      else if (verdict === NET_REARM) scheduleOnRN(armSilentJs, looked, tick.value);
    },
    [owner, phase, serial, tick, cancelStale, armSilentJs],
  );
  useEffect(() => {
    lookGoneRef.current = lookGone;
    lookSilentRef.current = lookSilent;
  }, [lookGone, lookSilent]);

  const lifted = useCallback(() => {
    'worklet';
    const s = serial.value + 1;
    serial.value = s;
    goneSerial.value = 0;
    if (silent) scheduleOnRN(armSilentJs, s, tick.value);
  }, [serial, goneSerial, tick, silent, armSilentJs]);
  const live = useCallback(() => {
    'worklet';
    tick.value += 1;
  }, [tick]);
  const gone = useCallback(() => {
    'worklet';
    const s = serial.value;
    if (s === 0 || goneSerial.value === s || owner.value !== 1 || !isDragActive(phase.value)) return;
    goneSerial.value = s;
    scheduleOnRN(armGoneJs, s);
  }, [serial, goneSerial, owner, phase, armGoneJs]);
  const stale = useCallback(() => {
    'worklet';
    return staleOnPress(owner.value === 1 && isDragActive(phase.value), serial.value, goneSerial.value);
  }, [owner, phase, serial, goneSerial]);

  return useMemo(() => ({ lifted, live, gone, staleOnPress: stale }), [lifted, live, gone, stale]);
}
