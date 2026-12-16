// Tuning zur Laufzeit (Plan §10.2 „Tuning-Regler im HUD“, §15 Zeile 3; Befund tuning-regler): ein Modul-SharedValue
// für die Worklets und ein kleiner Abo-Speicher für JS. Bereiche, Raster und Klemmen stehen rein in tuningRanges.ts.
// Die Stepper (TUNING_KEYS, useTuning, stepTuning, setTuning, resetTuning) gehören ins Perf-HUD als einklappbares Feld,
// damit am Gerät ohne Ansichtswechsel getunt wird; die Einstellungen dürfen sie zusätzlich zeigen.
//
// Worklets lesen `tuning.value.…` (Hysterese, Totzone, Reflow-Feder) bei jedem Aufruf – eine Änderung wirkt ab dem
// nächsten Frame. Die Haltezeit steckt dagegen in der Geste (liftAfterHold, r14-gf2): Controller bauen ihre Gesten über
// useTunedHoldMs() neu, sobald sich der Wert ändert. Regler nur zwischen zwei Drags bedienen, sonst entsteht die Geste
// des laufenden Drags neu.

import { useSyncExternalStore } from 'react';
import { makeMutable } from 'react-native-reanimated';

import { clampTuning, reflowSpringConfig, TUNING_DEFAULTS, type TuningValues } from './tuningRanges';

export { stepTuning, TUNING_KEYS, TUNING_RANGES, tuningDiff, type TuningKey, type TuningValues } from './tuningRanges';

/** Aktive Werte für Worklets (UI-Thread); geschrieben nur über setTuning. */
export const tuning = makeMutable<TuningValues>({ ...TUNING_DEFAULTS });

let current: TuningValues = { ...TUNING_DEFAULTS };
const listeners = new Set<(t: TuningValues) => void>();

/** Aktive Werte auf JS (ohne Lesen des SharedValue). */
export function getTuning(): TuningValues {
  return current;
}

/** Teil-Änderung übernehmen: klemmen, ins SharedValue schreiben, Abonnenten benachrichtigen. Liefert die neuen Werte. */
export function setTuning(patch: Partial<TuningValues>): TuningValues {
  const next = clampTuning(patch, current);
  let changed = false;
  for (const k of Object.keys(next) as (keyof TuningValues)[]) if (next[k] !== current[k]) changed = true;
  if (!changed) return current;
  current = next;
  tuning.value = next;
  for (const fn of listeners) fn(next);
  return next;
}

/** Zurück auf die Kern-Defaults (springs.ts, hitTest.ts). */
export function resetTuning(): TuningValues {
  return setTuning({ ...TUNING_DEFAULTS });
}

export function subscribeTuning(fn: (t: TuningValues) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Aktive Werte als React-Zustand (HUD-Regler). */
export function useTuning(): TuningValues {
  return useSyncExternalStore(subscribeTuning, getTuning, getTuning);
}

/** Haltezeit als React-Zustand: in die Abhängigkeiten von makeCardGesture/makeDragGesture aufnehmen. */
export function useTunedHoldMs(): number {
  return useSyncExternalStore(subscribeTuning, holdMsSnapshot, holdMsSnapshot);
}

function holdMsSnapshot(): number {
  return current.holdMs;
}

/** Hysterese in px für Hit-Tests (statt HYSTERESIS_PX). */
export function tunedHysteresis(): number {
  'worklet';
  return tuning.value.hysteresisPx;
}

/** Totzone in px für Einfügeindex und Raster (statt INSERT_DEADZONE_PX). */
export function tunedDeadzone(): number {
  'worklet';
  return tuning.value.deadzonePx;
}

/**
 * Nachbarn-Feder (statt SPRINGS.reflow), mit Startgeschwindigkeit in px/s. An ALLEN Reflow-Stellen einsetzen – Card (x, y)
 * und WeekRow (shift): die Kasterl liegen relativ zur Zeile, mit verschiedenen Federn schwänge das Board beim Tunen nach.
 */
export function tunedReflowSpring(velocity = 0): { stiffness: number; damping: number; mass: number; velocity: number; energyThreshold: number } {
  'worklet';
  return reflowSpringConfig(tuning.value, velocity);
}
