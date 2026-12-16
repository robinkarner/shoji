// Changing a series (W3 requirements 4 to 6; W-E6 with its question „Nur <Tag> · Ab hier · Ganze Routine“, WDH-08): „Ab hier“
// splits the series where the change starts (splitSeries – same series id, so streak and history go on), „Ganze Routine“ changes
// every section; both then set the changed fields on every week item concerned, also on ones moved by hand (like Google's „Alle
// folgenden“), while note, documents and checks stay. „Nur <Tag>“ is a field of the item with one day, or a move in the day
// entries of a week with points. The title belongs to the series and changes everywhere without a question. Which week items
// to create or remove afterwards is weekPlan's (the store runs it on the result, in the same undo entry). Pure TypeScript,
// deterministic.

import { compareWeeks, daysToDate, isoWeekday, isoWeekOf } from '../domain/isoWeek';
import { canonicalSlotId, type SlotSource } from '../domain/slots';
import { appendKey, cellItems } from '../domain/sortKeys';
import type { Id, IsoDate, IsoWeek, Item, Millis, Recurrence, RecurrenceDay, RecurrencePause, Weekday } from '../domain/types';
import { indexSeries } from './days';
import { dayEntryId, originWeekOf } from './ids';
import { dayOf, governingSpan, hasPoints, isWeekPattern, mondayOfWeek, occurrencesOfSpans, sortSections, spansOf } from './pattern';
import { seriesEndOf } from './editor';
import { clean, countedBefore, type SectionChange, splitSeries, withChange, withoutUndefined } from './splitSeries';
import { patternHasDate, patternTakesTime } from './templates';
import type { SeriesPatch } from './weekPlan';

/** The ways of the question (W-E6): „Nur <Tag>“, „Ab hier“, „Ganze Routine“. */
export type EditWay = 'only' | 'fromHere' | 'whole';

/** End of a series: `{}` = never, else on a date or after n occurrences (G1). */
export interface SeriesEnd {
  until?: IsoDate;
  count?: number;
}

/** What a change of the rule does (the section „Wiederholen“, the toast „Ab hier übernehmen“). */
export interface RuleEdit {
  /** Template (column, compartment, kind, label, time) and pattern fields; a field set to undefined is cleared. */
  change: SectionChange;
  /** New start of the series (Beginn); undefined = unchanged. */
  start?: IsoDate;
  /** New end of the series; undefined = unchanged. */
  end?: SeriesEnd;
  /** „Ab hier“ begins its new rhythm on this day (a moved day of a monthly, yearly or every-n pattern), not at `at`. */
  startOn?: IsoDate;
}

const PATTERN_KEYS = ['unit', 'every', 'weekdays', 'timesPerWeek', 'monthBy'] as const;
const TIME_KEYS = ['timeRangeId', 'start', 'end'] as const;

/** Does the edit touch the pattern, the start or the rhythm (the days of the week items)? An end only decides which weeks are due. */
function movesDays(edit: RuleEdit): boolean {
  return PATTERN_KEYS.some((k) => k in edit.change) || edit.start !== undefined || edit.startOn !== undefined;
}

/**
 * „Hier“ of a week item (W-E6): today when its week is the current one, else the first due day of its week (its original week,
 * W-E10), else that week's Monday.
 */
export function hereOf(sections: readonly Recurrence[], item: Pick<Item, 'id' | 'week'>, today: IsoDate): IsoDate {
  const seriesId = sections[0]?.seriesId ?? '';
  const start = sortSections(sections)[0]?.from;
  const week = originWeekOf(item, seriesId, sections.find((s) => s.id === seriesId)?.from ?? start);
  if (week === isoWeekOf(today)) return today;
  const monday = mondayOfWeek(week);
  const first = occurrencesOfSpans(spansOf(sections), monday, monday + 6)[0];
  return daysToDate(first ? Math.max(first.first, monday) : monday);
}

/**
 * The end on the last section; a paused one keeps its pause and takes the end as the end after it (W-E8). `count` is the rest the
 * last section carries (editSeries turns the series' „nach n Mal“ into it).
 */
function withEnd(s: Recurrence, end: SeriesEnd, now: Millis): Recurrence {
  if (s.pause !== undefined) {
    const pause: RecurrencePause = {};
    if (end.until !== undefined) pause.restUntil = end.until;
    if (end.count !== undefined) pause.restCount = end.count;
    return clean({ ...s, pause, updatedAt: now });
  }
  return clean({ ...s, until: end.until, count: end.count, updatedAt: now });
}

/** What editSeries gives back: whole rows to write, sections that fall away, the day the change governs from, or why not. */
export interface SeriesEditResult {
  put: Recurrence[];
  /** Sections that end before a later start of the whole series (R13-W3-B5): the first one takes over the one governing it. */
  remove: Id[];
  from: IsoDate;
  /** A readable reason why the edit cannot be made (then `put` and `remove` are empty). */
  error?: string;
}

/**
 * A later start of the whole series (R13-W3-B5): the section governing the new start – else the next one after it (a pause), else
 * the last – gives its rule to the first section (its id is the series id, the week of the item the series was made from), which
 * starts there; the sections in between fall away. The start lies in the governing section's days: from the new start; in a pause
 * before the next section: from that section's own start (the pause and its rhythm stay). Undefined: the first section governs.
 */
function startLater(sorted: readonly Recurrence[], start: IsoDate, now: Millis): { first: Recurrence; remove: Id[] } | undefined {
  const spans = spansOf(sorted);
  const startDay = dayOf(start);
  const k = spans.findIndex((sp) => sp.end >= startDay);
  const at = k < 0 ? spans.length - 1 : k;
  if (at <= 0) return undefined;
  const sp = spans[at];
  const first = sorted[0];
  const from = sp.start <= startDay ? start : sp.section.from;
  // r13-g24 (G24-E1): the series' note lives on the first section only – it stays there, a later section's copy is passed over
  const taken = clean({ ...withChange(sp.section, {}, from), id: first.id, from, note: first.note, createdAt: first.createdAt, updatedAt: now });
  return { first: taken, remove: spans.slice(1, at + 1).map((s) => s.section.id) };
}

/** The template change without the pattern keys a time cannot go with (a whole-week pattern carries no time). */
function sectionAfter(s: Recurrence, change: SectionChange, from: IsoDate, now: Millis): Recurrence {
  const next = withChange(s, change, from);
  if (!patternTakesTime(next)) for (const k of TIME_KEYS) delete next[k];
  return clean({ ...next, updatedAt: now });
}

/**
 * The sections after a change „Ab hier“ (from `at`) or „Ganze Routine“ (W-E6): whole rows to write (changed and new ones), and the
 * day from which the change governs. „Ab hier“ with a start later than `at` begins the new rule there (the old one runs until the
 * day before); a start before `at` moves the start of the series. The end always belongs to the last section. Undefined: the
 * series has no section.
 */
export function editSeries(sections: readonly Recurrence[], way: 'fromHere' | 'whole', at: IsoDate, edit: RuleEdit, now: Millis): SeriesEditResult | undefined {
  const sorted = sortSections(sections);
  if (sorted.length === 0) return undefined;
  const byId = new Map(sorted.map((s) => [s.id, s] as const));
  const touched = new Set<Id>();
  const removed = new Set<Id>();
  const put = (s: Recurrence) => {
    byId.set(s.id, s);
    touched.add(s.id);
  };
  // the series' „nach n Mal“ before the edit (R13-W3-B4): sections that fall away keep it
  const total = seriesEndOf(sorted).count;
  const seriesStart = sorted[0].from;
  let from = seriesStart;
  if (way === 'whole') {
    for (const s of sorted) put(sectionAfter(s, edit.change, s.from, now));
  } else {
    let cut = at;
    let startOn = edit.startOn;
    if (edit.start !== undefined && edit.start > at) {
      // a later start „Ab hier“: the new rule from that day, its rhythm counted from there
      cut = edit.start;
      startOn = edit.start;
    }
    // only the start or the end: they belong to the series itself – no split (the same pattern on both sides would be one)
    const needsSplit = Object.keys(edit.change).length > 0 || startOn !== undefined;
    const rows = needsSplit ? splitSeries(sorted, cut, { now, change: edit.change, startOn }) : [];
    if (!needsSplit) from = cut;
    else if (rows) {
      // a whole-week pattern carries no time (validateRecurrence)
      for (const r of rows) put(patternTakesTime(r) ? r : clean({ ...r, timeRangeId: undefined, start: undefined, end: undefined }));
      from = rows[rows.length - 1].from;
    } else {
      // nothing governs `cut` (a pause, after the end): the next section from there – else the last – takes the change in place
      const spans = spansOf(sorted);
      const cutDay = dayOf(cut);
      const target = spans.find((sp) => sp.start > cutDay)?.section ?? spans[spans.length - 1]?.section ?? sorted[sorted.length - 1];
      put(sectionAfter(target, edit.change, target.from, now));
      from = target.from;
    }
  }
  let start = edit.start;
  const startMoves = start !== undefined && (way === 'whole' || start <= at) && start !== seriesStart;
  if (start !== undefined && startMoves) {
    const current = sortSections([...byId.values()]);
    const later = start > seriesStart ? startLater(current, start, now) : undefined;
    if (later) {
      for (const id of later.remove) {
        byId.delete(id);
        touched.delete(id);
        removed.add(id);
      }
      put(later.first);
      start = later.first.from;
    } else {
      const first = byId.get(sorted[0].id)!;
      put(clean({ ...withChange(first, {}, start), from: start, updatedAt: now }));
    }
  }
  // the end: the series' count as given, else the one it had whenever the occurrences before the last section may change (sections
  // fall away, a moved start, „Ganze Routine“ with a new pattern – R13-W3-B7); the last section carries what is left. „Ab hier“
  // keeps it already (splitSeries hands the rest on)
  const keepTotal = total !== undefined && (removed.size > 0 || startMoves || way === 'whole');
  const end = edit.end ?? (keepTotal ? { count: total } : undefined);
  if (end !== undefined) {
    const after = sortSections([...byId.values()]);
    let rest = end.count;
    if (rest !== undefined) {
      const used = countedBefore(after);
      rest -= used;
      if (rest < 1) return { put: [], remove: [], from: seriesStart, error: `Die Serie hatte schon ${used} Vorkommen, „nach … Mal“ muss mehr sein` };
    }
    put(withEnd(after.at(-1)!, { until: end.until, count: rest }, now));
  }
  return { put: [...touched].map((id) => byId.get(id)!), remove: [...removed], from: way === 'whole' ? (start ?? seriesStart) : from };
}

/**
 * Series-wide fields that need no question (W-E6: „Als Routine zählen“, Ziel): every section takes them; without counting there is
 * no goal (W-E5). Only sections that change.
 */
export function editSeriesWide(sections: readonly Recurrence[], fields: Partial<Pick<Recurrence, 'counts' | 'goal'>>, now: Millis): Recurrence[] {
  const out: Recurrence[] = [];
  for (const s of sortSections(sections)) {
    const counts = 'counts' in fields ? (fields.counts ? true : undefined) : s.counts;
    const goal = !counts ? undefined : 'goal' in fields ? fields.goal : s.goal;
    if (counts === s.counts && JSON.stringify(goal) === JSON.stringify(s.goal)) continue;
    out.push(clean({ ...s, counts, goal, updatedAt: now }));
  }
  return out;
}

/** The title of a series (W3 requirement 5): every section; unchanged ones are left out. */
export function retitleSections(sections: readonly Recurrence[], title: string, now: Millis): Recurrence[] {
  return sections.filter((s) => s.title !== title).map((s) => ({ ...s, title, updatedAt: now }));
}

/** Fields of the week items a change concerns. */
export type FollowField = 'column' | 'slot' | 'kind' | 'label' | 'day' | 'time';

/** Which fields of the week items follow an edit. */
export function followFieldsOf(edit: RuleEdit): Set<FollowField> {
  const out = new Set<FollowField>();
  const c = edit.change;
  if ('columnId' in c) out.add('column').add('slot');
  if ('slotId' in c) out.add('slot');
  if ('kind' in c) out.add('kind');
  if ('labelId' in c) out.add('label');
  if (TIME_KEYS.some((k) => k in c)) out.add('time');
  if (movesDays(edit)) out.add('day').add('time').add('slot');
  return out;
}

/** The time a week item of `s` gets on `date`. */
function timeOf(s: Recurrence, date: IsoDate | undefined): Pick<Item, 'timeRangeId' | 'start' | 'end'> {
  if (date === undefined) return {};
  if (s.timeRangeId !== undefined) return { timeRangeId: s.timeRangeId };
  if (s.start !== undefined && s.end !== undefined) return { start: s.start, end: s.end };
  return {};
}

export interface FollowOptions {
  now: Millis;
  slotsOf?: (columnId: Id) => SlotSource;
}

/**
 * Set the changed fields on the week items of the series from `fromWeek` (undefined: all) after its sections changed (W-E6: also on
 * ones moved by hand – a moved day goes back to the pattern's day, a moved week back to its original one; note, documents and
 * checks stay; to an appointment the check goes, U-E10). `items` = all items (a cell change needs the neighbours' sort keys).
 */
export function followItems(sections: readonly Recurrence[], items: readonly Item[], fromWeek: IsoWeek | undefined, fields: ReadonlySet<FollowField>, opts: FollowOptions): SeriesPatch[] {
  const seriesId = sections[0]?.seriesId;
  if (!seriesId || fields.size === 0) return [];
  const own = items.filter((i) => i.recurrenceId === seriesId);
  const idx = indexSeries(seriesId, sections, [], own);
  const all: Item[] = [...items];
  const patches: SeriesPatch[] = [];
  for (const [week, list] of idx.claimants) {
    const item = list[0];
    if (fromWeek !== undefined && compareWeeks(week, fromWeek) < 0) continue;
    const monday = mondayOfWeek(week);
    const occ = occurrencesOfSpans(idx.spans, monday, monday + 6);
    const s = occ.at(-1)?.section ?? governingSpan(idx.spans, monday + 6)?.section;
    if (!s) continue;
    const after: Partial<Item> = {};
    if (fields.has('column') && item.columnId !== s.columnId) after.columnId = s.columnId;
    if (fields.has('kind') && item.kind !== s.kind) {
      after.kind = s.kind;
      if (s.kind === 'event' && item.doneAt !== undefined) after.doneAt = undefined;
    }
    if (fields.has('label') && item.labelId !== s.labelId) after.labelId = s.labelId;
    let date = item.date;
    if (fields.has('day')) {
      if (patternHasDate(s)) {
        const own = occ.find((o) => o.section === s && o.date !== undefined);
        if (own?.date !== undefined) date = own.date;
      } else date = undefined;
      if (date !== item.date) after.date = date;
      if (item.week !== week && (date === undefined || isoWeekOf(date) === week)) after.week = week;
    }
    if (fields.has('time') || fields.has('day')) {
      const t = date !== undefined && patternTakesTime(s) ? timeOf(s, date) : {};
      for (const k of TIME_KEYS) if (item[k] !== t[k]) after[k] = t[k];
    }
    const columnId = after.columnId ?? item.columnId;
    if (fields.has('slot')) {
      const slotId = opts.slotsOf ? canonicalSlotId(date, opts.slotsOf(columnId), s.slotId) : s.slotId;
      if (slotId !== item.slotId) after.slotId = slotId;
    }
    const weekNow = after.week ?? item.week;
    if (columnId !== item.columnId || weekNow !== item.week) after.sortKey = appendKey(cellItems(all, weekNow, columnId, item.id));
    const keys = Object.keys(after) as (keyof Item)[];
    if (keys.length === 0) continue;
    const before: Partial<Item> = {};
    for (const k of keys) (before as Record<string, unknown>)[k] = item[k];
    before.updatedAt = item.updatedAt;
    after.updatedAt = opts.now;
    patches.push({ itemId: item.id, before, after });
    const moved = { ...item, ...after };
    const at = all.findIndex((i) => i.id === item.id);
    if (at >= 0) all[at] = moved;
  }
  return patches;
}

/**
 * „Nur diese Woche“ for the time of a week with points (W3 requirement 4: a move in the day entries): every due day of `week` takes
 * the time (clock time or time range; none = the rule's again). Only rows that change.
 */
export function weekTimeMoves(sections: readonly Recurrence[], days: readonly RecurrenceDay[], week: IsoWeek, time: Pick<Item, 'timeRangeId' | 'start' | 'end'>, now: Millis): RecurrenceDay[] {
  const seriesId = sections[0]?.seriesId;
  if (!seriesId) return [];
  const monday = mondayOfWeek(week);
  const byKey = new Map(days.filter((d) => d.seriesId === seriesId).map((d) => [d.key, d] as const));
  const out: RecurrenceDay[] = [];
  for (const o of occurrencesOfSpans(spansOf(sections), monday, monday + 6)) {
    if (o.date === undefined || !hasPoints(o.section)) continue;
    const prior = byKey.get(o.date);
    const rule = timeOf(o.section, o.date);
    const same = rule.timeRangeId === time.timeRangeId && rule.start === time.start && rule.end === time.end;
    const next: RecurrenceDay = withoutUndefined<RecurrenceDay>({
      ...(prior ?? { id: dayEntryId(seriesId, o.date), seriesId, key: o.date }),
      movedStart: same ? undefined : time.start,
      movedEnd: same ? undefined : time.end,
      movedTimeRangeId: same ? undefined : time.timeRangeId,
      updatedAt: now,
    });
    if (prior && prior.movedStart === next.movedStart && prior.movedEnd === next.movedEnd && prior.movedTimeRangeId === next.movedTimeRangeId) continue;
    if (!prior && same) continue;
    out.push(next);
  }
  return out;
}

/** The fields of a week item a change at the card concerns (W-E6 first row): column, compartment, day, time. */
export function cardChangeConcerns(before: Pick<Item, 'columnId' | 'slotId' | 'date' | 'start' | 'end' | 'timeRangeId'>, after: Pick<Item, 'columnId' | 'slotId' | 'date' | 'start' | 'end' | 'timeRangeId'>): boolean {
  return before.columnId !== after.columnId || before.slotId !== after.slotId || before.date !== after.date || before.start !== after.start || before.end !== after.end || before.timeRangeId !== after.timeRangeId;
}

/**
 * „Ab hier übernehmen“ after a change at the card (W3 requirement 6): the same change as a rule edit from here. Column and
 * compartment as they are now; a time as it is now (none without a day); a day: a weekday pattern takes the new weekday from the
 * first changed day of that week, a monthly, yearly or every-n pattern begins its rhythm on the new day. Undefined: nothing to
 * take over (a week with points changes no day here; a day removed from a pattern that needs one).
 */
export function editFromCardChange(sections: readonly Recurrence[], before: Item, after: Item, here: IsoDate): { edit: RuleEdit; at: IsoDate } | undefined {
  const seriesId = sections[0]?.seriesId;
  if (!seriesId) return undefined;
  const monday = mondayOfWeek(before.week);
  const occ = occurrencesOfSpans(spansOf(sections), monday, monday + 6);
  const s = occ.at(-1)?.section ?? governingSpan(spansOf(sections), monday + 6)?.section;
  if (!s) return undefined;
  const change: SectionChange = {};
  let at = here;
  let startOn: IsoDate | undefined;
  if (after.columnId !== before.columnId) {
    change.columnId = after.columnId;
    change.slotId = after.slotId;
  } else if (after.slotId !== before.slotId) change.slotId = after.slotId;
  const timeChanged = after.start !== before.start || after.end !== before.end || after.timeRangeId !== before.timeRangeId;
  if (after.date !== before.date && !hasPoints(s)) {
    // the change covers every day of here's week it touches (the old day, the new one, here) – never an earlier week
    const week = isoWeekOf(here);
    const earliest = [here, before.date, after.date].filter((d): d is IsoDate => d !== undefined && isoWeekOf(d) === week).sort()[0];
    if (s.unit === 'week' && (isWeekPattern(s) ? s.timesPerWeek === undefined : (s.weekdays?.length ?? 0) <= 1)) {
      // the weekday of a weekly pattern, or a day for a week without one (and none: a week without a fixed day again)
      change.weekdays = after.date !== undefined ? [isoWeekday(after.date) as Weekday] : undefined;
      at = earliest;
      if (after.date === undefined) for (const k of TIME_KEYS) change[k] = undefined;
    } else if (after.date !== undefined) {
      at = earliest < after.date ? earliest : after.date;
      startOn = after.date;
    } else if (!timeChanged && Object.keys(change).length === 0) return undefined;
  }
  if (timeChanged && after.date !== undefined && !('weekdays' in change && change.weekdays === undefined)) {
    change.timeRangeId = after.timeRangeId;
    change.start = after.timeRangeId === undefined ? after.start : undefined;
    change.end = after.timeRangeId === undefined ? after.end : undefined;
  }
  if (Object.keys(change).length === 0 && startOn === undefined) return undefined;
  const edit: RuleEdit = { change };
  if (startOn !== undefined) edit.startOn = startOn;
  return { edit, at };
}
