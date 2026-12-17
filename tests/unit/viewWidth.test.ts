// The width of a view beside its element panel (r14-gl1, G-E7): one rule for the web and the app, the measured width only as a check.

// node:fs and node:path for the search below (TypeScript 6 binds @types/node no more by itself, as in boundaries.test.ts)
/// <reference types="node" />

import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { measuredWidthWins, VIEW_WIDTH_TOLERANCE, viewWidthBeside, viewWidthOf } from '@/core/layout/viewWidth';

// r14-gl7 Nachbesserung (R14-GL7-B5, Abnahme KP-7: „Die Suche findet die Rechnung nur in viewWidth.ts“): no other source takes a
// panel's width off a window – `… - panelWidth`, `- inspectorWidth`, `- panel.width`, `- panel.targetWidth` and the like
describe('the one rule: only viewWidth.ts takes the panel off the window', () => {
  const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
  const PANEL_OFF = /-\s*(?:[a-z]+\.)?(?:panel|inspector|side)(?:\.target|Target)?(?:\.w|W)idth\b/g;
  it('the search finds the subtraction in src/core/layout/viewWidth.ts only', () => {
    const hits: string[] = [];
    for (const p of walk(SRC)) {
      if (!['.ts', '.tsx'].includes(extname(p))) continue;
      const rel = relative(SRC, p).split(sep).join('/');
      const text = readFileSync(p, 'utf8');
      for (const m of text.matchAll(PANEL_OFF)) hits.push(`${rel}:${text.slice(0, m.index).split('\n').length} ${m[0]}`);
    }
    expect(hits.filter((h) => !h.startsWith('core/layout/viewWidth.ts:'))).toEqual([]);
    // counter case: the rule itself is found
    expect(hits.some((h) => h.startsWith('core/layout/viewWidth.ts:'))).toBe(true);
  });
});

describe('viewWidthBeside: the window less the safe sides and the panel', () => {
  it('the iPad across with the panel of 384 px: 796 – the width the board lays out for in the commit that opens the panel', () => {
    expect(viewWidthBeside(1180, 0, 0, 384)).toBe(796);
    expect(viewWidthBeside(1180, 0, 0, 0)).toBe(1180);
  });
  it('the safe sides count on both edges', () => {
    expect(viewWidthBeside(1180, 20, 24, 384)).toBe(752);
  });
  // r14-gl7 (KP-7): 1 as the least for every view – the calendar's route and the day plan had 1, the board 0 (one rule now)
  it('never below 1', () => {
    expect(viewWidthBeside(300, 10, 10, 400)).toBe(1);
  });
});

describe('viewWidthOf: the measured width counts only for its own rule and above the tolerance', () => {
  it('without a measurement the rule', () => {
    expect(viewWidthOf(796, null)).toBe(796);
  });
  it('a measurement within a pixel keeps the rule (rounding of the native layout)', () => {
    expect(viewWidthOf(796, { rule: 796, width: 796.5 })).toBe(796);
    expect(viewWidthOf(796, { rule: 796, width: 796 + VIEW_WIDTH_TOLERANCE })).toBe(796);
  });
  it('a measurement more than a pixel off for the same rule counts (split view, Stage Manager)', () => {
    expect(viewWidthOf(796, { rule: 796, width: 700 })).toBe(700);
  });
  it('a measurement of an earlier rule never counts: the panel opened since, its box was laid out for another panel', () => {
    expect(viewWidthOf(796, { rule: 1180, width: 1180 })).toBe(796);
    expect(viewWidthOf(1180, { rule: 796, width: 796 })).toBe(1180);
  });
});

describe('measuredWidthWins', () => {
  it('true only beyond the tolerance', () => {
    expect(measuredWidthWins(796, 797)).toBe(false);
    expect(measuredWidthWins(796, 797.5)).toBe(true);
    expect(measuredWidthWins(796, 794.9)).toBe(true);
  });
});
