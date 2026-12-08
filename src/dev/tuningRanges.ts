// Tuning-Regler (Plan §10.2: Haltezeit 200–300 ms, Hysterese 4–12 px, Feder-k/d, energyThreshold; Befund tuning-regler):
// Bereiche, Raster und Klemmen als reines TypeScript (Vitest: tests/unit/tuning.test.ts). Die Defaults kommen aus dem
// Kern (springs.ts, hitTest.ts) und werden hier nie wiederholt; der Laufzeit-Teil mit SharedValue steht in tuning.ts.

import { HYSTERESIS_PX, INSERT_DEADZONE_PX } from '@/core/physics/hitTest';
import { GESTURE, SPRINGS } from '@/core/physics/springs';

export interface TuningValues {
  holdMs: number; // Haltezeit bis zum Lift (Touch)
  hysteresisPx: number; // Austritt aus Zelle/Abschnitt/Tag erst so weit hinter der Grenze
  deadzonePx: number; // Listenindex wechselt so weit hinter der Nachbar-Mitte
  reflowStiffness: number; // Nachbarn-Feder k
  reflowDamping: number; // Nachbarn-Feder d
  energyThreshold: number; // Feder-Ende (Amplitudenrest)
}

export type TuningKey = keyof TuningValues;

export interface TuningRange {
  label: string;
  unit: string;
  min: number;
  max: number;
  /** Rasterweite ab `min`; 0 bei festen Stufen (`options`). */
  step: number;
  /** Feste Stufen (energyThreshold: Zehnerpotenzen), aufsteigend. */
  options?: readonly number[];
  default: number;
}

export const TUNING_KEYS: readonly TuningKey[] = ['holdMs', 'hysteresisPx', 'deadzonePx', 'reflowStiffness', 'reflowDamping', 'energyThreshold'];

export const TUNING_DEFAULTS: Readonly<TuningValues> = {
  holdMs: GESTURE.holdMs,
  hysteresisPx: HYSTERESIS_PX,
  deadzonePx: INSERT_DEADZONE_PX,
  reflowStiffness: SPRINGS.reflow.stiffness,
  reflowDamping: SPRINGS.reflow.damping,
  energyThreshold: SPRINGS.reflow.energyThreshold,
};

export const TUNING_RANGES: Readonly<Record<TuningKey, TuningRange>> = {
  holdMs: { label: 'Haltezeit', unit: 'ms', min: 200, max: 300, step: 25, default: TUNING_DEFAULTS.holdMs },
  hysteresisPx: { label: 'Hysterese', unit: 'px', min: 4, max: 12, step: 2, default: TUNING_DEFAULTS.hysteresisPx },
  deadzonePx: { label: 'Totzone', unit: 'px', min: 0, max: 8, step: 1, default: TUNING_DEFAULTS.deadzonePx },
  reflowStiffness: { label: 'Reflow k', unit: '', min: 300, max: 800, step: 25, default: TUNING_DEFAULTS.reflowStiffness },
  reflowDamping: { label: 'Reflow d', unit: '', min: 20, max: 60, step: 1, default: TUNING_DEFAULTS.reflowDamping },
  energyThreshold: {
    label: 'energyThreshold',
    unit: '',
    min: 1e-5,
    max: 1e-3,
    step: 0,
    options: [1e-5, 1e-4, 1e-3],
    default: TUNING_DEFAULTS.energyThreshold,
  },
};

/** Einen Wert auf seinen Bereich klemmen und aufs Raster legen; Unsinn (NaN, ±∞) → `fallback`. */
export function clampTuningValue(key: TuningKey, value: number, fallback: number): number {
  const r = TUNING_RANGES[key];
  if (!Number.isFinite(value)) return fallback;
  if (r.options && r.options.length > 0) {
    // feste Stufen: nächste im logarithmischen Abstand (1e-4 liegt „zwischen“ 1e-5 und 1e-3)
    const lv = Math.log10(Math.max(value, Number.MIN_VALUE));
    let best = r.options[0];
    for (const o of r.options) if (Math.abs(Math.log10(o) - lv) < Math.abs(Math.log10(best) - lv)) best = o;
    return best;
  }
  const v = Math.min(r.max, Math.max(r.min, value));
  if (!(r.step > 0)) return v;
  const snapped = r.min + Math.round((v - r.min) / r.step) * r.step;
  // Rundungsrest der Gleitkomma-Rechnung entfernen, Raster bleibt innerhalb [min, max]
  return Math.min(r.max, Math.max(r.min, Number(snapped.toFixed(6))));
}

/** Teil-Änderung auf vollständige, gültige Werte abbilden; unbekannte Schlüssel werden ignoriert. */
export function clampTuning(patch: Partial<Record<string, unknown>>, base: Readonly<TuningValues> = TUNING_DEFAULTS): TuningValues {
  const out: TuningValues = { ...base };
  for (const key of TUNING_KEYS) {
    if (!(key in patch)) continue;
    const raw = patch[key];
    out[key] = clampTuningValue(key, typeof raw === 'number' ? raw : Number.NaN, base[key]);
  }
  return out;
}

/** Ein Raster- bzw. Stufenschritt nach oben (dir 1) oder unten (dir −1) – für die Stepper im HUD. */
export function stepTuning(values: Readonly<TuningValues>, key: TuningKey, dir: 1 | -1): TuningValues {
  const r = TUNING_RANGES[key];
  if (r.options && r.options.length > 0) {
    const i = r.options.indexOf(clampTuningValue(key, values[key], r.default));
    const j = Math.min(r.options.length - 1, Math.max(0, i + dir));
    return { ...values, [key]: r.options[j] };
  }
  return clampTuning({ [key]: values[key] + dir * r.step }, values);
}

/** Nur die Werte, die vom Kern-Default abweichen (kompakt für Export-Meta und HUD-Hinweis). */
export function tuningDiff(values: Readonly<TuningValues>): Partial<TuningValues> {
  const out: Partial<TuningValues> = {};
  for (const key of TUNING_KEYS) if (values[key] !== TUNING_DEFAULTS[key]) out[key] = values[key];
  return out;
}

const REFLOW_MASS = SPRINGS.reflow.mass;

/**
 * withSpring-Konfiguration der Nachbarn-Feder aus den Tuning-Werten (CLAUDE.md Regel 3: immer stiffness, damping,
 * mass, velocity, energyThreshold). Worklet; schließt nur über Argumente und die Kern-Masse.
 */
export function reflowSpringConfig(t: Readonly<TuningValues>, velocity = 0): { stiffness: number; damping: number; mass: number; velocity: number; energyThreshold: number } {
  'worklet';
  return { stiffness: t.reflowStiffness, damping: t.reflowDamping, mass: REFLOW_MASS, velocity, energyThreshold: t.energyThreshold };
}
