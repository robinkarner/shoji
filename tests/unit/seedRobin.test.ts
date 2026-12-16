// Vorbereitung Lauf r27 (Auftrag runde14-1.1-grundlagen „Vor dem Start“ 9; GEMEINSAM „Gebrauch“, „Profile“): the test profile
// „robin“ – Robin's form of data (4 columns, 0 to 3 elements per cell, never the same number in every cell of a week, one empty
// week, the current and the next two weeks filled, some past weeks too), deterministic, every row valid, `?seed=robin` read and
// written by the seed switch.

import { describe, expect, it } from 'vitest';

import { addWeeks, weekDays } from '@/core/domain/isoWeek';
import { validateItem, validateTimeRanges } from '@/core/domain/validate';
import { buildSeed, DEFAULT_SEED } from '@/core/store/seed';
import { buildRobinSeed, ROBIN_EMPTY_WEEK, ROBIN_ITEM_ID, ROBIN_TASK_ID, ROBIN_WEEKS } from '@/core/store/seedRobin';
import { buildSeedBundle } from '@/core/store/seedVoll';
import { clampSeedParams, formatSeedQuery, parseDevParams } from '@/dev/seedSwitch';

const NOW = Date.UTC(2026, 11, 9, 8);
const WEEK = '2026-W50';
const TODAY = '2026-12-09';
const robin = () => buildRobinSeed({ currentWeek: WEEK, now: NOW, today: TODAY });

/** Elements per week offset and column of a bundle. */
function counts(b: ReturnType<typeof robin>, offset: number): number[] {
  const week = addWeeks(WEEK, offset);
  return b.columns.map((c) => b.items.filter((i) => i.week === week && i.columnId === c.id).length);
}

describe('profile „robin“', () => {
  it('is deterministic', () => {
    expect(JSON.stringify(robin())).toBe(JSON.stringify(robin()));
  });

  it('has the four standard columns and the seed’s time ranges', () => {
    const b = robin();
    expect(b.columns.map((c) => c.name)).toEqual(buildSeed({ ...DEFAULT_SEED, currentWeek: WEEK, now: NOW }).columns.map((c) => c.name));
    expect(b.columns).toHaveLength(4);
    expect(validateTimeRanges(b.timeRanges)).toEqual([]);
    expect(b.labels).toEqual([]);
    expect(b.recurrences).toEqual([]);
  });

  it('holds 0 to 3 elements per cell, never the same number in every cell of a filled week (N165)', () => {
    const b = robin();
    for (const [offset] of ROBIN_WEEKS) {
      const c = counts(b, offset);
      for (const n of c) expect(n).toBeGreaterThanOrEqual(0);
      for (const n of c) expect(n).toBeLessThanOrEqual(3);
      if (offset !== ROBIN_EMPTY_WEEK) expect({ offset, c, verschieden: new Set(c).size > 1 }).toEqual({ offset, c, verschieden: true });
    }
    // the table is what the bundle holds
    for (const [offset, table] of ROBIN_WEEKS) expect(counts(b, offset)).toEqual([...table]);
  });

  it('leaves exactly one week between the first and the last filled week entirely empty', () => {
    const b = robin();
    const offsets = ROBIN_WEEKS.map(([o]) => o);
    const filled = offsets.filter((o) => counts(b, o).some((n) => n > 0));
    const empty: number[] = [];
    for (let o = Math.min(...filled); o <= Math.max(...filled); o++) if (counts(b, o).every((n) => n === 0)) empty.push(o);
    expect(empty).toEqual([ROBIN_EMPTY_WEEK]);
    expect(b.items.some((i) => i.week === addWeeks(WEEK, ROBIN_EMPTY_WEEK))).toBe(false);
  });

  it('fills the current week, the next two and at least four weeks in the past; no element outside its week', () => {
    const b = robin();
    for (const o of [0, 1, 2]) expect(counts(b, o).reduce((s, n) => s + n, 0)).toBeGreaterThan(0);
    expect(ROBIN_WEEKS.filter(([o]) => o < 0).filter(([o]) => counts(b, o).some((n) => n > 0)).length).toBeGreaterThanOrEqual(4);
    for (const i of b.items) if (i.date) expect(weekDays(i.week)).toContain(i.date);
  });

  it('puts today’s appointment and task into the current week (the day plan shows them); every item is valid', () => {
    const b = robin();
    expect(b.items.find((i) => i.id === ROBIN_ITEM_ID)).toMatchObject({ kind: 'event', week: WEEK, date: TODAY, start: '10:00', end: '11:00', columnId: 'col-1' });
    expect(b.items.find((i) => i.id === ROBIN_TASK_ID)).toMatchObject({ week: WEEK, date: TODAY, columnId: 'col-3' });
    const ctx = { columns: b.columns, timeRanges: b.timeRanges };
    for (const i of b.items) expect({ id: i.id, errors: validateItem(i, { ...ctx, cellItems: b.items.filter((o) => o.week === i.week && o.columnId === i.columnId) }) }).toEqual({ id: i.id, errors: [] });
    expect(new Set(b.items.map((i) => i.id)).size).toBe(b.items.length);
    // appointments are never done; some tasks of the past are, none of the current week
    expect(b.items.some((i) => i.kind === 'event' && i.doneAt !== undefined)).toBe(false);
    expect(b.items.some((i) => i.doneAt !== undefined && i.week < WEEK)).toBe(true);
    expect(b.items.some((i) => i.doneAt !== undefined && i.week >= WEEK)).toBe(false);
  });

  it('takes the Friday as today when today is missing or outside the current week', () => {
    const friday = weekDays(WEEK)[4];
    expect(buildRobinSeed({ currentWeek: WEEK, now: NOW }).items.find((i) => i.id === ROBIN_ITEM_ID)?.date).toBe(friday);
    expect(buildRobinSeed({ currentWeek: WEEK, now: NOW, today: '2027-01-04' }).items.find((i) => i.id === ROBIN_ITEM_ID)?.date).toBe(friday);
  });

  it('puts a few notes, a document and today’s appointment on the pinboard; every card points at a row of the bundle', () => {
    const b = robin();
    expect(b.canvasCards).toHaveLength(5);
    for (const c of b.canvasCards) {
      const target = c.kind === 'item' ? b.items.some((i) => i.id === c.refId) : b.documents.some((d) => d.id === c.refId);
      expect({ card: c.id, target }).toEqual({ card: c.id, target: true });
    }
  });

  it('is built by buildSeedBundle with profile „robin“; the random seed stays as it was', () => {
    const p = { ...DEFAULT_SEED, currentWeek: WEEK, now: NOW, today: TODAY };
    expect(JSON.stringify(buildSeedBundle({ ...p, profile: 'robin' }))).toBe(JSON.stringify(robin()));
    expect(JSON.stringify(buildSeedBundle(p))).toBe(JSON.stringify(buildSeed(p)));
  });
});

describe('seed switch: ?seed=robin', () => {
  it('reads the profile from the address and writes it back alone', () => {
    const p = parseDevParams('?seed=robin')!.seed!;
    expect(p.profile).toBe('robin');
    expect(formatSeedQuery(p)).toBe('seed=robin');
    expect(formatSeedQuery(parseDevParams('?seed=Robin&cols=3')!.seed!)).toBe('seed=robin');
    expect(clampSeedParams(p).profile).toBe('robin');
  });
});
