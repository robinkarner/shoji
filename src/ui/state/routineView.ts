// What a routine card reads from the store (r13-w2, W2 requirements 2 and 5; G2 no. 5): its shape (rows, signs' reserve), its
// face (points, today row) and the signs of the title line (flame, goal). Each selector is cached by reference – a series' lists
// change only when that series changes (recurrenceSlice) – and keeps the old object while the look stays the same (`key`): a
// check renders the one card whose points changed, never its neighbours, never per drag or scroll frame (the store does not
// change then, and a card mounting while the board scrolls finds its face in the cache).

import { routineFace, type RoutineFace, type RoutineNote, routineSigns, type RoutineSigns, weekSection } from '@/core/recurrence/face';
import { hasPoints } from '@/core/recurrence/pattern';
import { seriesStats } from '@/core/recurrence/seriesStats';
import type { Id, IsoDate, IsoWeek, Item, Recurrence, RecurrenceDay } from '@/core/domain/types';
import { routineShapeOf, type RoutineShape, sameRoutineShape } from '@/core/layout/routineCard';

import { type AppState, useAppStore } from './appStore';
import { NO_DAYS } from './recurrenceSlice';

const NO_ITEMS: readonly Item[] = Object.freeze([]) as readonly Item[];

interface ShapeHit {
  sections: readonly Recurrence[];
  currentWeek: IsoWeek;
  shape: RoutineShape | undefined;
}
const shapeCache = new Map<string, ShapeHit>();

/** The shape of the week item of `week` (undefined: no rule – an ordinary card). The board's layout asks routineShapeOf alike. */
export function selectRoutineShape(s: Pick<AppState, 'seriesSections' | 'currentWeek'>, seriesId: Id | undefined, week: IsoWeek): RoutineShape | undefined {
  if (!seriesId) return undefined;
  const sections = s.seriesSections.get(seriesId);
  if (!sections) return undefined;
  const k = `${seriesId}|${week}`;
  const hit = shapeCache.get(k);
  if (hit && hit.sections === sections && hit.currentWeek === s.currentWeek) return hit.shape;
  const shape = routineShapeOf(sections, week, s.currentWeek);
  const kept = hit?.shape && shape && sameRoutineShape(hit.shape, shape) ? hit.shape : shape;
  shapeCache.set(k, { sections, currentWeek: s.currentWeek, shape: kept });
  return kept;
}

export function useRoutineShape(seriesId: Id | undefined, week: IsoWeek): RoutineShape | undefined {
  return useAppStore((s) => selectRoutineShape(s, seriesId, week));
}

interface FaceHit {
  sections: readonly Recurrence[];
  days: readonly RecurrenceDay[];
  today: IsoDate;
  face: RoutineFace;
}
const faceCache = new Map<string, FaceHit>();

/** The face of one week of a series; the same object while its points and today row look the same. */
export function selectRoutineFace(s: Pick<AppState, 'seriesSections' | 'seriesDays' | 'today'>, seriesId: Id, week: IsoWeek): RoutineFace | undefined {
  const sections = s.seriesSections.get(seriesId);
  if (!sections) return undefined;
  const days = s.seriesDays.get(seriesId) ?? NO_DAYS;
  const k = `${seriesId}|${week}`;
  const hit = faceCache.get(k);
  if (hit && hit.sections === sections && hit.days === days && hit.today === s.today) return hit.face;
  const face = routineFace(sections, days, week, s.today);
  const kept = hit && hit.face.key === face.key ? hit.face : face;
  faceCache.set(k, { sections, days, today: s.today, face: kept });
  return kept;
}

export function useRoutineFace(seriesId: Id, week: IsoWeek): RoutineFace | undefined {
  return useAppStore((s) => selectRoutineFace(s, seriesId, week));
}

/**
 * r13-kb2 (KB2-E2): what the week item of `seriesId` in `week` says of its week – „ausgelassen“, „beendet“ or nothing (an
 * ordinary item: no series). A primitive from the cached face: renders only when it changes (the card's spoken name, the
 * details, the calendar's detail card).
 */
export function useRoutineNote(seriesId: Id | undefined, week: IsoWeek): RoutineNote | undefined {
  return useAppStore((s) => (seriesId ? selectRoutineFace(s, seriesId, week)?.note : undefined));
}

/** The week items per series, rebuilt once per item change; a series whose items are the same objects keeps its list. */
let itemsOf: { items: Record<Id, Item> | undefined; bySeries: Map<Id, readonly Item[]> } = { items: undefined, bySeries: new Map() };

export function seriesItems(items: Record<Id, Item>, seriesId: Id): readonly Item[] {
  if (itemsOf.items !== items) {
    const fresh = new Map<Id, Item[]>();
    for (const it of Object.values(items)) {
      if (!it.recurrenceId) continue;
      const list = fresh.get(it.recurrenceId);
      if (list) list.push(it);
      else fresh.set(it.recurrenceId, [it]);
    }
    const bySeries = new Map<Id, readonly Item[]>();
    for (const [sid, list] of fresh) {
      list.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      const old = itemsOf.bySeries.get(sid);
      bySeries.set(sid, old && old.length === list.length && old.every((it, i) => it === list[i]) ? old : list);
    }
    itemsOf = { items, bySeries };
  }
  return itemsOf.bySeries.get(seriesId) ?? NO_ITEMS;
}

/** r13-w4: the week items of a series (the details' grid reads their checks); the same list while they stay the same objects. */
export function useSeriesItems(seriesId: Id): readonly Item[] {
  return useAppStore((s) => seriesItems(s.items, seriesId));
}

interface SignsHit {
  sections: readonly Recurrence[];
  days: readonly RecurrenceDay[];
  items: readonly Item[];
  today: IsoDate;
  signs: RoutineSigns;
}
const signsCache = new Map<Id, SignsHit>();

/**
 * Flame and goal of a series (only shown on the current week's card): from its stats (W-E4, W-E5). A series whose sections all
 * have points takes its checks from day entries only, so its week items do not count (a drop elsewhere computes nothing).
 */
export function selectRoutineSigns(s: Pick<AppState, 'seriesSections' | 'seriesDays' | 'items' | 'today' | 'currentWeek'>, seriesId: Id): RoutineSigns {
  const sections = s.seriesSections.get(seriesId);
  if (!sections) return EMPTY_SIGNS;
  const days = s.seriesDays.get(seriesId) ?? NO_DAYS;
  const items = sections.every((x) => hasPoints(x)) ? NO_ITEMS : seriesItems(s.items, seriesId);
  const hit = signsCache.get(seriesId);
  if (hit && hit.sections === sections && hit.days === days && hit.items === items && hit.today === s.today) return hit.signs;
  const section = weekSection(sections, s.currentWeek);
  const signs = section?.counts ? routineSigns(seriesStats(sections, days, items, s.today), section) : EMPTY_SIGNS;
  const kept = hit && hit.signs.key === signs.key ? hit.signs : signs;
  signsCache.set(seriesId, { sections, days, items, today: s.today, signs: kept });
  return kept;
}

const EMPTY_SIGNS: RoutineSigns = { key: '' };

export function useRoutineSigns(seriesId: Id): RoutineSigns {
  return useAppStore((s) => selectRoutineSigns(s, seriesId));
}

/**
 * The circle of a routine's week item with points outside its today row (W-E11: the pinboard's item card, the tray chip, the
 * details' „Erledigt“, the menus): `today` – today is due in the item's week, the circle switches it and shows today's check;
 * `display` – it shows whether the week is done (the mirror) and takes no press. undefined = an ordinary item.
 */
export type RoutineCircle = { mode: 'today' | 'display'; done: boolean };

/** The circle as one primitive code for a selector ('' = an ordinary item): 't1', 't0', 'd1', 'd0'. */
export function routineCircleCode(s: Pick<AppState, 'seriesSections' | 'seriesDays' | 'today' | 'currentWeek'>, item: Pick<Item, 'recurrenceId' | 'week' | 'doneAt'> | undefined): string {
  if (!item?.recurrenceId) return '';
  const shape = selectRoutineShape(s, item.recurrenceId, item.week);
  if (!shape?.points) return '';
  const t = selectRoutineFace(s, item.recurrenceId, item.week)?.today;
  if (t?.kind === 'check') return t.done ? 't1' : 't0';
  return item.doneAt ? 'd1' : 'd0';
}

export function circleOfCode(code: string): RoutineCircle | undefined {
  if (!code) return undefined;
  return { mode: code[0] === 't' ? 'today' : 'display', done: code[1] === '1' };
}

/** The circle of the item `itemId` (W-E11); renders only when its code changes. */
export function useRoutineCircle(itemId: Id): RoutineCircle | undefined {
  const code = useAppStore((s) => routineCircleCode(s, s.items[itemId]));
  return circleOfCode(code);
}

/** What „Erledigt“ in a menu shows for `item` (W-E11): today's check where the circle switches today, else its done mark. */
export function shownDoneOf(s: Pick<AppState, 'seriesSections' | 'seriesDays' | 'today' | 'currentWeek'>, item: Pick<Item, 'recurrenceId' | 'week' | 'doneAt'>): boolean {
  const c = circleOfCode(routineCircleCode(s, item));
  return c ? c.done : !!item.doneAt;
}
