// The source of the day plan's rows (r14-tp3, Auftrag runde14-1.1-tagesplan Paket TP3 requirements 1, 2 and 5; „Für alle Pakete“ 7):
// one object per shown day that reads the store and the day's clock (dayNow.ts) and hands out the timeline's rows and the list
// „Heute ohne Uhrzeit“. Each row of the view subscribes to its own row (useDayRow, useLooseEntry) – the rows keep their objects
// while they show the same (core/dayplan/dayRows shareRows), so a check renders its own row, a tick of the clock the now line and
// the running block, and the list of keys (the rail itself) only when rows come, go or change places.
// Quiet in the background: while the day plan is hidden (`setActive(false)`) a change anywhere reads nothing and wakes nobody; shown
// again, the source reads once in the same commit (useDaySource's layout effect) – as the head does (useDayHead).
// The prototype (Zweig varianten/tagesplan, 5399ce25, DayPlanA2.tsx DayBody) subscribed the whole day once and rendered every row on
// any change of the store; corrected here as TP3 requirement 1 asks („schmale Store-Abos“).

import { createContext, use, useLayoutEffect, useMemo, useSyncExternalStore } from 'react';

import { dayClock, type DayEntry, type RoutineDay } from '@/core/dayplan/dayEntry';
import { dayParts } from '@/core/dayplan/dayParts';
import { keysOf, shareEntries, shareRows } from '@/core/dayplan/dayRows';
import { type DayRow, timelineRows } from '@/core/dayplan/timeline';
import { isoWeekOf } from '@/core/domain/isoWeek';
import type { Id, IsoDate, Item } from '@/core/domain/types';
import { type RoutineDayItem, routineDaysOf, weekItemInDays } from '@/ui/calendar/routineDays';
import { type AppState, selectVisibleColumns, useAppStore } from '@/ui/state/appStore';

import { routineDayOf } from './dayHeadData';
import { dayNowMinute, subscribeDayNow } from './dayNow';

/** What the view shows of one day. */
export interface DayModel {
  rows: readonly DayRow[];
  byKey: ReadonlyMap<string, DayRow>;
  /** The rows' keys in order, one string (keysOf). */
  rowKeys: string;
  loose: readonly DayEntry[];
  looseById: ReadonlyMap<Id, DayEntry>;
  looseKeys: string;
}

const EMPTY: DayModel = { rows: [], byKey: new Map(), rowKeys: '', loose: [], looseById: new Map(), looseKeys: '' };

/** One RoutineDay object per cached routine day item of the calendar (routineDaysOf keeps it while it looks the same). */
const dayOfItem = new WeakMap<RoutineDayItem, RoutineDay>();
const itemOfDay = new WeakMap<RoutineDay, RoutineDayItem>();

function sharedRoutineDay(it: RoutineDayItem): RoutineDay {
  let d = dayOfItem.get(it);
  if (!d) {
    d = routineDayOf(it);
    dayOfItem.set(it, d);
    itemOfDay.set(d, it);
  }
  return d;
}

/** The calendar's routine day item behind a day entry's routine day (its series, key and week item). */
export function routineItemOf(d: RoutineDay | undefined): RoutineDayItem | undefined {
  return d ? itemOfDay.get(d) : undefined;
}

/** What the day reads of the store and the clock: while each is the same, nothing is computed again. */
function inputsOf(s: AppState, day: IsoDate): readonly unknown[] {
  return [s.items, s.seriesSections, s.seriesDays, s.columns, s.settings.hiddenColumnIds, s.settings.hideDone, s.timeRanges, s.today, day === s.today ? dayNowMinute() : -1];
}

const sameList = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** The day `day` as the store holds it now; every row and entry that shows the same as in `prev` keeps its object. */
function modelOf(prev: DayModel, s: AppState, day: IsoDate): DayModel {
  const routine = routineDaysOf(s, [isoWeekOf(day)]);
  const routineDays: RoutineDay[] = [];
  for (const list of routine.byDate.values()) for (const it of list) routineDays.push(sharedRoutineDay(it));
  const parts = dayParts({
    day,
    today: s.today,
    items: Object.values(s.items) as Item[],
    routineDays,
    columns: selectVisibleColumns(s),
    ranges: s.timeRanges,
    showDone: !s.settings.hideDone,
    inDays: (it) => weekItemInDays(s, it),
  });
  const rows = shareRows(prev.rows, timelineRows(parts, s.timeRanges, dayClock(day, s.today, dayNowMinute())));
  const loose = shareEntries(prev.loose, parts.loose);
  return {
    rows,
    byKey: new Map(rows.map((r) => [r.key, r] as const)),
    rowKeys: keysOf(rows),
    loose,
    looseById: new Map(loose.map((e) => [e.id, e] as const)),
    looseKeys: loose.map((e) => e.id).join('\n'),
  };
}

export class DaySource {
  readonly day: IsoDate;
  private active = false;
  private model: DayModel = EMPTY;
  private inputs: readonly unknown[] | null = null;
  private readonly listeners = new Set<() => void>();
  private off: (() => void) | null = null;

  constructor(day: IsoDate) {
    this.day = day;
  }

  /** The day as of now – computed only while shown and an input changed (and once at the start). */
  read = (): DayModel => {
    if (!this.active && this.inputs) return this.model;
    const s = useAppStore.getState();
    const inputs = inputsOf(s, this.day);
    if (this.inputs && sameList(this.inputs, inputs)) return this.model;
    this.model = modelOf(this.model, s, this.day);
    this.inputs = inputs;
    return this.model;
  };

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    if (!this.off) {
      const store = useAppStore.subscribe(this.changed);
      const clock = subscribeDayNow(this.changed);
      this.off = () => {
        store();
        clock();
      };
    }
    return () => {
      this.listeners.delete(fn);
      if (this.listeners.size === 0 && this.off) {
        this.off();
        this.off = null;
      }
    };
  };

  /** The day plan is the shown view (true) or hidden; shown again it reads at once. */
  setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    if (active) this.changed();
  }

  private readonly changed = (): void => {
    if (!this.active) return;
    const before = this.model;
    if (this.read() !== before) for (const fn of [...this.listeners]) fn();
  };
}

/** The shown day's source for the rows below the page. */
export const DaySourceContext = createContext<DaySource | null>(null);

/** Hook of the page: the source of `day`, awake while `active` (the day plan is the shown view). */
export function useDaySource(day: IsoDate, active: boolean): DaySource {
  const source = useMemo(() => new DaySource(day), [day]);
  useLayoutEffect(() => source.setActive(active), [source, active]);
  return source;
}

function useSource(): DaySource {
  const source = use(DaySourceContext);
  if (!source) throw new Error('DaySourceContext fehlt');
  return source;
}

/** The keys of the timeline's rows in order (renders only when rows come, go or change places). */
export function useDayRowKeys(): string {
  const source = useSource();
  return useSyncExternalStore(source.subscribe, () => source.read().rowKeys);
}

/** One row of the timeline (renders only when this row shows something else). */
export function useDayRow(key: string): DayRow | undefined {
  const source = useSource();
  return useSyncExternalStore(source.subscribe, () => source.read().byKey.get(key));
}

/** The ids of „Heute ohne Uhrzeit“ in order. */
export function useLooseKeys(): string {
  const source = useSource();
  return useSyncExternalStore(source.subscribe, () => source.read().looseKeys);
}

/** One entry of „Heute ohne Uhrzeit“. */
export function useLooseEntry(id: Id): DayEntry | undefined {
  const source = useSource();
  return useSyncExternalStore(source.subscribe, () => source.read().looseById.get(id));
}
