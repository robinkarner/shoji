// The shade slider of a category and the picture „Wie funktionieren Kategorien?“ (r13-g20, Auftrag runde13-los-m Paket G20, G20-E2,
// G20-E4): a point on the band is a shade (1–10 over the ten fields, 0 over „ohne“, a drag never below 1), the slider's keys, the
// spoken value, the dots of the other categories, and the picture's three cards and sentence.

import { describe, expect, it } from 'vitest';

import { LABELS_INTRO_HIDE, LABELS_INTRO_SHOW, labelsIntroCards, labelsIntroText } from '../../src/core/domain/labelsIntro';
import type { Label } from '../../src/core/domain/types';
import { dragShadeAtX, peerShades, SHADE_SLIDER, shadeAtX, shadeFieldsLeft, shadeKeyStep, shadeValueText } from '../../src/core/layout/shadeSlider';

const label = (id: string, name: string, over: Partial<Label> = {}): Label => ({ id, name, icon: 'star', columnId: 'c1', order: 0, createdAt: 1, updatedAt: 1, ...over });

describe('shadeAtX: the band is ten fields after the narrow „ohne“', () => {
  const width = 342;
  const left = shadeFieldsLeft();
  const share = (width - left) / 10;

  it('the middle of each field is its shade, left the quietest', () => {
    for (let s = 1; s <= 10; s++) expect(shadeAtX(left + (s - 0.5) * share, width), `field ${s}`).toBe(s);
  });

  it('the edges: the first pixel of a field is it, beyond the right edge 10', () => {
    expect(shadeAtX(left, width)).toBe(1);
    expect(shadeAtX(left + share, width)).toBe(2);
    expect(shadeAtX(width - 0.5, width)).toBe(10);
    expect(shadeAtX(width + 80, width)).toBe(10);
  });

  it('over „ohne“ nothing (0) – a drag shows the quietest shade there, also left of the band', () => {
    expect(SHADE_SLIDER.none).toBeLessThan(share);
    expect(shadeAtX(SHADE_SLIDER.none / 2, width)).toBe(0);
    expect(shadeAtX(-30, width)).toBe(0);
    expect(dragShadeAtX(SHADE_SLIDER.none / 2, width)).toBe(1);
    expect(dragShadeAtX(-30, width)).toBe(1);
    expect(dragShadeAtX(left + 5.5 * share, width)).toBe(6);
  });

  it('a narrow band (the phone) keeps all ten; an unmeasured band (0) gives a shade, never NaN', () => {
    const narrow = 300;
    const s = (narrow - left) / 10;
    expect(Array.from({ length: 10 }, (_, i) => shadeAtX(left + (i + 0.5) * s, narrow))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(Number.isFinite(dragShadeAtX(40, 0))).toBe(true);
  });

  it('the touch band is 44 px tall, the mouse band 28 (G20-E2); fields and dots lie inside', () => {
    for (const g of [SHADE_SLIDER.mouse, SHADE_SLIDER.touch]) {
      expect(g.top - SHADE_SLIDER.ringOut, 'ring inside the band').toBeGreaterThanOrEqual(0);
      expect(g.dotTop, 'dots below the ring').toBeGreaterThanOrEqual(g.top + g.cell + SHADE_SLIDER.ringOut);
      expect(g.dotTop + g.dot).toBeLessThanOrEqual(g.height);
    }
    expect(SHADE_SLIDER.mouse.height).toBe(28);
    expect(SHADE_SLIDER.touch.height).toBe(44);
    expect(SHADE_SLIDER.ringOut, 'the ring stays in the gap').toBeLessThan(SHADE_SLIDER.gap);
  });
});

describe('shadeKeyStep: the keys of a WAI-ARIA slider', () => {
  it('→ and ↑ one up, ← and ↓ one down, Pos1 1, Ende 10', () => {
    expect(shadeKeyStep('ArrowRight', 6)).toBe(7);
    expect(shadeKeyStep('ArrowUp', 6)).toBe(7);
    expect(shadeKeyStep('ArrowLeft', 6)).toBe(5);
    expect(shadeKeyStep('ArrowDown', 6)).toBe(5);
    expect(shadeKeyStep('Home', 6)).toBe(1);
    expect(shadeKeyStep('End', 6)).toBe(10);
  });

  it('stays at the ends; other keys are not the slider’s', () => {
    expect(shadeKeyStep('ArrowRight', 10)).toBe(10);
    expect(shadeKeyStep('ArrowLeft', 1)).toBe(1);
    for (const key of ['Enter', ' ', 'Tab', 'Escape', 'a', 'PageUp']) expect(shadeKeyStep(key, 5), key).toBeUndefined();
  });

  it('speaks „Stufe 6 von 10“', () => {
    expect(shadeValueText(6)).toBe('Stufe 6 von 10');
  });
});

describe('peerShades: where the column’s other categories stand', () => {
  it('every other label once, ascending; the label itself and unknown ones not', () => {
    const own = [label('a', 'Prüfung'), label('b', 'Abgabe'), label('c', 'Referat'), label('d', 'Lesen'), label('x', 'Neu')];
    const shades = new Map([
      ['a', 7],
      ['b', 5],
      ['c', 9],
      ['d', 5],
    ]);
    expect(peerShades(own, 'a', shades)).toEqual([5, 9]);
    expect(peerShades(own, 'b', shades)).toEqual([5, 7, 9]);
    expect(peerShades([label('a', 'Prüfung')], 'a', shades)).toEqual([]);
  });
});

describe('labelsIntroCards and labelsIntroText: the still picture (G20-E4)', () => {
  it('without categories: one card without, then „Prüfung“ at 5 and „Abgabe“ at 9', () => {
    expect(labelsIntroCards([], new Map())).toEqual([
      { key: 'none', shade: 0 },
      { key: 'fallback-graduation-cap', label: { name: 'Prüfung', icon: 'graduation-cap' }, shade: 5 },
      { key: 'fallback-flag', label: { name: 'Abgabe', icon: 'flag' }, shade: 9 },
    ]);
  });

  it('the column’s first two categories with their shades; a third is not shown', () => {
    const own = [label('a', 'Training', { icon: 'dumbbell' }), label('b', 'Lesen', { icon: 'book-open' }), label('c', 'Einkauf')];
    const cards = labelsIntroCards(own, new Map([['a', 3], ['b', 8], ['c', 1]]));
    expect(cards.map((c) => [c.label?.name ?? 'ohne', c.shade])).toEqual([
      ['ohne', 0],
      ['Training', 3],
      ['Lesen', 8],
    ]);
  });

  it('one category: filled with a fallback whose name the column does not show', () => {
    expect(labelsIntroCards([label('a', 'Sport')], new Map([['a', 7]])).map((c) => c.label?.name ?? 'ohne')).toEqual(['ohne', 'Sport', 'Prüfung']);
    expect(labelsIntroCards([label('a', 'Prüfung')], new Map([['a', 7]])).map((c) => [c.label?.name ?? 'ohne', c.shade])).toEqual([
      ['ohne', 0],
      ['Prüfung', 7],
      ['Abgabe', 9],
    ]);
  });

  it('the sentence names the right click only with a mouse; the link’s words', () => {
    // r14-bg (E31, N237; L-78: before „gibt Kasterl dieser Spalte“)
    expect(labelsIntroText(false)).toBe(
      'Eine Kategorie gibt Elementen dieser Spalte ein Zeichen, einen Namen und einen eigenen Ton der Spaltenfarbe. Wählen kannst du sie in den Details oder per Rechtsklick; den Ton stellst du hier mit dem Regler ein.',
    );
    expect(labelsIntroText(true)).toBe(
      'Eine Kategorie gibt Elementen dieser Spalte ein Zeichen, einen Namen und einen eigenen Ton der Spaltenfarbe. Wählen kannst du sie in den Details; den Ton stellst du hier mit dem Regler ein.',
    );
    expect([LABELS_INTRO_SHOW, LABELS_INTRO_HIDE]).toEqual(['Wie funktionieren Kategorien?', 'Bild ausblenden']);
  });
});
