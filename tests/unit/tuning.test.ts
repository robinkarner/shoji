// Dev-Regler im Perf-HUD (Plan §10.2): Bereiche, Klemmen aufs Raster, Stepper, Abweichungen vom Kern-Default und die
// withSpring-Konfiguration der Nachbarn-Feder. Der Dev-Schalter für Testdaten, HUD und Recorder (src/dev/seedSwitch.ts)
// hat eigene Tests: tests/unit/seedSwitch.test.ts.

import { describe, expect, it } from 'vitest';

import { HYSTERESIS_PX, INSERT_DEADZONE_PX } from '../../src/core/physics/hitTest';
import { GESTURE, SPRINGS } from '../../src/core/physics/springs';
import {
  clampTuning,
  clampTuningValue,
  reflowSpringConfig,
  stepTuning,
  TUNING_DEFAULTS,
  TUNING_KEYS,
  TUNING_RANGES,
  tuningDiff,
  type TuningValues,
} from '../../src/dev/tuningRanges';

describe('Tuning-Bereiche (Plan §10.2)', () => {
  it('Defaults kommen aus dem Kern, nicht aus einer Kopie', () => {
    expect(TUNING_DEFAULTS).toEqual({
      holdMs: GESTURE.holdMs,
      hysteresisPx: HYSTERESIS_PX,
      deadzonePx: INSERT_DEADZONE_PX,
      reflowStiffness: SPRINGS.reflow.stiffness,
      reflowDamping: SPRINGS.reflow.damping,
      energyThreshold: SPRINGS.reflow.energyThreshold,
    });
    for (const k of TUNING_KEYS) expect(TUNING_RANGES[k].default).toBe(TUNING_DEFAULTS[k]);
  });

  it('Plan-Grenzen: Haltezeit 200–300 ms, Hysterese 4–12 px', () => {
    expect([TUNING_RANGES.holdMs.min, TUNING_RANGES.holdMs.max]).toEqual([200, 300]);
    expect([TUNING_RANGES.hysteresisPx.min, TUNING_RANGES.hysteresisPx.max]).toEqual([4, 12]);
    expect(TUNING_RANGES.energyThreshold.options).toEqual([1e-5, 1e-4, 1e-3]);
  });

  it('jeder Default liegt im Bereich und auf dem Raster (sonst wöge der Regler schon beim Öffnen um)', () => {
    for (const k of TUNING_KEYS) {
      const r = TUNING_RANGES[k];
      expect(TUNING_DEFAULTS[k], k).toBeGreaterThanOrEqual(r.min);
      expect(TUNING_DEFAULTS[k], k).toBeLessThanOrEqual(r.max);
      expect(clampTuningValue(k, TUNING_DEFAULTS[k], Number.NaN), k).toBe(TUNING_DEFAULTS[k]);
    }
    expect(clampTuning({})).toEqual(TUNING_DEFAULTS);
  });

  it('jede Liste deckt alle Schlüssel ab', () => {
    expect([...TUNING_KEYS].sort()).toEqual(Object.keys(TUNING_DEFAULTS).sort());
    expect(Object.keys(TUNING_RANGES).sort()).toEqual(Object.keys(TUNING_DEFAULTS).sort());
  });
});

describe('clampTuning – klemmen und aufs Raster legen', () => {
  it('Grenzen', () => {
    expect(clampTuning({ holdMs: 100, hysteresisPx: 40, deadzonePx: -3, reflowStiffness: 5000, reflowDamping: 1 })).toMatchObject({
      holdMs: 200,
      hysteresisPx: 12,
      deadzonePx: 0,
      reflowStiffness: 800,
      reflowDamping: 20,
    });
  });
  it('Raster ab min, halbe Schritte runden auf', () => {
    expect(clampTuning({ holdMs: 262 }).holdMs).toBe(250);
    expect(clampTuning({ holdMs: 263 }).holdMs).toBe(275);
    expect(clampTuning({ hysteresisPx: 5 }).hysteresisPx).toBe(6);
    expect(clampTuning({ hysteresisPx: 4.9 }).hysteresisPx).toBe(4);
    expect(clampTuning({ reflowStiffness: 512 }).reflowStiffness).toBe(500);
    expect(clampTuning({ reflowStiffness: 513 }).reflowStiffness).toBe(525);
    expect(clampTuning({ reflowDamping: 38.4 }).reflowDamping).toBe(38);
    expect(clampTuning({ deadzonePx: 3.5 }).deadzonePx).toBe(4);
  });
  it('energyThreshold rastet logarithmisch auf 1e-5 / 1e-4 / 1e-3', () => {
    expect(clampTuning({ energyThreshold: 2e-4 }).energyThreshold).toBe(1e-4);
    expect(clampTuning({ energyThreshold: 5e-4 }).energyThreshold).toBe(1e-3);
    expect(clampTuning({ energyThreshold: 5e-2 }).energyThreshold).toBe(1e-3);
    expect(clampTuning({ energyThreshold: 6e-9 }).energyThreshold).toBe(1e-5); // Reanimated-Default
    expect(clampTuning({ energyThreshold: 0 }).energyThreshold).toBe(1e-5);
    expect(clampTuning({ energyThreshold: -1 }).energyThreshold).toBe(1e-5);
  });
  it('Unsinn behält den Ausgangswert; unbekannte Schlüssel werden ignoriert', () => {
    const base: TuningValues = { ...TUNING_DEFAULTS, holdMs: 275 };
    const out = clampTuning({ holdMs: Number.NaN, hysteresisPx: '10', reflowDamping: Number.POSITIVE_INFINITY, fremd: 3 }, base);
    expect(out).toEqual(base);
    expect('fremd' in out).toBe(false);
  });
  it('nur die genannten Schlüssel ändern sich', () => {
    const base: TuningValues = { ...TUNING_DEFAULTS, holdMs: 300, hysteresisPx: 10 };
    expect(clampTuning({ deadzonePx: 6 }, base)).toEqual({ ...base, deadzonePx: 6 });
  });
  it('liefert eine neue Kopie', () => {
    const out = clampTuning({});
    expect(out).not.toBe(TUNING_DEFAULTS);
  });
});

describe('stepTuning – Stepper im HUD', () => {
  it('Rasterschritt nach oben und unten, an den Grenzen bleibt der Wert', () => {
    expect(stepTuning(TUNING_DEFAULTS, 'holdMs', 1).holdMs).toBe(275);
    expect(stepTuning(TUNING_DEFAULTS, 'holdMs', -1).holdMs).toBe(225);
    expect(stepTuning({ ...TUNING_DEFAULTS, holdMs: 300 }, 'holdMs', 1).holdMs).toBe(300);
    expect(stepTuning({ ...TUNING_DEFAULTS, hysteresisPx: 4 }, 'hysteresisPx', -1).hysteresisPx).toBe(4);
    expect(stepTuning(TUNING_DEFAULTS, 'reflowDamping', 1).reflowDamping).toBe(39);
  });
  it('energyThreshold springt eine Stufe', () => {
    expect(stepTuning(TUNING_DEFAULTS, 'energyThreshold', 1).energyThreshold).toBe(1e-3);
    expect(stepTuning(TUNING_DEFAULTS, 'energyThreshold', -1).energyThreshold).toBe(1e-5);
    expect(stepTuning({ ...TUNING_DEFAULTS, energyThreshold: 1e-3 }, 'energyThreshold', 1).energyThreshold).toBe(1e-3);
  });
  it('andere Werte bleiben unberührt', () => {
    const out = stepTuning(TUNING_DEFAULTS, 'hysteresisPx', 1);
    expect(out).toEqual({ ...TUNING_DEFAULTS, hysteresisPx: 10 });
  });
});

describe('tuningDiff und reflowSpringConfig', () => {
  it('nur Abweichungen vom Kern-Default', () => {
    expect(tuningDiff(TUNING_DEFAULTS)).toEqual({});
    expect(tuningDiff({ ...TUNING_DEFAULTS, holdMs: 200, energyThreshold: 1e-3 })).toEqual({ holdMs: 200, energyThreshold: 1e-3 });
  });
  it('withSpring-Konfiguration mit allen fünf Feldern (CLAUDE.md Regel 3), Masse aus dem Kern', () => {
    expect(reflowSpringConfig(TUNING_DEFAULTS)).toEqual({ ...SPRINGS.reflow, velocity: 0 });
    const c = reflowSpringConfig({ ...TUNING_DEFAULTS, reflowStiffness: 600, reflowDamping: 40, energyThreshold: 1e-3 }, -350);
    expect(c).toEqual({ stiffness: 600, damping: 40, mass: SPRINGS.reflow.mass, velocity: -350, energyThreshold: 1e-3 });
    expect(Object.keys(c).sort()).toEqual(['damping', 'energyThreshold', 'mass', 'stiffness', 'velocity']);
  });
});
