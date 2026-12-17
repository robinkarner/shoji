// The look of the day plan's timeline (r14-tp3, Auftrag runde14-1.1-tagesplan Paket TP3, TP-E13): its measures and the face of the past.
// - Measures: the time on the left (TIME_W, mono), the rail beside it (RAIL_W) with its marks, the row on the right – the prototype's
//   (Zweig varianten/tagesplan, 5399ce25, DayPlanA2.tsx), the phone's time a little narrower.
// - The past (TP-E13 „Vergangenes mit 60 % Deckkraft …; Schrift dabei mindestens 4,5:1“): the prototype set the whole row to 60 %
//   opacity – the card's title fell to about 3.9:1, its meta line to 2.9:1 in Lite. Here only what is no text fades to 60 % (the
//   rail's marks, the capsule, the card's fills, edges and stripe: mixed 60 % into the day's ground, as 60 % opacity over it would
//   show); the text keeps its colour, the title one step quieter (ink2, as a past appointment's title on the board). The contrasts
//   of every text on every faded fill are checked in tests/unit/dayplanLook.test.ts.

import { mix } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

/** Width of the time column (px), wide and on the phone. */
export const TIME_W = 56;
export const TIME_W_PHONE = 50;
/** Width of the rail's column (px). */
export const RAIL_W = 22;
/** The share of a past row's non-text colours that stays (the rest is the ground): 60 % (TP-E13). */
export const PAST_KEEP = 0.6;

const HEX = /^#[0-9a-f]{6}$/i;

/** A colour of the past: `color` mixed PAST_KEEP into `ground` (a colour that is no plain hex stays as it is). */
export function pastTone(color: string, ground: string): string {
  return HEX.test(color) && HEX.test(ground) ? mix(color, ground, PAST_KEEP) : color;
}

const PAST = new WeakMap<Theme, Theme>();

/** The theme a past row's card draws with (one object per theme, stable for memo). */
export function pastTheme(t: Theme): Theme {
  let p = PAST.get(t);
  if (!p) {
    const g = t.c.ground;
    p = {
      name: t.name,
      c: { ...t.c, ink: t.c.ink2, border: pastTone(t.c.border, g), borderStrong: pastTone(t.c.borderStrong, g) },
      cat: (k) => pastTone(t.cat(k), g),
      catSoft: (k) => pastTone(t.catSoft(k), g),
      catShade: (k, s) => pastTone(t.catShade(k, s), g),
    };
    PAST.set(t, p);
  }
  return p;
}
