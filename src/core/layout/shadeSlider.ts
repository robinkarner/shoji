// The shade slider of a category (r13-g20, Auftrag runde13-los-m Paket G20, G20-E2; Robin N096 V413 „Regler Stufe 1–10
// (Empfehlung)“, N091 V399 „vorsicht was hier für farbtöne zugelassen werden … gleichzeitg aber dem nutzer flexiblität gewähren“):
// a band of the ten shades of the ladder (G19's categoryShade, left the quietest), led by a narrow field „ohne“ in the tone without a
// category that cannot be chosen. The band is one target: a point on it is a shade (`shadeAtX`, also in the gesture's worklets),
// the keys of a WAI-ARIA slider step it (`shadeKeyStep`), and dots under the fields show where the column's other categories stand
// (`peerShades`). Pure TypeScript, deterministic.

import { LABEL_SHADE } from '../domain/limits';
import type { Id, Label } from '../domain/types';

/**
 * The band's geometry in px (G20-E2: height 28 with the mouse, 44 at the touch – the whole band is the target; Risiken: „10 Felder in
 * 352 px am Touch“). `none` = the narrow field „ohne“ at the left, `gap` = between two fields; per pointer the fields' top and height
 * and the dots' size and top below them.
 */
export const SHADE_SLIDER = {
  none: 12,
  gap: 4,
  mouse: { height: 28, top: 3, cell: 16, dot: 4, dotTop: 22 },
  touch: { height: 44, top: 4, cell: 27, dot: 6, dotTop: 35 },
  /** The chosen field's ring: this far outside the field, this wide (inside the gap, 1 px clear of the neighbour). */
  ringOut: 3,
  ring: 2,
  /** A horizontal move this far (px) starts a drag along the band (activeOffsetX); a vertical one this far lets the page scroll. */
  slideSlop: 6,
  failY: 10,
  /** A press that moves less than this (px) is a click or tap on a field. */
  tapSlop: 10,
} as const;

/** The number of shades (1 … LABEL_SHADE.max). */
const STEPS = LABEL_SHADE.max - LABEL_SHADE.min + 1;

/** Left edge of the first shade's field (after „ohne“ and one gap). */
export function shadeFieldsLeft(): number {
  'worklet';
  return SHADE_SLIDER.none + SHADE_SLIDER.gap;
}

/**
 * The shade at `x` px from the band's left edge, the band `width` px wide: 1–10 over the ten fields (each owns its share of the band
 * including the gap after it; beyond the right edge 10), 0 over the field „ohne“ (not choosable – a tap there chooses nothing, a drag
 * stops at 1). Runs in the gesture's worklets.
 */
export function shadeAtX(x: number, width: number): number {
  'worklet';
  const left = SHADE_SLIDER.none + SHADE_SLIDER.gap;
  if (x < left - SHADE_SLIDER.gap / 2) return 0;
  const span = Math.max(1, width - left);
  const i = Math.floor(((x - left) * STEPS) / span);
  return Math.max(LABEL_SHADE.min, Math.min(LABEL_SHADE.max, LABEL_SHADE.min + i));
}

/** The shade a drag shows at `x`: as shadeAtX, but over „ohne“ the quietest shade (a drag never leaves the ladder). */
export function dragShadeAtX(x: number, width: number): number {
  'worklet';
  return Math.max(LABEL_SHADE.min, shadeAtX(x, width));
}

/**
 * The shade after key `key` on a slider at `value` (WAI-ARIA APG „Slider“: → and ↑ one up, ← and ↓ one down, Pos1 the first, Ende
 * the last); undefined for any other key. At an end the same value comes back (the key is the slider's, nothing changes).
 */
export function shadeKeyStep(key: string, value: number): number | undefined {
  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp':
      return Math.min(LABEL_SHADE.max, value + 1);
    case 'ArrowLeft':
    case 'ArrowDown':
      return Math.max(LABEL_SHADE.min, value - 1);
    case 'Home':
      return LABEL_SHADE.min;
    case 'End':
      return LABEL_SHADE.max;
    default:
      return undefined;
  }
}

/** The text a screen reader says for a shade (G20-E2: „Stufe 6 von 10“). */
export function shadeValueText(shade: number): string {
  return `Stufe ${shade} von ${LABEL_SHADE.max}`;
}

/**
 * The shades the column's other categories stand at (G20-E2: „ein Punkt, wo eine andere Kategorie der Spalte steht“): of `own` (the
 * column's labels) every one but `labelId`, by `shades` (labelShades), each shade once, ascending.
 */
export function peerShades(own: readonly Label[], labelId: Id, shades: ReadonlyMap<Id, number>): number[] {
  const out = new Set<number>();
  for (const l of own) {
    if (l.id === labelId) continue;
    const s = shades.get(l.id);
    if (s !== undefined) out.add(s);
  }
  return [...out].sort((a, b) => a - b);
}
