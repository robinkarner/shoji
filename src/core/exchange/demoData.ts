// Example data of the demo version (r13-ad1, Auftrag runde13-los-m Paket AD1, AD-E4 to AD-E10; Robin V479: „eine unabhängige
// version … die von anfang an perfekt schön input hat den man in der werbug herzeigen kann“). The demo server
// (scripts/serve-werbung.mjs, port 8086) puts a marker into every index.html it serves; only with it the app fetches
// /werbung/kennung.json, /werbung/daten.json (a JSON backup v1) and its pictures. Without the marker nothing here has any effect:
// the checked version (8085), the test build and the apps never ask (demoPlan 'none', demoBlocksSync false).
// - shiftBundle moves a data set by whole weeks (the anchor week becomes the week of today, weekdays stay): every ISO date and
//   week, every derived id (`<seriesId>~<week|date>`, card ids that name such an item, section ids) together with every
//   reference to it, and the time stamps. A connection's id is a hash of its two cards and is made anew.
// - avoidDaysOff (r13-ad3, R13-AD2-B1) then moves a dated item off a day off in Austria it was not written for (the set is
//   written for the real calendar of its anchor week; a move by whole weeks can put work on Christmas Day) – to a day whose time
//   range still has room, the runs of a routine with points counted (R13-AD3-B1).
// - settleForToday then keeps the data set possible for today: a routine check only before today, a task dated today or later
//   (or in a later week) open, no time stamp after now.
// - demoPlan decides at the start whether the data set replaces the stored one (AD-E7), demoBlocksSync whether sync stays off
//   (AD-E10).
// Pure TypeScript, deterministic: today and now are inputs.

import { canvasCardId, canvasEdgeId } from '../canvas/cardRules';
import { APP_NAME } from '../domain/appName';
import { addDays, addWeeks, compareWeeks, isIsoDate, isIsoWeek, isoWeekday, isoWeekOf, minutesOf, weekDays, weeksBetween } from '../domain/isoWeek';
import type { Id, IsoDate, IsoWeek, Millis } from '../domain/types';
import { sectionIndexForMinute } from '../layout/timeRangeLayout';
import { assetPath } from '../media/assets';
import { calendarDaysOfWeek } from '../recurrence/calendarDays';
import { SERIES_SEPARATOR } from '../recurrence/ids';
import type { ExportBundle } from '../store/repository';

/** Global the demo server sets before the app's scripts (`globalThis.__APP_WERBUNG__ = { neu: … }`). */
export const DEMO_MARKER = '__APP_WERBUNG__';
/** Folder of the data set next to index.html (`public/werbung/` in the repo). */
export const DEMO_DIR = 'werbung';
export const DEMO_KENNUNG_FILE = 'kennung.json';
export const DEMO_DATA_FILE = 'daten.json';
/** Free keys of the flag store (like `seeded`, never exported): the loaded data set and the stamp it was loaded for. */
export const DEMO_FLAGS = { kennung: 'werbung.kennung', neu: 'werbung.neu' } as const;
/** Every request of the data set together ends after this long (AD1 requirement 3). */
export const DEMO_FETCH_MS = 5000;
/** Toast of a failed load (AD-E7); the reason follows. */
export const DEMO_FAILED_TEXT = 'Beispieldaten nicht geladen';
/** „Sync & Geräte“ in the demo version (AD-E10). */
export const DEMO_SYNC_TEXT = `In der Werbe-Version gleicht ${APP_NAME} nicht ab.`;
/**
 * R13-AD1-B5: the first name of the invented person of the data set (AD-E9 „nur erfundene Vornamen … nichts aus Robins Daten“) –
 * avatar and account menu of the demo version show it instead of the local profile's name; not one of the friends in the data.
 */
export const DEMO_PROFILE_NAME = 'Mia';

/** The marker as the app reads it: `neu` = the stamp of a start with „neu“ (the server's start time), null without. */
export interface DemoMarker {
  neu: string | null;
}

/** kennung.json: format 1, the name of the data set and the week it was written for. */
export interface DemoKennung {
  format: 1;
  kennung: string;
  anker: IsoWeek;
}

export type DemoPlan = 'load' | 'keep' | 'none';

const WEEK_MS = 7 * 86_400_000;

/** Fields that hold a time stamp (Millis) in any list of the bundle. */
const STAMP_KEYS = new Set(['createdAt', 'updatedAt', 'doneAt', 'exportedAt']);

/** The marker from the global the server set; anything else (none, a wrong shape) = no marker. */
export function parseDemoMarker(value: unknown): DemoMarker | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const neu = (value as { neu?: unknown }).neu;
  if (neu === null || neu === undefined) return { neu: null };
  if (typeof neu === 'number' && Number.isFinite(neu)) return { neu: String(neu) };
  if (typeof neu === 'string' && neu.length > 0 && neu.length <= 40) return { neu };
  return undefined;
}

/** AD-E10: with the marker no sync starts – the example data never reach a sync target. */
export function demoBlocksSync(marker: DemoMarker | undefined): boolean {
  return marker !== undefined;
}

/**
 * AD-E7: what the start does with the data set. Without the marker always 'none'. With it 'load' while no data set is stored
 * (the first start, also after a failed first load and over a store that was there before) and for a new stamp `neu`; else
 * 'keep' – the stored state stays (F5, a restart without „neu“). A newer data set of a later version comes only with „neu“.
 */
export function demoPlan({ marker, storedKennung, storedStamp }: { marker: DemoMarker | undefined; storedKennung: string | undefined; storedStamp: string | undefined }): DemoPlan {
  if (!marker) return 'none';
  if (!storedKennung) return 'load';
  if (marker.neu !== null && marker.neu !== (storedStamp ?? '')) return 'load';
  return 'keep';
}

/** kennung.json, checked; throws a German message for the toast. */
export function parseDemoKennung(text: string): DemoKennung {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('kennung.json ist kein gültiges JSON');
  }
  const k = raw as Partial<DemoKennung> | null;
  if (!k || typeof k !== 'object' || k.format !== 1) throw new Error('kennung.json hat ein unbekanntes Format');
  if (typeof k.kennung !== 'string' || !/^beispiel-[a-z0-9-]{1,60}$/.test(k.kennung)) throw new Error('kennung.json nennt keine Kennung');
  if (typeof k.anker !== 'string' || !isIsoWeek(k.anker)) throw new Error('kennung.json nennt keine Ankerwoche');
  return { format: 1, kennung: k.kennung, anker: k.anker };
}

/** The pictures of the data set: id, type and path next to daten.json (`assets/<id>.<ending>`, assetPath). */
export function demoAssetPaths(bundle: Pick<ExportBundle, 'assets'>): { id: Id; mime: string; path: string }[] {
  return bundle.assets.map((a) => ({ id: a.id, mime: a.mime, path: assetPath(a.id, a.mime) }));
}

/** A date or week value moved by `weeks`; any other text as it is. */
function shiftValue(s: string, weeks: number): string {
  if (isIsoDate(s)) return addDays(s, 7 * weeks);
  if (isIsoWeek(s)) return addWeeks(s, weeks);
  return s;
}

/**
 * An id moved by `weeks`: every part after a `~` that is a date or a week (`<seriesId>~<week>`, `<seriesId>~<date>`,
 * `<seriesId>~<from>~2`, a card id that names such an item). The first part is an id of its own and stays.
 */
function shiftId(id: string, weeks: number): string {
  if (!id.includes(SERIES_SEPARATOR)) return id;
  const [head, ...rest] = id.split(SERIES_SEPARATOR);
  return [head, ...rest.map((p) => shiftValue(p, weeks))].join(SERIES_SEPARATOR);
}

/** Every value of `v` moved: dates, weeks and derived ids in strings, time stamps by their key. */
function shiftDeep(v: unknown, weeks: number, key?: string): unknown {
  if (typeof v === 'string') return isIsoDate(v) || isIsoWeek(v) ? shiftValue(v, weeks) : shiftId(v, weeks);
  if (typeof v === 'number') return key !== undefined && STAMP_KEYS.has(key) ? v + weeks * WEEK_MS : v;
  if (Array.isArray(v)) return v.map((x) => shiftDeep(x, weeks));
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = shiftDeep(x, weeks, k);
    return out;
  }
  return v;
}

/**
 * AD-E6: the bundle moved by whole weeks over every list – dates, weeks, derived ids with their references (items, document
 * links, cards, connections, sections, day entries with their moved day) and time stamps. Card ids are made anew from their
 * moved target, connection ids from their moved cards (a hash). 0 weeks = the same content.
 */
export function shiftBundle(bundle: ExportBundle, weeks: number): ExportBundle {
  const moved = shiftDeep(bundle, weeks) as ExportBundle;
  const cardIds = new Map<Id, Id>();
  const canvasCards = moved.canvasCards.map((c) => {
    const id = canvasCardId(c.canvasId, c.kind, c.refId);
    cardIds.set(c.id, id);
    return id === c.id ? c : { ...c, id };
  });
  const canvasEdges = moved.canvasEdges.map((e) => {
    const fromCardId = cardIds.get(e.fromCardId) ?? e.fromCardId;
    const toCardId = cardIds.get(e.toCardId) ?? e.toCardId;
    return { ...e, id: canvasEdgeId(e.canvasId, fromCardId, toCardId), fromCardId, toCardId };
  });
  return { ...moved, canvasCards, canvasEdges };
}

/** The day a routine's day entry is about (its moved day where it was moved), or undefined for an entry of a whole week. */
function entryDay(d: ExportBundle['recurrenceDays'][number]): IsoDate | undefined {
  if (d.movedDate !== undefined) return d.movedDate;
  return isIsoDate(d.key) ? d.key : undefined;
}

const clamp = (t: number, now: Millis) => Math.min(t, now);

/**
 * AD-E6, the day rule after the move: a routine check only before today (a check on today or later is taken back; an entry
 * left with nothing goes), a task dated today or later, of a later week or checked after now is open, and no time stamp lies
 * after `now`. Appointments never carry a check.
 */
export function settleForToday(bundle: ExportBundle, today: IsoDate, now: Millis): ExportBundle {
  const week = isoWeekOf(today);
  const items = bundle.items.map((it) => {
    const later = it.date !== undefined ? it.date >= today : compareWeeks(it.week, week) > 0;
    const open = it.doneAt !== undefined && (later || it.doneAt > now || it.kind === 'event');
    const { doneAt: _done, ...rest } = it;
    const base = open ? rest : it;
    return { ...base, createdAt: clamp(base.createdAt, now), updatedAt: clamp(base.updatedAt, now) };
  });
  const recurrenceDays = bundle.recurrenceDays.flatMap((d) => {
    const day = entryDay(d);
    const lateWeek = isIsoWeek(d.key) && compareWeeks(d.key, week) >= 0;
    const takeBack = d.doneAt !== undefined && ((day !== undefined && day >= today) || lateWeek || d.doneAt > now);
    if (!takeBack) return [{ ...d, updatedAt: clamp(d.updatedAt, now) }];
    const { doneAt: _done, ...rest } = d;
    const left = rest.skipped === true || rest.movedDate !== undefined || rest.movedStart !== undefined || rest.movedTimeRangeId !== undefined;
    return left ? [{ ...rest, updatedAt: clamp(rest.updatedAt, now) }] : [];
  });
  const stamped = <T extends { createdAt: Millis; updatedAt: Millis }>(list: readonly T[]): T[] =>
    list.map((r) => (r.createdAt > now || r.updatedAt > now ? { ...r, createdAt: clamp(r.createdAt, now), updatedAt: clamp(r.updatedAt, now) } : r));
  return {
    ...bundle,
    exportedAt: clamp(bundle.exportedAt, now),
    columns: stamped(bundle.columns),
    items,
    documents: stamped(bundle.documents),
    canvases: stamped(bundle.canvases),
    canvasCards: stamped(bundle.canvasCards),
    assets: stamped(bundle.assets),
    labels: stamped(bundle.labels),
    recurrences: stamped(bundle.recurrences),
    recurrenceDays,
    canvasEdges: stamped(bundle.canvasEdges),
  };
}

/**
 * r13-ad3 (R13-AD2-B1): words that bind a text to a fixed day of the year (holidays, feasts, months, „24.12.“). The data set
 * moves by whole weeks and holds none of them (tests/unit/demoData.test.ts, tests/web/werbung.spec.ts).
 */
export const FIXED_DATE_WORDS =
  /Heiligabend|Weihnacht|Christ(?:baum|kind|tag|mette)|Stefani|Silvester|Neujahr|Advent|Nikolaus|Krampus|Dreikönig|Feiertag|Oster|Pfingst|Fronleichnam|Halloween|Allerheiligen|Fasching|Valentin|Muttertag|Vatertag|\b(?:Jänner|Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)\b|\d{1,2}\.\s?\d{1,2}\./;

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Easter Sunday of a Gregorian year (anonymous Gregorian algorithm, Meeus/Jones/Butcher). */
export function easterSunday(year: number): IsoDate {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/**
 * r13-ad3 (R13-AD2-B1): the days off of a year in Austria – the 13 public holidays and the two days most people have off,
 * 24 and 31 December (Auftrag AD3: „8.12., 24. bis 26.12., 31.12., 1.1., 6.1.“).
 */
export function daysOffInAustria(year: number): Set<IsoDate> {
  const easter = easterSunday(year);
  const fixed = ['01-01', '01-06', '05-01', '08-15', '10-26', '11-01', '12-08', '12-24', '12-25', '12-26', '12-31'].map((md) => `${year}-${md}`);
  // Easter Monday, Ascension, Whit Monday, Corpus Christi
  return new Set([...fixed, ...[1, 39, 50, 60].map((n) => addDays(easter, n))]);
}

/** R13-AD3-B1: the calendar shows two entries of a time range without „+ n weitere“ even on a phone; a move adds no third. */
export const DEMO_RANGE_ROOM = 2;

/**
 * r13-ad3 (R13-AD2-B1, B5): the data set is written for the real calendar of its anchor week; moved by whole weeks, a dated item
 * can land on a day off it was not written for (work on Christmas Day, the weekly shop on St Stephen's Day). Such an item – on a
 * day off now (Sundays aside), not on one at the anchor (`weeks` back) – moves to a working day of its week (Monday to Friday,
 * no day off). R13-AD3-B1: the day is chosen by the place the item takes in the calendar – its time range (by id or clock time,
 * as the day column sorts it) or the all-day row – counting the items there and the runs of a routine with points (Laufen
 * Mo/Mi/Fr): first a day whose place still has room (fewer than DEMO_RANGE_ROOM entries), then the one with the fewest entries
 * that day, the nearest, the earlier; a done one keeps its time of day. What the data set wrote for a day off stays where it
 * lands, and so do the days of a routine with points (its runs are day entries, a run on a holiday is fine) and the cards of a
 * column with weekday compartments (the compartment is their day). Week and id stay.
 */
export function avoidDaysOff(bundle: ExportBundle, weeks: number): ExportBundle {
  if (weeks === 0) return bundle;
  const years = new Map<number, Set<IsoDate>>();
  const isOff = (d: IsoDate) => {
    const y = Number(d.slice(0, 4));
    let set = years.get(y);
    if (!set) years.set(y, (set = daysOffInAustria(y)));
    return set.has(d) && isoWeekday(d) !== 7;
  };
  // the day column's sections in time order; -1 = the all-day row
  const sections = [...bundle.timeRanges].sort((a, b) => minutesOf(a.from) - minutesOf(b.from)).map((t) => ({ id: t.id, fromMin: minutesOf(t.from), toMin: minutesOf(t.to) }));
  const placeOf = (timeRangeId: Id | undefined, start: string | undefined): number => {
    if (timeRangeId !== undefined) return sections.findIndex((s) => s.id === timeRangeId);
    return start !== undefined ? sectionIndexForMinute(sections, minutesOf(start)) : -1;
  };
  const byDay = new Map<IsoDate, number>();
  const byPlace = new Map<string, number>();
  const count = (date: IsoDate, place: number, n: number) => {
    byDay.set(date, (byDay.get(date) ?? 0) + n);
    byPlace.set(`${date}|${place}`, (byPlace.get(`${date}|${place}`) ?? 0) + n);
  };
  for (const it of bundle.items) if (it.date !== undefined) count(it.date, placeOf(it.timeRangeId, it.start), 1);
  // the runs of the routines with points stand in the calendar like items – counted per week, once, where a move needs them
  const series = [...new Set(bundle.recurrences.map((r) => r.seriesId))].map((seriesId) => ({
    seriesId,
    sections: bundle.recurrences.filter((r) => r.seriesId === seriesId),
    days: bundle.recurrenceDays.filter((d) => d.seriesId === seriesId),
  }));
  const counted = new Set<IsoWeek>();
  const countRuns = (week: IsoWeek) => {
    if (counted.has(week)) return;
    counted.add(week);
    for (const s of series) {
      for (const run of calendarDaysOfWeek(s, bundle.items, week, weekDays(week)[0])) {
        const t = run.time;
        count(run.date, t.kind === 'range' ? placeOf(t.timeRangeId, undefined) : t.kind === 'time' ? placeOf(undefined, t.start) : -1, 1);
      }
    }
  };
  const fixedDays = new Set(bundle.columns.filter((c) => c.slotMode === 'weekdays').map((c) => c.id));
  let changed = false;
  const items = bundle.items.map((it) => {
    const d = it.date;
    if (d === undefined || !isOff(d) || isOff(addDays(d, -7 * weeks)) || fixedDays.has(it.columnId)) return it;
    const week = isoWeekOf(d);
    countRuns(week);
    const days = weekDays(week);
    const at = days.indexOf(d);
    const place = placeOf(it.timeRangeId, it.start);
    const load = (x: IsoDate) => byDay.get(x) ?? 0;
    // a place with room counts as empty; a full one by how full it is
    const crowd = (x: IsoDate) => Math.max(byPlace.get(`${x}|${place}`) ?? 0, DEMO_RANGE_ROOM - 1);
    const dist = (x: IsoDate) => Math.abs(days.indexOf(x) - at);
    const to = days
      .slice(0, 5)
      .filter((x) => !isOff(x))
      .sort((x, y) => crowd(x) - crowd(y) || load(x) - load(y) || dist(x) - dist(y) || (x < y ? -1 : 1))[0];
    if (to === undefined) return it;
    count(d, place, -1);
    count(to, place, 1);
    changed = true;
    if (it.doneAt === undefined) return { ...it, date: to };
    const doneAt = it.doneAt + (days.indexOf(to) - at) * 86_400_000;
    return { ...it, date: to, doneAt, updatedAt: Math.max(it.updatedAt, doneAt) };
  });
  return changed ? { ...bundle, items } : bundle;
}

/** The data set for today: moved from its anchor week to the week of `today`, off the days off it was not written for, settled (AD-E6). */
export function demoForToday(bundle: ExportBundle, anchor: IsoWeek, today: IsoDate, now: Millis): ExportBundle {
  const weeks = weeksBetween(anchor, isoWeekOf(today));
  return settleForToday(avoidDaysOff(shiftBundle(bundle, weeks), weeks), today, now);
}
