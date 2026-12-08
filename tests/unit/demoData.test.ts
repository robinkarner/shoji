// The demo data set and its core (r13-ad1, Auftrag runde13-los-m Paket AD1 requirement 1 and „Abnahme in Zahlen“): the file
// public/werbung/daten.json parses as a JSON backup v1, every picture lies there once under its content hash; moved to 16 days
// (two whole weeks, 2026-12-31 in ISO week 53, 2027-01-04) it stays valid, without open references, with every date, week and
// derived id moved, no time stamp after now, no check and nothing done from today on, and „Heute“ holds 1 to 4 cards; each
// guide value of AD-E9 is counted once. demoPlan (AD-E7) and demoBlocksSync (AD-E10) by their cases.

/// <reference types="node" />

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { canvasCardId, canvasEdgeId } from '../../src/core/canvas/cardRules';
import { startCamera } from '../../src/core/canvas/camera';
import { cardsInSlot } from '../../src/core/domain/slots';
import { addDays, addWeeks, compareWeeks, isIsoDate, isoWeekday, isoWeekOf, minutesOf, weekDays, weeksBetween } from '../../src/core/domain/isoWeek';
import type { Column, IsoDate, IsoWeek, Item, Weekday } from '../../src/core/domain/types';
import {
  avoidDaysOff,
  daysOffInAustria,
  DEMO_MARKER,
  DEMO_RANGE_ROOM,
  demoAssetPaths,
  demoBlocksSync,
  demoForToday,
  demoPlan,
  easterSunday,
  FIXED_DATE_WORDS,
  parseDemoKennung,
  parseDemoMarker,
  settleForToday,
  shiftBundle,
} from '../../src/core/exchange/demoData';
import { rangeLoads } from '../../src/core/layout/rangeLoad';
import { sectionMembers } from '../../src/core/layout/rangeSections';
import { assetIdOf } from '../../src/core/media/assets';
import { calendarDaysOfWeek } from '../../src/core/recurrence/calendarDays';
import { dayEntryId, originWeekOf, weekItemId } from '../../src/core/recurrence/ids';
import { hasPoints } from '../../src/core/recurrence/pattern';
import { seriesStats } from '../../src/core/recurrence/seriesStats';
import { checkExportBundle, type ExportBundle, parseExportBundle } from '../../src/core/store/repository';

const DIR = join(process.cwd(), 'public', 'werbung');
const TEXT = readFileSync(join(DIR, 'daten.json'), 'utf8');
const BUNDLE = parseExportBundle(TEXT);
const KENNUNG = parseDemoKennung(readFileSync(join(DIR, 'kennung.json'), 'utf8'));
const WEEK_MS = 7 * 86_400_000;

/** 10:00 local time of a day (the start of a demo on that day). */
const tenOf = (date: IsoDate) => new Date(`${date}T10:00:00`).getTime();

/** Two whole weeks (the fixture's week before the anchor and one far after it), New Year's Eve in ISO week 53, 2027-01-04. */
const DAYS: IsoDate[] = [...weekDays('2026-W41'), ...weekDays('2027-W14'), '2026-12-31', '2027-01-04'];

const ISO_TOKEN = /\d{4}-W\d{2}|\d{4}-\d{2}-\d{2}/g;
const STAMP_KEYS = new Set(['createdAt', 'updatedAt', 'doneAt', 'exportedAt']);

function shiftToken(t: string, weeks: number): string {
  return isIsoDate(t) ? addDays(t, 7 * weeks) : addWeeks(t, weeks);
}

/** Every leaf of a value with its path. */
function leaves(v: unknown, path = '', out: [string, unknown, string | undefined][] = [], key?: string): [string, unknown, string | undefined][] {
  if (Array.isArray(v)) v.forEach((x, i) => leaves(x, `${path}[${i}]`, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) leaves(x, `${path}.${k}`, out, k);
  else out.push([path, v, key]);
  return out;
}

/** Open references of a bundle: every id another record names must exist, every derived id must fit its record. */
function openReferences(b: ExportBundle): string[] {
  const out: string[] = [];
  const cols = new Map(b.columns.map((c) => [c.id, c]));
  const ranges = new Set(b.timeRanges.map((t) => t.id));
  const labels = new Set(b.labels.map((l) => l.id));
  const items = new Map(b.items.map((i) => [i.id, i]));
  const docs = new Set(b.documents.map((d) => d.id));
  const assets = new Set(b.assets.map((a) => a.id));
  const series = new Map(b.recurrences.filter((r) => r.id === r.seriesId).map((r) => [r.seriesId, r]));
  const canvases = new Set(b.canvases.map((c) => c.id));
  const cards = new Map(b.canvasCards.map((c) => [c.id, c]));
  for (const it of b.items) {
    const col = cols.get(it.columnId);
    if (!col) out.push(`item ${it.id}: column`);
    if (it.timeRangeId && !ranges.has(it.timeRangeId)) out.push(`item ${it.id}: range`);
    if (it.labelId && !labels.has(it.labelId)) out.push(`item ${it.id}: label`);
    if (it.slotId && !col?.slots?.some((s) => s.id === it.slotId)) out.push(`item ${it.id}: slot`);
    if (it.recurrenceId) {
      const s = series.get(it.recurrenceId);
      if (!s) out.push(`item ${it.id}: series`);
      else if (it.id !== weekItemId(it.recurrenceId, it.week) || originWeekOf(it, it.recurrenceId, s.from) !== it.week) out.push(`item ${it.id}: week id`);
    }
  }
  for (const l of b.itemDocuments) if (!items.has(l.itemId) || !docs.has(l.documentId)) out.push(`link ${l.itemId}/${l.documentId}`);
  for (const l of b.labels) if (l.columnId && !cols.has(l.columnId)) out.push(`label ${l.id}`);
  for (const r of b.recurrences) {
    if (!cols.has(r.columnId) || (r.timeRangeId && !ranges.has(r.timeRangeId)) || (r.labelId && !labels.has(r.labelId))) out.push(`series ${r.id}`);
  }
  for (const d of b.recurrenceDays) if (!series.has(d.seriesId) || d.id !== dayEntryId(d.seriesId, d.key)) out.push(`day ${d.id}`);
  for (const c of b.canvasCards) {
    const target = c.kind === 'item' ? items.has(c.refId) : c.kind === 'image' ? assets.has(c.refId) : docs.has(c.refId);
    if (!canvases.has(c.canvasId) || !target || c.id !== canvasCardId(c.canvasId, c.kind, c.refId)) out.push(`card ${c.id}`);
  }
  for (const e of b.canvasEdges) {
    const [f, t] = [cards.get(e.fromCardId), cards.get(e.toCardId)];
    if (!f || !t || f.canvasId !== e.canvasId || t.canvasId !== e.canvasId || e.id !== canvasEdgeId(e.canvasId, e.fromCardId, e.toCardId)) out.push(`edge ${e.id}`);
  }
  return out;
}

/** Strings and stamps of `after` that are not those of `before` moved by `weeks` (by path; a connection id is a hash). */
function unmoved(before: ExportBundle, after: ExportBundle, weeks: number): string[] {
  const a = leaves(before);
  const b = leaves(after);
  expect(b.length).toBe(a.length);
  const out: string[] = [];
  a.forEach(([path, v, key], i) => {
    const [path2, w] = b[i];
    if (path2 !== path) out.push(`${path} ≠ ${path2}`);
    else if (typeof v === 'string') {
      if (/^\.canvasEdges\[\d+\]\.id$/.test(path)) return; // the hash, checked by openReferences
      const expected = v.replace(ISO_TOKEN, (t) => shiftToken(t, weeks));
      if (w !== expected) out.push(`${path}: ${String(w)} (expected ${expected})`);
    } else if (typeof v === 'number' && key !== undefined && STAMP_KEYS.has(key)) {
      if (w !== v + weeks * WEEK_MS) out.push(`${path}: stamp`);
    } else if (typeof v === 'number' && v > 1e12) out.push(`${path}: a time stamp under an unknown key`);
    else if (w !== v) out.push(`${path}: changed`);
  });
  return out;
}

const arbeit = (b: ExportBundle) => b.columns.find((c) => c.slotMode === 'today') as Column;
const todaySlotId = (b: ExportBundle) => arbeit(b).slots?.[0]?.id as string;
const heute = (b: ExportBundle, today: IsoDate) => cardsInSlot(b.items, { ...arbeit(b), today }, todaySlotId(b));
const isTask = (i: Item) => i.kind !== 'event';
const laufen = (b: ExportBundle) => b.recurrences.find((r) => r.counts && hasPoints(r));

describe('the demo data set (public/werbung)', () => {
  it('daten.json is a JSON backup v1 without errors; kennung.json names the set and its anchor week', () => {
    expect(() => parseExportBundle(TEXT)).not.toThrow();
    expect(KENNUNG.kennung).toMatch(/^beispiel-/);
    expect(KENNUNG.anker).toMatch(/^\d{4}-W\d{2}$/);
    expect(openReferences(BUNDLE)).toEqual([]);
  });

  it('every picture lies there once under its content hash, no file without a record; sizes within AD-E9', () => {
    const files = readdirSync(join(DIR, 'assets'));
    const wanted = demoAssetPaths(BUNDLE);
    expect(wanted.length).toBeGreaterThanOrEqual(1);
    for (const w of wanted) {
      const hits = files.filter((f) => `assets/${f}` === w.path);
      expect(hits).toHaveLength(1);
      expect(assetIdOf(new Uint8Array(readFileSync(join(DIR, w.path))))).toBe(w.id);
      expect(statSync(join(DIR, w.path)).size).toBeLessThanOrEqual(200 * 1024);
    }
    expect(files.filter((f) => !wanted.some((w) => w.path === `assets/${f}`))).toEqual([]);
    expect(Buffer.byteLength(TEXT)).toBeLessThanOrEqual(250 * 1024);
  });

  it.each([-5, 7, 8, 20])('shiftBundle by %i weeks moves every date, week, derived id and time stamp', (weeks) => {
    const moved = shiftBundle(BUNDLE, weeks);
    expect(unmoved(BUNDLE, moved, weeks)).toEqual([]);
    expect(openReferences(moved)).toEqual([]);
    expect(() => checkExportBundle(JSON.parse(JSON.stringify(moved)))).not.toThrow();
  });

  it.each(DAYS)('demoForToday on %s: valid, no open reference, nothing after now, nothing done from today, „Heute“ 1 to 4', (today) => {
    const now = tenOf(today);
    const b = demoForToday(BUNDLE, KENNUNG.anker, today, now);
    const week = isoWeekOf(today);
    expect(() => checkExportBundle(JSON.parse(JSON.stringify(b)))).not.toThrow();
    expect(openReferences(b)).toEqual([]);
    // the anchor week became the week of today: the cards of the current week stand there
    expect(b.items.filter((i) => i.week === week).length).toBe(BUNDLE.items.filter((i) => i.week === KENNUNG.anker).length);
    const late = leaves(b).filter(([, v, key]) => typeof v === 'number' && key !== undefined && STAMP_KEYS.has(key) && v > now);
    expect(late).toEqual([]);
    const checksFromToday = b.recurrenceDays.filter((d) => d.doneAt !== undefined && (d.movedDate ?? d.key) >= today && isIsoDate(d.movedDate ?? d.key));
    expect(checksFromToday).toEqual([]);
    const doneFromToday = b.items.filter((i) => i.doneAt !== undefined && (i.date !== undefined ? i.date >= today : compareWeeks(i.week, week) > 0));
    expect(doneFromToday).toEqual([]);
    const inToday = heute(b, today);
    expect(inToday.length).toBeGreaterThanOrEqual(1);
    expect(inToday.length).toBeLessThanOrEqual(4);
    if (weekDays(week)[0] === today) expect(inToday.every((i) => i.date === today)).toBe(true);
    // the routine with points keeps its rate between 70 and 90 % on every day
    const r = laufen(b);
    expect(r).toBeDefined();
    const stats = seriesStats([r!], b.recurrenceDays.filter((d) => d.seriesId === r!.seriesId), b.items.filter((i) => i.recurrenceId === r!.seriesId), today);
    const rate = stats.rate.done / stats.rate.due;
    expect(rate).toBeGreaterThanOrEqual(0.7);
    expect(rate).toBeLessThanOrEqual(0.9);
  });

  it('settleForToday keeps checks before today and takes back a check, a done task and stamps from today on', () => {
    const today = weekDays(KENNUNG.anker)[2];
    const now = tenOf(today);
    const b = settleForToday(BUNDLE, today, now);
    const before = BUNDLE.recurrenceDays.filter((d) => d.doneAt !== undefined && d.key < today).length;
    expect(b.recurrenceDays.filter((d) => d.doneAt !== undefined).length).toBe(before);
    expect(BUNDLE.recurrenceDays.some((d) => d.key >= today)).toBe(true); // a counter case: authored checks from today on exist
    expect(BUNDLE.items.some((i) => i.doneAt !== undefined && i.date !== undefined && i.date >= today)).toBe(true);
  });
});

describe('guide values of AD-E9 (counted on the data set for a Wednesday of its anchor week)', () => {
  const today = weekDays(KENNUNG.anker)[2];
  const b = demoForToday(BUNDLE, KENNUNG.anker, today, tenOf(today));
  const week = isoWeekOf(today);
  const cellCount = (colId: string, w: IsoWeek) => b.items.filter((i) => i.columnId === colId && i.week === w).length;

  it('4 or 5 columns in 4 to 5 colours; at most two with compartments: one „Heute“, the other weekdays or a project', () => {
    expect(b.columns.length).toBeGreaterThanOrEqual(4);
    expect(b.columns.length).toBeLessThanOrEqual(5);
    expect(new Set(b.columns.map((c) => c.colorKey)).size).toBeGreaterThanOrEqual(4);
    const kinds = b.columns.filter((c) => c.slots?.length).map((c) => c.slotMode);
    expect(kinds.length).toBeLessThanOrEqual(2);
    expect(kinds.filter((k) => k === 'today')).toHaveLength(1);
    expect(kinds.every((k) => k === 'today' || k === 'weekdays' || k === 'stages')).toBe(true);
  });

  // Robin N165 („in jede Kalenderwoche … exakt 2 Aufgaben“): 0 to 4 cards per cell in every other week, like a lived week plan –
  // the earlier bounds (earlier 1 to 3, later 0 to 3) left room for the even grid of r13-ad2 and forbade a full or an empty cell.
  it('weeks −6 to +6: current week 1 to 5 cards per cell, every other week 0 to 4, earlier mostly done', () => {
    for (let k = -6; k <= 6; k++) {
      const w = addWeeks(week, k);
      for (const c of b.columns) {
        const n = cellCount(c.id, w);
        const [lo, hi] = k === 0 ? [1, 5] : [0, 4];
        expect(n, `${c.name} ${w}`).toBeGreaterThanOrEqual(lo);
        expect(n, `${c.name} ${w}`).toBeLessThanOrEqual(hi);
      }
    }
    const earlierTasks = b.items.filter((i) => isTask(i) && compareWeeks(i.week, week) < 0 && compareWeeks(i.week, addWeeks(week, -6)) >= 0);
    expect(earlierTasks.filter((i) => i.doneAt !== undefined).length / earlierTasks.length).toBeGreaterThanOrEqual(0.75);
  });

  it('weeks −6 to +8 without a grid (Robin N165): 0 to 4 all occur, no count fills half the cells, no two weeks alike', () => {
    const rows: string[] = [];
    const counts: number[] = [];
    for (let k = -6; k <= 8; k++) {
      if (k === 0) continue;
      const row = b.columns.map((c) => cellCount(c.id, addWeeks(week, k)));
      rows.push(row.join('/'));
      counts.push(...row);
    }
    for (const n of [0, 1, 2, 3, 4]) expect(counts, `count ${n}`).toContain(n);
    for (const n of new Set(counts)) expect(counts.filter((x) => x === n).length, `count ${n}`).toBeLessThanOrEqual(counts.length / 2);
    expect(new Set(rows).size).toBe(rows.length);
    // Arbeit is mostly fuller than the free time
    const arbeitId = arbeit(b).id;
    const mean = (ids: string[]) => {
      const cells = ids.flatMap((id) => rows.map((_, i) => cellCount(id, addWeeks(week, i < 6 ? i - 6 : i - 5))));
      return cells.reduce((s, x) => s + x, 0) / cells.length;
    };
    expect(mean([arbeitId])).toBeGreaterThan(mean(b.columns.filter((c) => c.id !== arbeitId).map((c) => c.id)));
  });

  // R13-AD2-B7: on every day of a recording „Heute“ is filled – from Tuesday on with at least two cards
  it('„Heute“ holds 1 to 4 cards on each of the 7 days, from Tuesday on at least 2, on Monday only cards dated Monday', () => {
    weekDays(week).forEach((day, i) => {
      const d = demoForToday(BUNDLE, KENNUNG.anker, day, tenOf(day));
      const n = heute(d, day);
      expect(n.length, day).toBeGreaterThanOrEqual(i === 0 ? 1 : 2);
      expect(n.length, day).toBeLessThanOrEqual(4);
    });
  });

  it('calendar of the week: Mo–Fr 1 to 3 appointments with a time in ≥ 3 colours, ≤ 1 all-day per day, 4 ranges, a range task per workday', () => {
    expect(b.timeRanges).toHaveLength(4);
    const colour = new Map(b.columns.map((c) => [c.id, c.colorKey]));
    const timedColours = new Set<string>();
    // the routines' days of the week (weekday patterns) as the calendar shows them: with their clock time or range
    const routineDays = (day: IsoDate) => b.recurrences.filter((r) => r.id === r.seriesId && r.unit === 'week' && r.weekdays?.includes((weekDays(week).indexOf(day) + 1) as Weekday));
    weekDays(week).forEach((day, i) => {
      const onDay = b.items.filter((it) => it.date === day && !it.recurrenceId);
      const routines = routineDays(day);
      const timed = [...onDay.filter((it) => it.start !== undefined), ...routines.filter((r) => r.start !== undefined)];
      const allDay = onDay.filter((it) => it.start === undefined && it.timeRangeId === undefined);
      expect(allDay.length, day).toBeLessThanOrEqual(1);
      // the hour view's day row holds the all-day cards and those of a range without a clock time: one per day keeps it calm
      const dayRow = [...onDay.filter((it) => it.start === undefined), ...routines.filter((r) => r.start === undefined)];
      expect(dayRow.length, `${day} Tag-Zeile der Stunden`).toBeLessThanOrEqual(1);
      if (i < 5) {
        expect(timed.length, day).toBeGreaterThanOrEqual(1);
        expect(timed.length, day).toBeLessThanOrEqual(3);
        expect(onDay.filter((it) => isTask(it) && it.timeRangeId !== undefined).length, day).toBeGreaterThanOrEqual(1);
        for (const it of timed) timedColours.add(colour.get(it.columnId) ?? '');
      }
      // no section of the day holds more than two cards (the calendar shows them without „+ n weitere“; the spec looks)
      for (const r of b.timeRanges) expect(onDay.filter((it) => it.timeRangeId === r.id).length, `${day} ${r.name}`).toBeLessThanOrEqual(2);
    });
    expect(timedColours.size).toBeGreaterThanOrEqual(3);
  });

  it('3 to 4 categories with at least 2 shades; 2 to 3 routines, one with points, ≥ 4 weeks of history', () => {
    expect(b.labels.length).toBeGreaterThanOrEqual(3);
    expect(b.labels.length).toBeLessThanOrEqual(4);
    expect(new Set(b.labels.map((l) => l.shade)).size).toBeGreaterThanOrEqual(2);
    const firsts = b.recurrences.filter((r) => r.id === r.seriesId);
    expect(firsts.length).toBeGreaterThanOrEqual(2);
    expect(firsts.length).toBeLessThanOrEqual(3);
    const r = laufen(b)!;
    const weeksWithChecks = new Set(b.recurrenceDays.filter((d) => d.seriesId === r.seriesId && d.doneAt !== undefined).map((d) => isoWeekOf(d.key)));
    expect([...weeksWithChecks].filter((w) => compareWeeks(w, week) < 0).length).toBeGreaterThanOrEqual(4);
  });

  it('3 to 6 short notes in the week, one of them the series note; 3 to 6 tasks with a duration; one section 40–100 % full, none above', () => {
    const current = b.items.filter((i) => i.week === week);
    const seriesNotes = b.recurrences.filter((r) => r.id === r.seriesId && r.note && current.some((i) => i.recurrenceId === r.seriesId));
    expect(seriesNotes).toHaveLength(1);
    const notes = current.filter((i) => i.note).length + seriesNotes.length;
    expect(notes).toBeGreaterThanOrEqual(3);
    expect(notes).toBeLessThanOrEqual(6);
    const withDuration = current.filter((i) => isTask(i) && i.durationMin !== undefined);
    expect(withDuration.length).toBeGreaterThanOrEqual(3);
    expect(withDuration.length).toBeLessThanOrEqual(6);
    const sections = b.timeRanges.map((t) => ({ id: t.id, fromMin: minutesOf(t.from), toMin: minutesOf(t.to) }));
    const fills = weekDays(week).flatMap((day) => rangeLoads(current.filter((i) => i.date === day), sections));
    expect(fills.every((l) => l.overMin === 0)).toBe(true);
    expect(fills.some((l) => l.fill >= 0.4 && l.fill <= 1)).toBe(true);
  });

  it('1 to 2 documents, one with a heading, a list and a partly checked list, on a task', () => {
    const docs = b.documents.filter((d) => d.kind === 'document');
    expect(docs.length).toBeGreaterThanOrEqual(1);
    expect(docs.length).toBeLessThanOrEqual(2);
    const rich = docs.find((d) => /^# /m.test(d.markdown) && /^- (?!\[)/m.test(d.markdown) && /^- \[x\]/m.test(d.markdown) && /^- \[ \]/m.test(d.markdown));
    expect(rich).toBeDefined();
    const on = b.itemDocuments.filter((l) => l.documentId === rich!.id).map((l) => b.items.find((i) => i.id === l.itemId));
    expect(on.some((i) => i !== undefined && isTask(i))).toBe(true);
  });

  it('one pinboard: 6 to 12 cards (≥ 2 notes, 1 document, 2 items, 1 picture), 3 to 6 connections, all in the first view at 1440 × 900', () => {
    expect(b.canvases).toHaveLength(1);
    const cards = b.canvasCards;
    expect(cards.length).toBeGreaterThanOrEqual(6);
    expect(cards.length).toBeLessThanOrEqual(12);
    const kinds = (k: string) => cards.filter((c) => c.kind === k).length;
    expect(kinds('note')).toBeGreaterThanOrEqual(2);
    expect(kinds('document')).toBeGreaterThanOrEqual(1);
    expect(kinds('item')).toBeGreaterThanOrEqual(2);
    expect(kinds('image')).toBeGreaterThanOrEqual(1);
    expect(b.canvasEdges.length).toBeGreaterThanOrEqual(3);
    expect(b.canvasEdges.length).toBeLessThanOrEqual(6);
    // heights estimated generously (the spec measures the real cards): the start view shows every card whole
    const height = { note: 160, document: 320, item: 96, image: 0 } as const;
    const rects = cards.map((c) => ({ x: c.x, y: c.y, width: c.width, height: c.kind === 'image' ? (c.width * 384) / 512 : height[c.kind] }));
    const view = { width: 1440, height: 900 - 56 };
    const cam = startCamera(rects, view);
    for (const r of rects) {
      expect((r.x - cam.x) * cam.zoom).toBeGreaterThanOrEqual(0);
      expect((r.y - cam.y) * cam.zoom).toBeGreaterThanOrEqual(0);
      expect((r.x + r.width - cam.x) * cam.zoom).toBeLessThanOrEqual(view.width);
      expect((r.y + r.height - cam.y) * cam.zoom).toBeLessThanOrEqual(view.height);
    }
  });

  it('titles: median at most 20 characters, none above 40; texts without ISO dates, links, mails or numbers', () => {
    const titles = [...b.items.map((i) => i.title), ...b.recurrences.map((r) => r.title), ...b.documents.map((d) => d.title).filter(Boolean)];
    const lengths = titles.map((t) => Array.from(t).length).sort((x, y) => x - y);
    expect(lengths[Math.floor(lengths.length / 2)]).toBeLessThanOrEqual(20);
    expect(Math.max(...lengths)).toBeLessThanOrEqual(40);
    const texts = [...titles, ...b.items.map((i) => i.note ?? ''), ...b.recurrences.map((r) => r.note ?? ''), ...b.documents.map((d) => d.markdown), ...b.canvasEdges.map((e) => e.label ?? ''), ...b.assets.map((a) => a.alt ?? '')];
    for (const t of texts) {
      expect(t).not.toMatch(ISO_TOKEN);
      expect(t).not.toMatch(/https?:|www\.|@|\d{4,}/);
    }
  });

  it('the anchor is a week of the data set and the shift to another week is whole weeks', () => {
    expect(BUNDLE.items.some((i) => i.week === KENNUNG.anker)).toBe(true);
    expect(weeksBetween(KENNUNG.anker, isoWeekOf('2026-12-31'))).toBe(7);
  });

  // r13-ad3: the findings of Prüfung 1 of r13-ad2 as guards of the data set
  it('R13-AD2-B2: no word longer than 15 characters („Abwesenheitsnotiz“ with 17 broke inside the word at 1440)', () => {
    const words = [...b.items.map((i) => i.title), ...b.recurrences.map((r) => r.title)].flatMap((t) => t.split(/[\s,]+/));
    expect(words.filter((w) => Array.from(w).length > 15)).toEqual([]);
  });

  // R13-N210-1 (Robin N210 „Büroarbeiter … eine Mittagspause … spezielle Termine, die … nicht zur Arbeit gehören … Also als
  // Zeitbereich“): the office day's ranges with „Mittagspause“ 12–13 between Vormittag and Nachmittag; in it private appointments on
  // two to four days of the week, never Arbeit, never the same number on every one of those days' columns; „Mittag mit Jonas“ there
  it('R13-N210-1: „Mittagspause“ 12–13 between Vormittag and Nachmittag, private appointments in it on 2 to 4 days of the week', () => {
    const ranges = [...b.timeRanges].sort((x, y) => x.order - y.order);
    expect(ranges.map((r) => `${r.name} ${r.from}–${r.to}`)).toEqual(['Vormittag 08:00–12:00', 'Mittagspause 12:00–13:00', 'Nachmittag 13:00–17:00', 'Abend 18:00–21:00']);
    const pause = ranges[1];
    const inPause = (x: { start?: string; timeRangeId?: string }) => x.timeRangeId === pause.id || (x.start !== undefined && minutesOf(x.start) >= minutesOf(pause.from) && minutesOf(x.start) < minutesOf(pause.to));
    const days = weekDays(week).map((day) => b.items.filter((i) => i.date === day && inPause(i)));
    const withPause = days.filter((d) => d.length > 0);
    expect(withPause.length).toBeGreaterThanOrEqual(2);
    expect(withPause.length).toBeLessThanOrEqual(4);
    expect(withPause.flat().filter((i) => i.columnId === arbeit(b).id), 'nothing of Arbeit at lunch').toEqual([]);
    expect(new Set(withPause.flat().map((i) => i.columnId)).size, 'from more than one column').toBeGreaterThanOrEqual(2);
    // a lunch appointment ends in the pause
    for (const i of withPause.flat()) if (i.end) expect(minutesOf(i.end), i.title).toBeLessThanOrEqual(minutesOf(pause.to));
    expect(b.items.find((i) => i.title === 'Mittag mit Jonas' && inPause(i)), '„Mittag mit Jonas“ in the pause').toBeDefined();
  });

  it('R13-AD2-B3: every appointment with a time starts inside a time range (none in the gaps before 8, at 17, after 21; noon is the „Mittagspause“ since R13-N210-1)', () => {
    const inRange = (start: string) => b.timeRanges.some((r) => minutesOf(r.from) <= minutesOf(start) && minutesOf(start) < minutesOf(r.to));
    const starts = [...b.items, ...b.recurrences].filter((x) => x.start !== undefined).map((x) => `${x.title} ${x.start}`);
    expect(starts.length).toBeGreaterThanOrEqual(20);
    expect(starts.filter((s) => !inRange(s.slice(-5)))).toEqual([]);
  });

  it('R13-AD2-B4: Arbeit has a card in every week from −6 to +8 (a holiday shows as „Urlaub“, not as a gap)', () => {
    for (let k = -6; k <= 8; k++) expect(cellCount(arbeit(b).id, addWeeks(week, k)), `week ${k}`).toBeGreaterThanOrEqual(1);
    expect(b.items.filter((i) => i.title === 'Urlaub' && i.columnId === arbeit(b).id && i.kind === 'event' && i.start === undefined)).toHaveLength(2);
  });

  it('R13-AD2-B6: documents and notes are told apart by their names (title or first line) in „Editor & Dateien“', () => {
    const names = b.documents.map((d) => (d.title || d.markdown.split('\n')[0]).replace(/^#+\s*/, ''));
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('days off in Austria and the move by whole weeks (r13-ad3, R13-AD2-B1 and B5)', () => {
  const isOff = (d: IsoDate) => daysOffInAustria(Number(d.slice(0, 4))).has(d) && isoWeekday(d) !== 7;
  const T = new Date('2026-12-14T09:00:00').getTime();
  const col = BUNDLE.columns[0].id;
  const item = (id: string, date: IsoDate, extra: Partial<Item> = {}): Item => ({ id, title: id, columnId: col, week: isoWeekOf(date), date, sortKey: 'a0', createdAt: T, updatedAt: T, ...extra });

  it('Easter of four years; the 15 days off of 2026 (13 public holidays, 24 and 31 December)', () => {
    expect([2024, 2025, 2026, 2027].map(easterSunday)).toEqual(['2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28']);
    const off = daysOffInAustria(2026);
    const want = ['01-01', '01-06', '04-06', '05-01', '05-14', '05-25', '06-04', '08-15', '10-26', '11-01', '12-08', '12-24', '12-25', '12-26', '12-31'];
    expect([...off].sort()).toEqual(want.map((md) => `2026-${md}`));
  });

  it('avoidDaysOff: a working-day item leaves a day off for the emptiest working day of its week; the rest stays', () => {
    const done = new Date('2026-12-25T11:00:00').getTime();
    const fixed: Column = { id: 'sp-tage', name: 'Tage', colorKey: 'blue', order: 9, slots: [{ id: 'f-fr', label: 'Fr' }], slotMode: 'weekdays', createdAt: T, updatedAt: T };
    const base: ExportBundle = {
      ...BUNDLE,
      columns: [...BUNDLE.columns, fixed],
      items: [
        item('busy-mo', '2026-12-21'),
        item('busy-di', '2026-12-22'),
        item('work', '2026-12-25'), // a week earlier: Friday 18 December, a working day
        item('done', '2026-12-25', { doneAt: done, updatedAt: done }),
        item('brunch', '2026-12-31'), // a week earlier: Christmas Eve – written for a day off
        item('sunday', '2026-11-01'), // All Saints' Day on a Sunday: no working day lost
        item('tage', '2026-12-25', { columnId: fixed.id, slotId: 'f-fr' }),
        item('none', '2026-12-25', { date: undefined }),
      ],
    };
    const out = avoidDaysOff(base, 1);
    const at = (id: string) => out.items.find((i) => i.id === id)!;
    expect(at('work').date).toBe('2026-12-23'); // Monday and Tuesday hold a card, Wednesday none
    expect(at('done')).toMatchObject({ date: '2026-12-23', doneAt: new Date('2026-12-23T11:00:00').getTime(), week: '2026-W52' }); // tie: the nearest
    for (const id of ['busy-mo', 'busy-di', 'brunch', 'sunday', 'tage', 'none']) expect(at(id), id).toEqual(base.items.find((i) => i.id === id));
    expect(avoidDaysOff(base, 0)).toBe(base);
  });

  it('at its anchor the data set has on a day off only what is written for one, and no word bound to a fixed date', () => {
    const on = BUNDLE.items.filter((i) => i.date !== undefined && isOff(i.date)).map((i) => `${i.date} ${i.title}`);
    expect(on.sort()).toEqual(['2026-12-24 Brunch mit Oma', '2027-01-01 Raclette bei Lea', '2027-01-06 Oma besuchen']);
    const texts = [...BUNDLE.items.flatMap((i) => [i.title, i.note ?? '']), ...BUNDLE.recurrences.flatMap((r) => [r.title, r.note ?? '']), ...BUNDLE.documents.map((d) => d.markdown), ...BUNDLE.canvasEdges.map((e) => e.label ?? '')];
    expect(texts.filter((t) => FIXED_DATE_WORDS.test(t))).toEqual([]);
    expect(FIXED_DATE_WORDS.test('Heiligabend bei den Eltern')).toBe(true); // counter cases
    expect(['Mails abarbeiten', 'Weihnachtsfeier', 'Silvesterlauf', 'am 24.12.'].map((t) => FIXED_DATE_WORDS.test(t))).toEqual([false, true, true, true]);
  });

  // every day from October to March as the day of a demo: whatever the move, nothing written for a working day lies on a day off
  const SPAN = Array.from({ length: 182 }, (_, i) => addDays('2026-10-01', i));
  it(`demoForToday on ${SPAN.length} days (1 Oct to 31 Mar): no item on a day off it was not written for, weeks unchanged`, () => {
    const anchorDay = new Map(BUNDLE.items.map((i) => [i.id, i.date]));
    let moved = 0;
    for (const today of SPAN) {
      const weeks = weeksBetween(KENNUNG.anker, isoWeekOf(today));
      const b = demoForToday(BUNDLE, KENNUNG.anker, today, tenOf(today));
      const plain = shiftBundle(BUNDLE, weeks);
      for (const it of b.items) {
        if (it.date === undefined) continue;
        expect(isoWeekOf(it.date), `${today} ${it.id}`).toBe(it.week);
        if (it.date !== plain.items.find((p) => p.id === it.id)?.date) moved++;
        if (!isOff(it.date)) continue;
        // an ordinary item keeps its id: it lay on a day off at the anchor; a routine's week item (id with the week) never does
        const was = it.id.includes('~') ? undefined : anchorDay.get(it.id);
        expect(was !== undefined && isOff(was), `${today}: ${it.title} on ${it.date}`).toBe(true);
      }
    }
    expect(moved).toBeGreaterThan(100); // the rule had work to do
  });

  it('R13-AD3-B1: a moved item takes a day whose time range has room – the runs of the routine with points count', () => {
    const base: ExportBundle = {
      ...BUNDLE,
      recurrenceDays: [], // Laufen runs Mo/Mi/Fr at 18:30 (evening) every week, also on Wednesday 23 December
      items: [
        item('mo', '2026-12-21'),
        item('di', '2026-12-22'),
        item('gluehwein', '2026-12-24', { kind: 'event', start: '19:00', end: '21:00' }), // a week earlier: Thursday 17 December
        item('schluessel', '2026-12-25', { timeRangeId: 'zb-abend' }),
      ],
    };
    const out = avoidDaysOff(base, 1);
    const at = (id: string) => out.items.find((i) => i.id === id)!;
    // Tuesday and Wednesday hold one entry each that day; Wednesday is nearer – the evening there holds Laufen, one more fits
    expect(at('gluehwein').date).toBe('2026-12-23');
    // counted by day alone, Wednesday would win again (Laufen and Glühwein would make three in its evening, „+ 2 weitere“)
    expect(at('schluessel').date).toBe('2026-12-22');
    expect(at('mo')).toEqual(base.items[0]);
  });

  // R13-AD3-B1: what the calendar shows in a place of a day – a time range (the day column's own sorting) or the all-day row –
  // with the runs of the routines with points; the runs do not move with avoidDaysOff, so they are counted once per shift
  const runsOf = new Map<number, { date: IsoDate; start?: string; end?: string; timeRangeId?: string }[]>();
  function places(b: ExportBundle, weeks: number): Map<string, number> {
    const sections = b.timeRanges.map((t) => ({ id: t.id, fromMin: minutesOf(t.from), toMin: minutesOf(t.to) })).sort((x, y) => x.fromMin - y.fromMin);
    let runs = runsOf.get(weeks);
    if (!runs) {
      const ids = [...new Set(b.recurrences.map((r) => r.seriesId))];
      const itemWeeks = [...new Set(b.items.filter((i) => i.date !== undefined).map((i) => i.week))];
      runs = ids.flatMap((seriesId) => {
        const s = { seriesId, sections: b.recurrences.filter((r) => r.seriesId === seriesId), days: b.recurrenceDays.filter((d) => d.seriesId === seriesId) };
        return itemWeeks.flatMap((w) => calendarDaysOfWeek(s, b.items, w, weekDays(w)[0])).map((r) => ({
          date: r.date,
          ...(r.time.kind === 'range' ? { timeRangeId: r.time.timeRangeId } : r.time.kind === 'time' ? { start: r.time.start, end: r.time.end } : {}),
        }));
      });
      runsOf.set(weeks, runs);
    }
    const byDate = new Map<IsoDate, { id: string; sortKey: string; start?: string; end?: string; timeRangeId?: string }[]>();
    const entries = [...b.items.filter((i) => i.date !== undefined), ...runs];
    entries.forEach((e, k) => byDate.set(e.date as IsoDate, [...(byDate.get(e.date as IsoDate) ?? []), { id: `e${k}`, sortKey: 'a0', start: e.start, end: e.end, timeRangeId: e.timeRangeId }]));
    const out = new Map<string, number>();
    for (const [date, list] of byDate) {
      sectionMembers(list, sections).forEach((m, k) => out.set(`${date} ${b.timeRanges.find((t) => t.id === sections[k].id)?.name}`, m.length));
      out.set(`${date} Tag`, list.filter((e) => e.start === undefined && e.timeRangeId === undefined).length);
    }
    return out;
  }

  it(`R13-AD3-B1: on ${SPAN.length} days the move makes no time range and no all-day row fuller than ${DEMO_RANGE_ROOM}`, () => {
    const worse: string[] = [];
    for (const today of SPAN) {
      const weeks = weeksBetween(KENNUNG.anker, isoWeekOf(today));
      const moved = places(demoForToday(BUNDLE, KENNUNG.anker, today, tenOf(today)), weeks);
      const plain = places(settleForToday(shiftBundle(BUNDLE, weeks), today, tenOf(today)), weeks);
      for (const [place, n] of moved) if (n > DEMO_RANGE_ROOM && n > (plain.get(place) ?? 0)) worse.push(`${today}: ${place} ${n}`);
    }
    expect(worse).toEqual([]);
    // the case of Prüfung 1: Mo 16.11. and Do 19.11. – Wednesday 23 December, evening (Laufen) – two at most, as on a phone
    for (const today of ['2026-11-16', '2026-11-19']) {
      const weeks = weeksBetween(KENNUNG.anker, isoWeekOf(today));
      expect(places(demoForToday(BUNDLE, KENNUNG.anker, today, tenOf(today)), weeks).get('2026-12-23 Abend'), today).toBeLessThanOrEqual(DEMO_RANGE_ROOM);
    }
  });

  it('Mo 16.11. and Do 19.11. (one week on): no work on Christmas Day, no weekly shop on St Stephen’s Day; Do 12.11. as written', () => {
    for (const today of ['2026-11-16', '2026-11-19']) {
      const b = demoForToday(BUNDLE, KENNUNG.anker, today, tenOf(today));
      const on = (date: IsoDate) => b.items.filter((i) => i.date === date).map((i) => i.title);
      expect(on('2026-12-25'), today).toEqual([]);
      expect(on('2026-12-26'), today).toEqual([]);
      expect(on('2026-12-08'), today).toEqual([]);
      expect(b.items.find((i) => i.id === 'el-a+5c')?.date, 'Übergabe vorbereiten').not.toBe('2026-12-25');
      expect(b.items.find((i) => i.id === 'rt-einkauf~2026-W52')?.date, 'Wocheneinkauf').not.toBe('2026-12-26');
      expect(on('2026-12-31'), today).toEqual(['Brunch mit Oma']); // written for Christmas Eve, one week on New Year's Eve
    }
    const b = demoForToday(BUNDLE, KENNUNG.anker, '2026-11-12', tenOf('2026-11-12'));
    expect(b.items.filter((i) => i.date !== undefined && isOff(i.date)).map((i) => i.title).sort()).toEqual(['Brunch mit Oma', 'Oma besuchen', 'Raclette bei Lea']);
  });
});

describe('demoPlan (AD-E7) and demoBlocksSync (AD-E10)', () => {
  it('without the marker always none (4 of 4)', () => {
    const cases = [
      { storedKennung: undefined, storedStamp: undefined },
      { storedKennung: 'beispiel-balkon-1', storedStamp: '' },
      { storedKennung: 'beispiel-balkon-1', storedStamp: '1700000000000' },
      { storedKennung: undefined, storedStamp: '1700000000000' },
    ];
    expect(cases.map((c) => demoPlan({ marker: undefined, ...c }))).toEqual(['none', 'none', 'none', 'none']);
  });

  it('with the marker: load without a stored set (also over data that were there), and for a new stamp; keep otherwise', () => {
    expect(demoPlan({ marker: { neu: null }, storedKennung: undefined, storedStamp: undefined })).toBe('load'); // first start
    expect(demoPlan({ marker: { neu: null }, storedKennung: undefined, storedStamp: '' })).toBe('load'); // data there, failed first load
    expect(demoPlan({ marker: { neu: null }, storedKennung: 'beispiel-balkon-1', storedStamp: '' })).toBe('keep'); // F5, restart
    expect(demoPlan({ marker: { neu: '1700000000000' }, storedKennung: 'beispiel-balkon-1', storedStamp: '1700000000000' })).toBe('keep');
    expect(demoPlan({ marker: { neu: '1700000005000' }, storedKennung: 'beispiel-balkon-1', storedStamp: '1700000000000' })).toBe('load'); // „neu“
  });

  it('demoBlocksSync: with the marker sync stays off, without it nothing changes', () => {
    expect(demoBlocksSync({ neu: null })).toBe(true);
    expect(demoBlocksSync({ neu: '1' })).toBe(true);
    expect(demoBlocksSync(undefined)).toBe(false);
  });

  it('parseDemoMarker reads the global the server sets; anything else is no marker', () => {
    expect(DEMO_MARKER).toBe('__APP_WERBUNG__');
    expect(parseDemoMarker({ neu: null })).toEqual({ neu: null });
    expect(parseDemoMarker({ neu: 1762873200000 })).toEqual({ neu: '1762873200000' });
    expect(parseDemoMarker({})).toEqual({ neu: null });
    expect(parseDemoMarker(undefined)).toBeUndefined();
    expect(parseDemoMarker(true)).toBeUndefined();
    expect(parseDemoMarker([])).toBeUndefined();
    expect(parseDemoMarker({ neu: {} })).toBeUndefined();
  });

  it('parseDemoKennung refuses what is not format 1 with a name and an anchor week', () => {
    expect(() => parseDemoKennung('kein json')).toThrow('kennung.json ist kein gültiges JSON');
    expect(() => parseDemoKennung('{"format":2}')).toThrow('unbekanntes Format');
    expect(() => parseDemoKennung('{"format":1,"kennung":"x","anker":"2026-W46"}')).toThrow('keine Kennung');
    expect(() => parseDemoKennung('{"format":1,"kennung":"beispiel-a","anker":"2026-46"}')).toThrow('keine Ankerwoche');
  });
});

describe('shiftBundle on derived ids that the data set does not hold (cards on week items, moved days, later sections)', () => {
  const T = new Date('2026-12-30T10:00:00').getTime();
  const base: ExportBundle = {
    ...BUNDLE,
    items: [{ id: 's1~2026-W53', title: 'Lauf', columnId: BUNDLE.columns[0].id, week: '2026-W53', recurrenceId: 's1', sortKey: 'a0', createdAt: T, updatedAt: T }],
    itemDocuments: [{ itemId: 's1~2026-W53', documentId: BUNDLE.documents[0].id, sort: 0 }],
    recurrences: [
      { id: 's1', seriesId: 's1', title: 'Lauf', columnId: BUNDLE.columns[0].id, unit: 'week', every: 1, weekdays: [1, 3], from: '2026-12-07', until: '2026-12-27', createdAt: T, updatedAt: T },
      { id: 's1~2026-12-28', seriesId: 's1', title: 'Lauf', columnId: BUNDLE.columns[0].id, unit: 'week', every: 1, weekdays: [1, 3], from: '2026-12-28', createdAt: T, updatedAt: T },
    ],
    recurrenceDays: [
      { id: 's1~2026-12-28', seriesId: 's1', key: '2026-12-28', movedDate: '2026-12-29', doneAt: T, updatedAt: T },
      { id: 's1~2026-W52', seriesId: 's1', key: '2026-W52', skipped: true, updatedAt: T },
    ],
    canvasCards: [
      { id: canvasCardId('canvas-allgemein', 'item', 's1~2026-W53'), canvasId: 'canvas-allgemein', kind: 'item', refId: 's1~2026-W53', x: 0, y: 0, width: 220, z: 'a0', collapsed: false, createdAt: T, updatedAt: T },
      { id: canvasCardId('canvas-allgemein', 'note', BUNDLE.documents[1].id), canvasId: 'canvas-allgemein', kind: 'note', refId: BUNDLE.documents[1].id, x: 300, y: 0, width: 240, z: 'a1', collapsed: false, createdAt: T, updatedAt: T },
    ],
    canvasEdges: [],
  };
  base.canvasEdges = [
    { id: canvasEdgeId('canvas-allgemein', base.canvasCards[0].id, base.canvasCards[1].id), canvasId: 'canvas-allgemein', fromCardId: base.canvasCards[0].id, toCardId: base.canvasCards[1].id, ends: 'end', createdAt: T, updatedAt: T },
  ];

  it('across ISO week 53 every id is made anew and every reference follows it', () => {
    expect(openReferences(base)).toEqual([]);
    const moved = shiftBundle(base, 2);
    expect(unmoved(base, moved, 2)).toEqual([]);
    expect(openReferences(moved)).toEqual([]);
    expect(moved.items[0].id).toBe('s1~2027-W02');
    expect(moved.itemDocuments[0].itemId).toBe('s1~2027-W02');
    expect(moved.recurrences[1].id).toBe('s1~2027-01-11');
    expect(moved.recurrenceDays[0]).toMatchObject({ id: 's1~2027-01-11', key: '2027-01-11', movedDate: '2027-01-12' });
    expect(moved.recurrenceDays[1].id).toBe('s1~2027-W01');
    expect(moved.canvasCards[0].id).toBe('canvas-allgemein~item~s1~2027-W02');
    expect(moved.canvasEdges[0].id).not.toBe(base.canvasEdges[0].id);
    expect(shiftBundle(base, 0)).toEqual(base);
  });

  it('settleForToday takes back a moved check on today and drops an entry left with nothing', () => {
    const moved = shiftBundle(base, 0);
    const s = settleForToday(moved, '2026-12-29', T);
    // the moved day 2026-12-29 is today: its check goes, its move stays
    expect(s.recurrenceDays.find((d) => d.key === '2026-12-28')).toEqual({ id: 's1~2026-12-28', seriesId: 's1', key: '2026-12-28', movedDate: '2026-12-29', updatedAt: T });
    const plain = settleForToday({ ...moved, recurrenceDays: [{ id: 's1~2026-12-30', seriesId: 's1', key: '2026-12-30', doneAt: T, updatedAt: T }] }, '2026-12-29', T);
    expect(plain.recurrenceDays).toEqual([]);
  });
});
