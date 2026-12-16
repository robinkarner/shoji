// Shared data for the day plan's core tests (r14-tp1): a week (KW 50 of 2026, Monday 7 December), three columns, three time
// ranges and builders for items and routine days. Not a test file itself (the include is tests/unit/**/*.test.ts).

import { type DayClock, dayClock, type RoutineDay } from '../../src/core/dayplan/dayEntry';
import { type DayInput, type DayParts, dayParts } from '../../src/core/dayplan/dayParts';
import type { Column, Item, TimeRange } from '../../src/core/domain/types';

export const WEEK = '2026-W50';
export const MON = '2026-12-07';
export const TUE = '2026-12-08';
export const WED = '2026-12-09';
export const THU = '2026-12-10';
export const SUN = '2026-12-13';
export const NEXT_MON = '2026-12-14';

export const COLUMNS: Column[] = [
  { id: 'c1', name: 'Arbeit', colorKey: 'blue', order: 0, createdAt: 0, updatedAt: 0 },
  { id: 'c2', name: 'Privat', colorKey: 'green', order: 1, createdAt: 0, updatedAt: 0 },
  { id: 'c3', name: 'Sport', colorKey: 'red', order: 2, createdAt: 0, updatedAt: 0 },
];

export const RANGES: TimeRange[] = [
  { id: 'am', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 },
  { id: 'pm', name: 'Nachmittag', from: '13:00', to: '17:00', order: 1 },
  { id: 'eve', name: 'Abend', from: '18:00', to: '22:00', order: 2 },
];

let seq = 0;

/** An item of KW 50 in column c1 (fields override); ids are zero-padded, so creation order is id order (the tie-break). */
export function item(over: Partial<Item> = {}): Item {
  seq += 1;
  return { id: `i${String(seq).padStart(5, '0')}`, title: `Element ${seq}`, columnId: 'c1', week: WEEK, sortKey: 'a0', createdAt: 0, updatedAt: 0, ...over };
}

/** A routine day (fields override). */
export function routine(over: Partial<RoutineDay> & Pick<RoutineDay, 'date'>): RoutineDay {
  seq += 1;
  return { id: `s${String(seq).padStart(5, '0')}~${over.date}`, title: `Routine ${seq}`, columnId: 'c2', done: false, event: false, ...over };
}

/** The parts of `day` (today `today`, all columns visible, done shown unless said otherwise). */
export function partsOf(items: Iterable<Item>, day: string, today: string, over: Partial<DayInput> = {}): DayParts {
  return dayParts({ day, today, items, routineDays: [], columns: COLUMNS, ranges: RANGES, showDone: true, inDays: () => false, ...over });
}

/** The clock of `day` with today `today` at `hhmm`. */
export function clockAt(day: string, today: string, hhmm = '00:00'): DayClock {
  const [h, m] = hhmm.split(':').map(Number);
  return dayClock(day, today, h * 60 + m);
}

/** Minutes of „HH:MM“. */
export function min(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}
