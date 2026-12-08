// Neigung und Geschwindigkeitsdeckel (Plan §5.5): Winkel = clamp(vₓ[px/s] · 0,012°, ±4°); Wurf ≤ 2000 px/s.

const TILT_FACTOR = 0.012; // Grad je px/s
const TILT_MAX_DEG = 4;
const VELOCITY_CAP = 2000; // px/s

export function tiltDeg(vxPxPerSec: number): number {
  'worklet';
  const deg = vxPxPerSec * TILT_FACTOR;
  return Math.max(-TILT_MAX_DEG, Math.min(TILT_MAX_DEG, deg));
}

export function clampVelocity(v: number, cap?: number): number {
  'worklet';
  // Kein Modul-Wert als Parameter-Default: der Worklet-Plugin kopiert nur Bezüge aus dem Funktionskörper
  // in den UI-Thread (nativ sonst „Property 'VELOCITY_CAP' doesn't exist“).
  const limit = cap ?? VELOCITY_CAP;
  return Math.max(-limit, Math.min(limit, v));
}
