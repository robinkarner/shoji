// The sorting packs of the calendar's day lists (r13-kd6b, Auftrag runde13-los-m Paket KD6b requirements 3 and 4): every collapsed
// section of the visible page and every all-day cell of it is one pack (sectionReflow.ts), keyed by day and range (sectionPackId,
// allDayPackId). Its rest geometry comes from the same block heights the day column draws (compactItemSize at sectionSlotWidth with
// the section's title cap, as Calendar's landing places; the all-day cell's form from allDayCellLayout) – no measuring. Published to
// the drag controller (`sectionPacks`) when items, widths, ranges or the title font change; never per frame, never a render. The
// plan beside it (ids per pack, each item's place and sorting group) is what the drop and the keyboard save by. R13-KD6B-B4: a
// section the day column shows open over the bands below it (openSections.ts) is a pack of all its blocks, and its card is the
// drag's hit area there (`openSections`/`openHeights`: over the card the target is that section, not the band beneath).
// `insertsFor` gives the sections an item from elsewhere takes an index in (sectionInsertPack), computed at the lift with the
// item's height there.

import { useCallback, useEffect, useRef } from 'react';

import type { Id, IsoDate, Item, Label } from '@/core/domain/types';
import { allDayGroupKey, hourRowMeta } from '@/core/layout/calendarOrder';
import { compactShowsTime } from '@/core/layout/compactBlock';
import { sectionBox, sectionMembers, sectionSlotWidth, sectionTitleCap } from '@/core/layout/rangeSections';
import { allDayPackId, groupRun, sectionInsertPack, sectionPackGeometry, sectionPackId } from '@/core/layout/sectionReflow';
import type { TimeRangeLayout } from '@/core/layout/timeRangeLayout';
import { TRAY_FLOW, TRAY_LIST, type TrayPackGeometry, trayPackGeometry } from '@/core/layout/trayReflow';

import { ALL_DAY_GAP, allDayCellLayout, compactItemSize, RANGE_SECTION_METRICS, rangeNameFits } from './DayColumn';
import { type OpenSection, useOpenSections } from './openSections';
import { isRoutineDay } from './routineDays';
import type { CalendarDragController } from './useCalendarDrag';
import type { SectionInsert } from './useSortDrag';

export interface SectionPacksInput {
  /** The section view is on (time ranges shown in the day body). */
  enabled: boolean;
  sections: TimeRangeLayout['sections'];
  /** The visible page's dates (dayIndex order). */
  days: readonly IsoDate[];
  /** The items per date (Calendar dayItems; the all-day row shows `allDay`, the day body `timed`). */
  dayItems: ReadonlyMap<IsoDate, { allDay: readonly Item[]; timed: readonly Item[] }>;
  columnWidth: number;
  touch: boolean;
  docCounts: ReadonlyMap<Id, number>;
  labels: ReadonlyMap<Id, Label>;
  /** The all-day row: open (all one below the other), stacked (narrow columns), its title lines, the hour view's range names. */
  allDay: { expanded: boolean; stacked: boolean; rowLines: number; rangeNames?: ReadonlyMap<Id, string> };
  /** Changes once the title font has arrived (the heights anew). */
  measureEpoch: number;
  /** R13-KD6B-B4: the sections open over the bands, per date (openSections.ts; the hook reads the store itself). */
  open?: Readonly<Record<IsoDate, OpenSection>>;
}

/** An item's place in its list: its pack, its slot there, the sortable run [lo, hi) of its group and the group's key. */
export interface ListPlace {
  pack: string;
  slot: number;
  lo: number;
  hi: number;
  key: string;
}

/** A pack's list: the shown ids in slot order, the whole list in its order (also behind „+ n weitere“) and each item's group. */
export interface ListPack {
  ids: Id[];
  all: readonly Item[];
  keys: readonly (string | null)[];
}

export interface ListPlan {
  geometry: Record<string, TrayPackGeometry>;
  packs: Map<string, ListPack>;
  places: Map<string, ListPlace>;
  /** R13-KD6B-B4: per visible day the section open over the bands (−1 none) and its card's height (CalendarHitGeometry). */
  openSections: number[];
  openHeights: number[];
  /**
   * R13-KD6B-B4 (requirement 5): per day · section where the „+ n weitere“ zone of a collapsed full section starts, from the
   * section's top (−1 = not full or open) – resting there during a drag opens the section (useCalendarDrag MORE_DWELL_MS).
   */
  moreTops: number[];
}

/**
 * R13-KD6B-B4: section `id` is open and its card laid out (a height). Before that its hidden blocks are not mounted yet – an offset
 * written then would find them at their first value, which never springs (listShift springShift), and they would stand under the
 * landing place; so the lists count it open from the card's layout on (the next plan, a frame or two after the click or the rest).
 */
function openLaidOut(open: OpenSection | undefined, id: Id): boolean {
  return open !== undefined && open.id === id && open.height > 0;
}

/** The bottom of a pack's laid-out blocks, relative to its first block. */
function packBottom(p: TrayPackGeometry): number {
  let b = 0;
  for (let k = 0; k < p.count; k++) b = Math.max(b, p.ys[k] + p.hs[k]);
  return b;
}

const sizeOf = (o: Pick<SectionPacksInput, 'docCounts' | 'labels'>, it: Item, slot: number, cap: number | undefined, meta = false) =>
  compactItemSize(it, slot, { docs: (o.docCounts.get(it.id) ?? 0) > 0, labels: o.labels, cap, meta }).height;

/** One pack of the plan: its shown items `shown` (a prefix of `all`), each item's group key and the places of the sortable ones. */
function addPack(plan: ListPlan, pack: string, p: TrayPackGeometry, all: readonly Item[], shown: number, keys: readonly (string | null)[]): void {
  const ids = all.slice(0, shown).map((it) => it.id);
  plan.geometry[pack] = p;
  plan.packs.set(pack, { ids, all, keys });
  const shownKeys = keys.slice(0, shown);
  ids.forEach((id, slot) => {
    const run = groupRun(shownKeys, slot);
    const key = shownKeys[slot];
    if (run && key !== null) plan.places.set(`${pack}|${id}`, { pack, slot, lo: run.lo, hi: run.hi, key });
  });
}

/** The plan of the visible page (pure: the same heights and forms as DayColumn's Body and AllDay). */
export function listPlanOf(o: Omit<SectionPacksInput, 'measureEpoch'>): ListPlan {
  const m = RANGE_SECTION_METRICS;
  const plan: ListPlan = {
    geometry: {},
    packs: new Map(),
    places: new Map(),
    openSections: o.days.map(() => -1),
    openHeights: o.days.map(() => 0),
    moreTops: new Array<number>(o.enabled ? o.days.length * o.sections.length : 0).fill(-1),
  };
  o.days.forEach((date, d) => {
    const day = o.dayItems.get(date);
    if (o.enabled) {
      const members = sectionMembers(day?.timed ?? [], o.sections);
      const openOne = o.open?.[date];
      o.sections.forEach((s, i) => {
        const list = members[i] ?? [];
        if (list.length === 0) return;
        const slot = sectionSlotWidth(o.columnWidth, list.length, m);
        const heights = list.map((it) => sizeOf(o, it, slot, sectionTitleCap(s.height, list.length, compactShowsTime(!!(it.start && it.end), slot), m)));
        // R13-KD6B-B4: open (DayColumn Body: the open one while not all fit) = all its blocks, the card reaches below the band –
        // once its card is laid out (openLaidOut): its blocks are mounted then, a block that appears takes its offset by a spring
        const open = openLaidOut(openOne, s.id) && sectionBox(heights, o.columnWidth, s.height, m).fit < list.length;
        const p = sectionPackGeometry(heights, o.columnWidth, open ? Number.POSITIVE_INFINITY : s.height, m);
        if (open && openOne) {
          plan.openSections[d] = i;
          plan.openHeights[d] = openOne.height;
        }
        // requirement 5: a collapsed full section's „+ n weitere“ zone starts below its last shown block
        if (!open && p.count < list.length) plan.moreTops[d * o.sections.length + i] = m.padTop + packBottom(p);
        // clock-time and routine blocks lead the section and do not sort (DayColumn sectionSortGroup)
        addPack(plan, sectionPackId(date, s.id), p, list, p.count, list.map((it) => (it.start || isRoutineDay(it) ? null : 's')));
      });
    }
    // the all-day cell (r13-kd6b, KD6b-E1/E3): side by side a one-line flow, open or stacked a list
    const row = day?.allDay ?? [];
    if (row.length === 0) return;
    const a = o.allDay;
    const cell = allDayCellLayout(o.columnWidth, row.length, a.expanded, a.stacked, o.touch, a.rangeNames !== undefined ? 'hours' : 'ranges');
    const shown = row.slice(0, cell.shown);
    const heights = shown.map((it) => {
      const meta = hourRowMeta(it, a.rangeNames, a.expanded ? undefined : a.rowLines, rangeNameFits(cell.slotWidth)).line;
      return sizeOf(o, it, cell.slotWidth, a.expanded ? undefined : Math.max(1, a.rowLines - (meta ? 1 : 0)), meta);
    });
    const p = trayPackGeometry(cell.column ? TRAY_LIST : TRAY_FLOW, shown.map(() => cell.slotWidth), heights, ALL_DAY_GAP, Number.POSITIVE_INFINITY);
    addPack(plan, allDayPackId(date), p, row, shown.length, row.map((it) => allDayGroupKey(it, isRoutineDay(it))));
  });
  return plan;
}

/**
 * r13-kd6b (requirement 3): the sections of the visible page an item `dragged` (as it stands after a drop without a clock time)
 * takes an index in – per day · sections + section, null where its landing place stays (sectionInsertPack). The section's first
 * block stands at (padX, section top + padTop) in the day column's content, as rangeDockRect lays it out.
 */
export function sectionInsertsOf(o: Omit<SectionPacksInput, 'measureEpoch' | 'allDay' | 'touch'>, dragged: Item | undefined, sectionTops: readonly number[]): (SectionInsert | null)[] {
  const m = RANGE_SECTION_METRICS;
  const n = o.sections.length;
  const out: (SectionInsert | null)[] = new Array<SectionInsert | null>(o.days.length * n).fill(null);
  if (!o.enabled || !dragged || n === 0) return out;
  o.days.forEach((date, d) => {
    const members = sectionMembers((o.dayItems.get(date)?.timed ?? []).filter((it) => it.id !== dragged.id), o.sections);
    o.sections.forEach((s, i) => {
      const list = members[i] ?? [];
      const slot = sectionSlotWidth(o.columnWidth, list.length, m);
      const heights = list.map((it) => sizeOf(o, it, slot, sectionTitleCap(s.height, list.length, compactShowsTime(!!(it.start && it.end), slot), m)));
      const dragH = sizeOf(o, dragged, sectionSlotWidth(o.columnWidth, list.length + 1, m), sectionTitleCap(s.height, list.length + 1, false, m));
      // R13-KD6B-B4: a section open over the bands has room for all – the item takes an index there too
      const open = openLaidOut(o.open?.[date], s.id) && sectionBox(heights, o.columnWidth, s.height, m).fit < list.length;
      const p = sectionInsertPack(heights, dragH, o.columnWidth, open ? Number.POSITIVE_INFINITY : s.height, m);
      const lo = list.filter((it) => it.start || isRoutineDay(it)).length;
      if (p) out[d * n + i] = { id: sectionPackId(date, s.id), p, lo, x: m.padX, y: (sectionTops[i] ?? 0) + m.padTop };
    });
  });
  return out;
}

/**
 * The order of a list now, from the shown items (no measuring): a section's members, an all-day cell's row. undefined = no such
 * list. A sort waits until it changed (useListSort).
 */
export function listOrderOf(dayItems: SectionPacksInput['dayItems'], sections: readonly TimeRangeLayout['sections'][number][], pack: string): Id[] | undefined {
  const [kind, date, rangeId] = pack.split('|');
  const day = dayItems.get(date);
  if (kind === 'a') return (day?.allDay ?? []).map((it) => it.id);
  if (kind !== 's') return undefined;
  const index = sections.findIndex((s) => s.id === rangeId);
  return index < 0 ? undefined : (sectionMembers(day?.timed ?? [], sections)[index] ?? []).map((it) => it.id);
}

const EMPTY_PLAN: ListPlan = { geometry: {}, packs: new Map(), places: new Map(), openSections: [], openHeights: [], moreTops: [] };

/**
 * Changes closer together than this (ms) are coalesced: the first one builds the plan at once, the rest once they rest. Grund: the
 * plan measures titles at the column width – a glide of the details panel changes that width every frame for about 300 ms, and the
 * work in each frame made the calendar render more often (r13-g6: 16–18 instead of at most 15); a single change (a drop, paging,
 * the load) is planned at once.
 */
const PLAN_SETTLE_MS = 120;

/**
 * The plan of the visible page, published to the controller after the data, widths or the title font changed – after the paint,
 * a burst of changes once (PLAN_SETTLE_MS), never in a render. Read at a lift, a drop and a key only (`planRef`); `insertsFor` gives
 * the inserts of a lifted item (Calendar docksFor).
 */
export function useSectionPacks(drag: Pick<CalendarDragController, 'publish'>, input: SectionPacksInput) {
  const { enabled, sections, days, dayItems, columnWidth, touch, docCounts, labels, measureEpoch } = input;
  const { expanded, stacked, rowLines, rangeNames } = input.allDay;
  const publish = drag.publish;
  const planRef = useRef<ListPlan>(EMPTY_PLAN);
  const lastPlan = useRef(0);
  // R13-KD6B-B4: the latest build – a section opened or closed (or its card laid out anew) plans again at once, no render here
  const buildRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    void measureEpoch;
    const build = () => {
      lastPlan.current = Date.now();
      const open = useOpenSections.getState().open;
      const plan = listPlanOf({ enabled, sections, days, dayItems, columnWidth, touch, docCounts, labels, allDay: { expanded, stacked, rowLines, rangeNames }, open });
      planRef.current = plan;
      publish({ sectionPacks: plan.geometry, openSections: plan.openSections, openHeights: plan.openHeights, moreTops: plan.moreTops });
    };
    buildRef.current = build;
    if (Date.now() - lastPlan.current >= PLAN_SETTLE_MS) {
      build();
      return undefined;
    }
    lastPlan.current = Date.now();
    const timer = setTimeout(build, PLAN_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [publish, enabled, sections, days, dayItems, columnWidth, touch, docCounts, labels, expanded, stacked, rowLines, rangeNames, measureEpoch]);
  useEffect(
    () =>
      useOpenSections.subscribe((s, prev) => {
        if (s.open !== prev.open) buildRef.current();
      }),
    [],
  );
  // the calendar leaves: its open sections close (as the day columns' own state did before)
  useEffect(() => () => useOpenSections.setState({ open: {} }), []);
  const insertsFor = useCallback(
    (dragged: Item | undefined, sectionTops: readonly number[]) =>
      sectionInsertsOf({ enabled, sections, days, dayItems, columnWidth, docCounts, labels, open: useOpenSections.getState().open }, dragged, sectionTops),
    [enabled, sections, days, dayItems, columnWidth, docCounts, labels],
  );
  return { planRef, insertsFor };
}
