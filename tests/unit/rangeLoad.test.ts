// r13-kd7 (Auftrag runde13-los-m Paket KD7 requirement 6; KV-09, KD-E8 A, KD7-E1): how full a time range is on a day
// (core/layout/rangeLoad) – the planned minutes (a clock time by the part in the range, an estimate in its range), the count
// without a duration (items without one, routine days), the line's fill and the text – and the free line below a section's
// blocks the text may take (core/layout/rangeSections sectionFreeHeight): it never asks for room it does not find.

import { describe, expect, it } from 'vitest';

import type { Item } from '../../src/core/domain/types';
import { fittingParts, type LoadItem, loadOf, loadParts, loadSentence, loadShown, partsText, rangeLoads } from '../../src/core/layout/rangeLoad';
import { type RangeSectionMetrics, sectionFit, sectionFreeHeight } from '../../src/core/layout/rangeSections';

const NACHMITTAG = { id: 'tr-n', fromMin: 13 * 60, toMin: 17 * 60 };
const VORMITTAG = { id: 'tr-v', fromMin: 8 * 60, toMin: 12 * 60 };
/** The line's width in a 4-h range at 1440 (a section's inner width, px). */
const LINE_W = 160;

function est(minutes: number | undefined, range = 'tr-n'): LoadItem {
  return { timeRangeId: range, durationMin: minutes };
}
function timed(start: string, end: string): LoadItem {
  return { start, end };
}

describe('rangeLoads – the planned minutes of each section on a day', () => {
  it('150 min in 4 h → „2 h 30 / 4 h“, the line 62.5 % (± 1 px)', () => {
    const [load] = rangeLoads([est(90), est(60)], [NACHMITTAG]);
    expect(load).toMatchObject({ plannedMin: 150, capacityMin: 240, withoutDuration: 0, overMin: 0 });
    expect(Math.abs(load.fill * LINE_W - 0.625 * LINE_W)).toBeLessThanOrEqual(1);
    expect(partsText(loadParts(load))).toBe('2 h 30 / 4 h');
    expect(loadSentence(load)).toBe('2 h 30 von 4 h geplant');
  });
  it('270 min in 4 h → „+30 min“, the line full', () => {
    const [load] = rangeLoads([est(120), est(90), est(60)], [NACHMITTAG]);
    expect(load.fill).toBe(1);
    expect(load.overMin).toBe(30);
    expect(loadParts(load)).toEqual({ amount: '4 h 30 / 4 h', over: '+30 min', without: '' });
    expect(loadSentence(load, true)).toBe('4 h 30 von 4 h geplant, 30 min zu viel');
  });
  it('two items without a duration → „· 2 ohne Dauer“', () => {
    const [load] = rangeLoads([est(60), est(undefined), est(undefined)], [NACHMITTAG]);
    expect(load.withoutDuration).toBe(2);
    expect(loadParts(load).without).toBe('· 2 ohne Dauer');
    expect(partsText(loadParts(load))).toBe('1 h / 4 h · 2 ohne Dauer');
    expect(loadSentence(load, true)).toBe('1 h von 4 h geplant, 2 ohne Dauer');
  });
  it('a clock time counts the part that lies in each range it touches', () => {
    const loads = rangeLoads([timed('11:00', '14:00')], [VORMITTAG, NACHMITTAG]);
    expect(loads.map((l) => l.plannedMin)).toEqual([60, 60]);
    expect(rangeLoads([timed('12:00', '12:30')], [VORMITTAG, NACHMITTAG]).map((l) => l.plannedMin)).toEqual([0, 0]);
  });
  it('a clock time beside an estimate counts once, by its time', () => {
    const [load] = rangeLoads([{ start: '13:00', end: '13:45', durationMin: 120 }], [NACHMITTAG]);
    expect(load.plannedMin).toBe(45);
  });
  it('a routine day (no duration it could carry) counts „ohne Dauer“ without a clock time, with one by its time', () => {
    const routine: Partial<Item> = { timeRangeId: 'tr-n' };
    const [load] = rangeLoads([routine as LoadItem, { start: '14:00', end: '15:00', timeRangeId: undefined }], [NACHMITTAG]);
    expect(load).toMatchObject({ plannedMin: 60, withoutDuration: 1 });
  });
  it('items of other ranges, of the day only (Ganztägig) and of unknown ranges count nowhere', () => {
    const [load] = rangeLoads([est(60, 'tr-v'), { durationMin: 30 }, est(45, 'tr-gone')], [NACHMITTAG]);
    expect(load).toMatchObject({ plannedMin: 0, withoutDuration: 0 });
  });
  it('shows nothing where nothing is planned (a calendar without durations stays as it was)', () => {
    expect(loadShown(rangeLoads([], [NACHMITTAG])[0])).toBe(false);
    expect(loadShown(rangeLoads([est(undefined), est(undefined)], [NACHMITTAG])[0])).toBe(false);
    expect(loadShown(rangeLoads([est(15)], [NACHMITTAG])[0])).toBe(true);
    expect(loadShown(undefined)).toBe(false);
  });
  it('a range of no length is full as soon as anything is planned', () => {
    expect(loadOf(30, 0).fill).toBe(1);
    expect(loadOf(0, 0).fill).toBe(0);
  });
});

describe('fittingParts – the text takes only the room it finds (KD7-E1)', () => {
  const width = (t: string) => t.length * 6;
  const load = loadOf(270, 240, 2);
  it('all where they fit, then without the count, then the excess alone, else none', () => {
    const p = loadParts(load);
    expect(partsText(fittingParts(p, 500, width)!)).toBe('4 h 30 / 4 h +30 min · 2 ohne Dauer');
    expect(partsText(fittingParts(p, 130, width)!)).toBe('4 h 30 / 4 h +30 min');
    expect(partsText(fittingParts(p, 60, width)!)).toBe('+30 min');
    expect(fittingParts(p, 20, width)).toBeNull();
  });
  it('under 100 % the amount is the last part to go', () => {
    const p = loadParts(loadOf(150, 240, 1));
    expect(partsText(fittingParts(p, 80, width)!)).toBe('2 h 30 / 4 h');
    expect(fittingParts(p, 40, width)).toBeNull();
  });
});

describe('sectionFreeHeight – the free line below the blocks (the section never grows)', () => {
  const M: RangeSectionMetrics = { edge: 1, padX: 4, padTop: 6, padBottom: 4, gap: 4, moreLineH: 18, blockH: 26, timeLineH: 16, titleLineH: 16, dockH: 26, dockMinH: 12, maxColumns: 2 };
  it('the inner height less the rows of blocks', () => {
    // 120 px section, inner 110, two blocks of 26 + gap 4 = 56 → 54 free
    expect(sectionFreeHeight([26, 26], 200, 120, M)).toBe(54);
    expect(sectionFreeHeight([], 200, 120, M)).toBe(110);
  });
  it('none where „+ n weitere“ stands', () => {
    const heights = [26, 26, 26, 26];
    expect(sectionFit(heights, 1, 80 - 10, M)).toBeLessThan(4);
    expect(sectionFreeHeight(heights, 200, 80, M)).toBe(0);
  });
});
