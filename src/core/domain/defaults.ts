// The default columns and time ranges every device starts with (appStore.init on an empty data set, „Alles löschen“) – one source
// for creating them and for telling them apart from the person's own (r13-sr1 requirement 5: „eigene Daten“ are, among others, a
// column or time range list that differs from these, compared without ids and time stamps). Pure TypeScript, deterministic: ids
// and the time come from the caller.

import type { CategoryColorKey, Column, HHMM, Id, Millis, TimeRange } from './types';

/** The default columns in their order (name and colour; a default column has no compartments). */
export const DEFAULT_COLUMNS: readonly { name: string; colorKey: CategoryColorKey }[] = [
  { name: 'Interessen/Projekte', colorKey: 'blue' },
  { name: 'Medizin', colorKey: 'red' },
  { name: 'Sport', colorKey: 'green' },
  { name: 'Freunde und Unternehmungen', colorKey: 'violet' },
];

/** The default time ranges in their order (a default range has no colour of its own). */
export const DEFAULT_TIME_RANGES: readonly { name: string; from: HHMM; to: HHMM }[] = [
  { name: 'Vormittag', from: '08:00', to: '12:00' },
  { name: 'Nachmittagsschicht', from: '13:00', to: '17:00' },
  { name: 'Abendaktivität', from: '18:00', to: '22:00' },
];

/** The default columns as records (new ids, created and changed at `now`). */
export function defaultColumns(now: Millis, newId: () => Id): Column[] {
  return DEFAULT_COLUMNS.map((d, i) => ({ id: newId(), name: d.name, colorKey: d.colorKey, order: i, createdAt: now, updatedAt: now }));
}

/** The default time ranges as records (new ids). */
export function defaultTimeRanges(newId: () => Id): TimeRange[] {
  return DEFAULT_TIME_RANGES.map((d, i) => ({ id: newId(), name: d.name, from: d.from, to: d.to, order: i }));
}
