// r14-tp3 (Auftrag runde14-1.1-tagesplan Paket TP3, TP-E13 „Vergangenes mit 60 % Deckkraft …; Schrift dabei mindestens 4,5:1“): the
// day plan's past fades only what is no text (src/ui/dayplan/dayLook.ts) – every text of a past card (title and meta line in ink2) on
// every faded card fill of both themes, and the timeline's own texts, keep 4.5:1. Also shown: the prototype's way (the whole row at
// 60 % opacity) would not.

import { describe, expect, it, vi } from 'vitest';

import type { CategoryColorKey } from '../../src/core/domain/types';
import { PAST_KEEP, pastTone } from '../../src/ui/dayplan/dayLook';
import { CATEGORY, categoryShade, contrast, mix, PALETTES, SHADE_STEPS, type ThemeName } from '../../src/ui/theme/tokens';

vi.mock('react-native', () => ({
  Platform: { OS: 'web', select: (o: Record<string, unknown>) => o.web ?? o.default },
}));

const THEMES: ThemeName[] = ['deep', 'lite'];
const KEYS = Object.keys(CATEGORY) as CategoryColorKey[];
const TEXT = 4.5;

describe('the past of the day plan keeps its text readable', () => {
  it('ink2 (a past card’s title and meta line) on every faded fill ≥ 4.5:1', () => {
    for (const t of THEMES) {
      const p = PALETTES[t];
      for (const k of KEYS) {
        for (let s = 0; s <= SHADE_STEPS; s++) {
          const fill = pastTone(categoryShade(k, t, s), p.ground);
          expect(contrast(p.ink2, fill), `${t} ${k} Stufe ${s}`).toBeGreaterThanOrEqual(TEXT);
        }
      }
    }
  });

  it('the timeline’s texts on the day’s ground: times and free time in ink2, the now time in ink, the list on the lane', () => {
    for (const t of THEMES) {
      const p = PALETTES[t];
      expect(contrast(p.ink2, p.ground), `${t} ink2/ground`).toBeGreaterThanOrEqual(TEXT);
      expect(contrast(p.ink, p.ground), `${t} ink/ground`).toBeGreaterThanOrEqual(TEXT);
      expect(contrast(p.ink2, p.lane), `${t} ink2/lane`).toBeGreaterThanOrEqual(TEXT);
      expect(contrast(p.bad, p.ground), `${t} bad/ground`).toBeGreaterThanOrEqual(TEXT);
    }
  });

  it('the prototype’s 60 % opacity over the ground would lower the meta line of Lite below 4.5:1 (why only non-text fades)', () => {
    const p = PALETTES.lite;
    const fill = pastTone(categoryShade('blue', 'lite', 0), p.ground);
    const faded = mix(p.ink2, fill, PAST_KEEP);
    expect(contrast(faded, fill)).toBeLessThan(TEXT);
  });

  it('a colour that is no plain hex stays as it is', () => {
    expect(pastTone('rgba(0,0,0,0.3)', '#000000')).toBe('rgba(0,0,0,0.3)');
  });
});
