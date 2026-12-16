// r14-gf12 (Auftrag runde14-1.0.1 Paket GF12 requirement 1): the test profile „voll“ – every limit reached, every row valid, the
// random seed unchanged, `?seed=voll` read and written by the seed switch.

import { describe, expect, it } from 'vitest';

import { columnLabels, LABELS_PER_COLUMN_MAX } from '@/core/domain/labels';
import { LABEL_NAME_MAX_CHARS, TITLE_MAX_CHARS } from '@/core/domain/limits';
import { validateItem, validateLabel, validateRecurrence, validateTimeRanges, validateTimeRangeSet } from '@/core/domain/validate';
import { buildSeed, DEFAULT_SEED } from '@/core/store/seed';
import { buildFullSeed, buildSeedBundle, FULL_CELLS, FULL_ITEM_ID, FULL_LONG_WORD, FULL_ROUTINE_COLUMN, FULL_ROUTINE_LABEL_ID, FULL_SERIES_ID, FULL_TASK_ID, fullSeedWeeks } from '@/core/store/seedVoll';
import { applySeedSwitch, clampSeedParams, exportSeedQuery, formatSeedQuery, parseDevParams } from '@/dev/seedSwitch';

const NOW = Date.UTC(2026, 9, 9, 8);
const WEEK = '2026-W41';
const full = () => buildFullSeed({ currentWeek: WEEK, now: NOW });
const chars = (s: string) => Array.from(s).length;

describe('profile „voll“', () => {
  it('is deterministic', () => {
    expect(JSON.stringify(full())).toBe(JSON.stringify(full()));
  });

  it('has 8 columns, 12 categories on one column (one more on the routine’s) and 7 time ranges with long names', () => {
    const b = full();
    expect(b.columns).toHaveLength(8);
    for (const c of b.columns) expect(chars(c.name)).toBeGreaterThanOrEqual(36);
    for (const c of b.columns) expect(chars(c.name)).toBeLessThanOrEqual(40);
    expect(b.labels).toHaveLength(13);
    expect(columnLabels(b.labels, FULL_CELLS.eight)).toHaveLength(LABELS_PER_COLUMN_MAX);
    expect(columnLabels(b.labels, FULL_ROUTINE_COLUMN).map((l) => l.id)).toEqual([FULL_ROUTINE_LABEL_ID]);
    for (const l of b.labels) expect(validateLabel(l)).toEqual([]);
    expect(Math.max(...b.labels.map((l) => chars(l.name)))).toBe(LABEL_NAME_MAX_CHARS);
    expect(b.timeRanges).toHaveLength(7);
    for (const r of b.timeRanges) expect(chars(r.name)).toBeGreaterThanOrEqual(34);
    for (const r of b.timeRanges) expect(chars(r.name)).toBeLessThanOrEqual(40);
    expect(validateTimeRanges(b.timeRanges)).toEqual([]);
    expect(validateTimeRangeSet(b.timeRanges)).toEqual([]);
    expect(b.columns.filter((c) => c.slotMode === 'stages')).toHaveLength(1);
  });

  it('holds titles of 120 characters with a URL and a word of 78 characters; every item and the routine are valid', () => {
    const b = full();
    expect(chars(FULL_LONG_WORD)).toBe(78);
    expect(FULL_LONG_WORD).not.toMatch(/\s/);
    expect(b.items.some((i) => chars(i.title) === TITLE_MAX_CHARS && /https:\/\/\S+/.test(i.title))).toBe(true);
    expect(b.items.some((i) => i.title.includes(FULL_LONG_WORD))).toBe(true);
    const ctx = { columns: b.columns, timeRanges: b.timeRanges };
    for (const i of b.items) expect({ id: i.id, errors: validateItem(i, { ...ctx, cellItems: b.items.filter((o) => o.week === i.week && o.columnId === i.columnId) }) }).toEqual({ id: i.id, errors: [] });
    expect(new Set(b.items.map((i) => i.id)).size).toBe(b.items.length);
    expect(b.recurrences).toHaveLength(1);
    expect(validateRecurrence(b.recurrences[0], ctx)).toEqual([]);
    expect(chars(b.recurrences[0].title)).toBe(TITLE_MAX_CHARS);
  });

  it('sets every field: the appointment, the task and the routine („Wiederholen“), with documents', () => {
    const b = full();
    const item = b.items.find((i) => i.id === FULL_ITEM_ID)!;
    expect(item).toMatchObject({ kind: 'event', week: WEEK, labelId: expect.any(String), date: expect.any(String), start: expect.any(String), end: expect.any(String) });
    expect(item.note).toContain('\n');
    expect(b.itemDocuments.filter((l) => l.itemId === FULL_ITEM_ID)).toHaveLength(2);
    const task = b.items.find((i) => i.id === FULL_TASK_ID)!;
    expect(task).toMatchObject({ timeRangeId: expect.any(String), durationMin: 45, labelId: expect.any(String), note: expect.any(String) });
    expect(b.itemDocuments.some((l) => l.itemId === FULL_TASK_ID)).toBe(true);
    for (const l of b.itemDocuments) expect(b.documents.some((d) => d.id === l.documentId)).toBe(true);
    const series = b.recurrences[0];
    expect(series).toMatchObject({ id: FULL_SERIES_ID, counts: true, weekdays: [1, 3, 5], note: expect.any(String), start: '06:15', goal: { target: 30 } });
    // R14-GF12-B5: the routine carries a category, one of its own column (a category of another column would show nowhere)
    expect(series.labelId).toBe(FULL_ROUTINE_LABEL_ID);
    expect(columnLabels(b.labels, series.columnId).some((l) => l.id === series.labelId)).toBe(true);
    expect(b.recurrenceDays.length).toBeGreaterThan(0);
    for (const d of b.recurrenceDays) expect(d.id).toBe(`${FULL_SERIES_ID}~${d.key}`);
  });

  it('fills one cell with 8 and one with 30 elements in the current week, every day Monday to Sunday', () => {
    const b = full();
    const inCell = (col: string) => b.items.filter((i) => i.week === WEEK && i.columnId === col);
    expect(inCell(FULL_CELLS.eight)).toHaveLength(8);
    expect(inCell(FULL_CELLS.thirty)).toHaveLength(30);
    const days = new Set(b.items.filter((i) => i.week === WEEK && i.date).map((i) => i.date));
    expect(days.size).toBe(7);
  });

  it('fills KW 52, 53 and 1 at the year’s turn (2026 has 53 ISO weeks), every column', () => {
    expect(fullSeedWeeks(WEEK)).toEqual(['2026-W40', '2026-W41', '2026-W42', '2026-W52', '2026-W53', '2027-W01']);
    const b = full();
    for (const week of ['2026-W52', '2027-W01']) for (const c of b.columns) expect(b.items.some((i) => i.week === week && i.columnId === c.id)).toBe(true);
    // the year's last week: three short elements, so its row stays low under the range over two years
    expect(b.items.filter((i) => i.week === '2026-W53').map((i) => i.title)).toEqual(['Silvester', 'Ausschlafen', 'Neujahrskonzert']);
    // a year with 52 weeks: its last two and KW 1; a week next to the turn is taken once
    expect(fullSeedWeeks('2027-W10')).toEqual(['2027-W09', '2027-W10', '2027-W11', '2027-W51', '2027-W52', '2028-W01']);
    expect(fullSeedWeeks('2026-W53')).toEqual(['2026-W52', '2026-W53', '2027-W01']);
  });

  it('puts long notes, documents and element cards on the pinboard; every card points at a row of the bundle', () => {
    const b = full();
    expect(b.canvasCards.length).toBeGreaterThanOrEqual(8);
    for (const c of b.canvasCards) {
      const target = c.kind === 'item' ? b.items.some((i) => i.id === c.refId) : b.documents.some((d) => d.id === c.refId);
      expect({ card: c.id, target }).toEqual({ card: c.id, target: true });
    }
    expect(b.documents.some((d) => d.kind === 'note' && d.markdown.includes(FULL_LONG_WORD))).toBe(true);
  });

  it('leaves the random seed as it was (buildSeedBundle without a profile is buildSeed)', () => {
    const p = { ...DEFAULT_SEED, currentWeek: WEEK, now: NOW };
    expect(JSON.stringify(buildSeedBundle(p))).toBe(JSON.stringify(buildSeed(p)));
    expect(buildSeed(p).labels).toEqual([]);
    expect(buildSeedBundle({ ...p, profile: 'voll' }).labels).toHaveLength(13);
  });
});

describe('seed switch: ?seed=voll', () => {
  it('reads the profile from the address and writes it back alone', () => {
    const p = parseDevParams('?seed=voll')!.seed!;
    expect(p.profile).toBe('voll');
    expect(formatSeedQuery(p)).toBe('seed=voll');
    expect(parseDevParams('?seed=VOLL&cols=3')!.seed!.profile).toBe('voll');
    expect(formatSeedQuery(parseDevParams('?seed=voll&cols=3&docs=20')!.seed!)).toBe('seed=voll');
  });

  it('keeps the profile through a second clamp and through applySeedSwitch (the boot path clamps twice)', async () => {
    const once = parseDevParams('?seed=voll')!.seed!;
    expect(clampSeedParams(once).profile).toBe('voll');
    const loaded: unknown[] = [];
    const done = await applySeedSwitch(once, async (p) => {
      loaded.push(p);
    });
    expect(done.profile).toBe('voll');
    expect(loaded).toEqual([expect.objectContaining({ profile: 'voll' })]);
  });

  it('keeps every other value without a profile', () => {
    expect(clampSeedParams({ seed: 'abc' })).toEqual({ seed: 42, weeks: 26, cols: 4, perCell: 10 });
    expect(parseDevParams('?seed=7')!.seed!.profile).toBeUndefined();
  });

  it('exports the stored profile as „seed=voll“', () => {
    expect(exportSeedQuery({ seedQuery: 'seed=voll' })).toBe('seed=voll');
    expect(exportSeedQuery({ seedQuery: '?seed=voll' })).toBe('seed=voll');
  });
});
