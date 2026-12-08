// „heute“ und „morgen“ (r14-gf9, Robin N220: „in so einer Ansicht wie Wochenboard will ich nicht Montag, sondern heute, wenn
// das heute ist“; Systemanalyse K17: today stood on the same board three ways – „Heute · Mi 4.“, „heute Mo“, „Mo“). ONE source for
// the words the board names a near day by: the meta line of a card (placement metaLabel), the compartment „Heute · Mi 4.“ (slots
// todayFrameLabel, TODAY_NAME) and a routine's rows (recurrence/face). Only the board speaks so (board, phone board, the board's card
// on the pinboard); the details, the date picker, the calendar and the exports keep weekday and date (N220: „Wo das Datum selbst
// zählt“). „gestern“ is not one of them: a past day keeps its weekday (and „seit Mo“ in „Heute“).
// Pure TypeScript, deterministic: the caller reads the clock (todayLocal in the store's day clock) and hands `today`; the day after
// is string arithmetic over day numbers (addDays), so a change of the clock (summer time) or of the year never shifts it.

import { addDays, weekdayLabel } from './isoWeek';
import type { IsoDate } from './types';

/** The word of today in a line („heute · 09:00“, a routine's „heute · täglich“). */
export const TODAY_WORD = 'heute';
/** The word of tomorrow in a line („morgen · Abend“, „nächster: morgen“). */
export const TOMORROW_WORD = 'morgen';
/** The same word at the start of a name: the compartment „Heute“ and its frame „Heute · Mi 4.“ (one spelling, K17). */
export const TODAY_NAME = `${TODAY_WORD.charAt(0).toUpperCase()}${TODAY_WORD.slice(1)}`;

/** A day the board names by a word. */
export type NearDay = 'today' | 'tomorrow';

/** Is `date` today or tomorrow (by the calendar day, whatever the hour)? Undefined for every other day and without `today`. */
export function nearDay(date: IsoDate, today: IsoDate | undefined): NearDay | undefined {
  if (today === undefined) return undefined;
  if (date === today) return 'today';
  return date === addDays(today, 1) ? 'tomorrow' : undefined;
}

/** „heute“ / „morgen“ for a near day, else undefined. */
export function nearDayWord(date: IsoDate, today: IsoDate | undefined): string | undefined {
  const near = nearDay(date, today);
  return near === 'today' ? TODAY_WORD : near === 'tomorrow' ? TOMORROW_WORD : undefined;
}

/** The day of a date as the board names it: „heute“, „morgen“, else its short weekday („Mo“ … „So“). */
export function boardDayLabel(date: IsoDate, today: IsoDate | undefined): string {
  return nearDayWord(date, today) ?? weekdayLabel(date);
}

/**
 * What stands between a day and its clock time or time range in the meta line: a weekday is followed by the time directly
 * („Di 09:00–10:00“), a word by the separator („heute · 09:00–10:00“, Auftrag GF9 requirement 1); a time range always by the
 * separator („Do · Abend“, „heute · Abend“).
 */
export function dayTimeJoin(word: boolean): string {
  return word ? ' · ' : ' ';
}
