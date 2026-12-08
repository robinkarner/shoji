// Ids of a recurrence series (W-E1, G2 no. 1, r13-u5w1): every derived record carries `<seriesId>~<key>`, so two devices that
// create or check the same thing meet the same record. Pure TypeScript, deterministic.

import { isIsoDate, isIsoWeek, isoWeekOf } from '../domain/isoWeek';
import type { Id, IsoDate, IsoWeek, Item } from '../domain/types';

/** An item as the recurrence core reads it (since data stage v6 an Item carries `kind`, `labelId` and `recurrenceId` itself). */
export type SeriesItem = Item;

/** Separator between the series id and the key of a derived id (a series id never contains it). */
export const SERIES_SEPARATOR = '~';

/** Id of the week item of a series for its original week (W-E1). */
export function weekItemId(seriesId: Id, week: IsoWeek): Id {
  return `${seriesId}${SERIES_SEPARATOR}${week}`;
}

/** Id of a day entry (RecurrenceDay): the original date, or the week for an entry of the whole week. */
export function dayEntryId(seriesId: Id, key: IsoDate | IsoWeek): Id {
  return `${seriesId}${SERIES_SEPARATOR}${key}`;
}

/** The key after `<seriesId>~` of a derived id, or undefined when the id is not derived from this series. */
export function derivedKey(id: Id, seriesId: Id): string | undefined {
  const prefix = `${seriesId}${SERIES_SEPARATOR}`;
  return id.startsWith(prefix) ? id.slice(prefix.length) : undefined;
}

/**
 * Id of a section that starts on `from` („Ab hier“, a resumed pause): `<seriesId>~<from>`, so two devices that split the same
 * series on the same day write ONE section. Taken by another live section (a start moved later): a counter after it.
 */
export function sectionIdFor(seriesId: Id, from: IsoDate, taken: (id: Id) => boolean): Id {
  const base = `${seriesId}${SERIES_SEPARATOR}${from}`;
  if (!taken(base)) return base;
  for (let n = 2; ; n++) {
    const id = `${base}${SERIES_SEPARATOR}${n}`;
    if (!taken(id)) return id;
  }
}

/** Is the item a week item of a series (G3: W provides this for U7 to U12)? */
export function isRecurring(item: Pick<SeriesItem, 'recurrenceId'>): boolean {
  return typeof item.recurrenceId === 'string' && item.recurrenceId.length > 0;
}

/**
 * The original week of a week item – its identity (W-E10, RECURRENCE-ID): the week in a derived id (`<seriesId>~<IsoWeek>`);
 * the item a routine was made from keeps its own id (= the series id, W1 requirement 1) and stands for the week the series
 * begins in (`seriesStart`); any other item of the series for the week it lies in.
 */
export function originWeekOf(item: Pick<SeriesItem, 'id' | 'week'>, seriesId: Id, seriesStart: IsoDate | undefined): IsoWeek {
  const key = derivedKey(item.id, seriesId);
  if (key !== undefined && isIsoWeek(key)) return key;
  if (item.id === seriesId && seriesStart !== undefined && isIsoDate(seriesStart)) return isoWeekOf(seriesStart);
  return item.week;
}

/** Rank of a claimant for a week (lower wins): the item a routine was made from, then the derived item, then any other. */
export function claimRank(item: Pick<SeriesItem, 'id'>, seriesId: Id): number {
  if (item.id === seriesId) return 0;
  return derivedKey(item.id, seriesId) !== undefined ? 1 : 2;
}
