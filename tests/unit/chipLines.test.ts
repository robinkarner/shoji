// Sammelrunde Los 1.0.1 (R14-GF8-B6): the lines of the details' wrapping document chips, known before they mount – the placeholder
// before `ready` holds as many, so nothing below the row moves when the chips come.

import { describe, expect, it } from 'vitest';

import { chipLineCount, DOC_CHIP_FRAME, docChipWidth } from '../../src/core/layout/chipLines';
import { textWidth } from '../../src/core/layout/textWidth';

describe('chipLineCount', () => {
  it('chips that fit beside each other take one line; the next that does not fit opens a line', () => {
    expect(chipLineCount([100, 100], 206, 6)).toBe(1);
    expect(chipLineCount([100, 100], 205, 6)).toBe(2);
    expect(chipLineCount([100, 100, 100], 206, 6)).toBe(2);
  });

  it('a chip wider than the row is cut to the row (its title ends in „…“) and takes a line of its own', () => {
    expect(chipLineCount([400, 50], 288, 6)).toBe(2);
    expect(chipLineCount([50, 400, 50], 288, 6)).toBe(3);
  });

  it('half a pixel of slack (the browser lays out in subpixels); no width known or no chips: one line', () => {
    expect(chipLineCount([100, 100.4], 206, 6)).toBe(1);
    expect(chipLineCount([100, 100], 0, 6)).toBe(1);
    expect(chipLineCount([], 288, 6)).toBe(1);
  });
});

describe('docChipWidth', () => {
  it('the frame and the title in its weight; the active chip semibold with its „⋯“', () => {
    const plain = docChipWidth({ title: 'Fotobuch', active: false, more: 18, size: 13 });
    expect(plain).toBeCloseTo(DOC_CHIP_FRAME + textWidth('Fotobuch', 'medium', 13), 6);
    const active = docChipWidth({ title: 'Fotobuch', active: true, more: 18, size: 13 });
    expect(active).toBeCloseTo(DOC_CHIP_FRAME + textWidth('Fotobuch', 'semibold', 13) + 18, 6);
  });

  it('two long titles in the 288-px row of the 320-px panel: two lines (the case of the jump)', () => {
    const titles = ['Reiseplanung Herbst mit allen Unterkünften', 'Packliste für die lange Wanderung im Oktober'];
    const widths = titles.map((title, i) => docChipWidth({ title, active: i === 0, more: 18, size: 13 }));
    expect(chipLineCount(widths, 288, 6)).toBe(2);
  });
});
