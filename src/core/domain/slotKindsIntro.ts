// The introduction „Möchtest du sehen, wie Fächer funktionieren?“ (r13-u10, worded so since r13-g3; Robin N061 V355: „standard
// mit kleiner schönen animation beim ersten mal wie es eingestellt ist. Angefangen mit "Möchtest du Buckettypen ansehnen"“; FT §7,
// SPEZ-DIALOG Runde 4): when the
// question is due. It never comes at the app's start – only where someone wants compartments: the first time the compartments of
// a column without any are opened (the board's window under the head, the column manager of the settings). Once per device: a
// key of the repository's flag store (`SLOT_KINDS_INTRO_FLAG`; never exported, never synced), written when the question shows,
// so „Später“ counts as well. And never where the data already know the kinds: a column with another kind than „Eigene“ (a
// project, weekdays – an old column whose compartments are all days, too: slotModeOf) means someone met them, on this device or on
// another – the knowledge travels with the data, without a sync value of its own.

import { type SlotColumn, slotModeOf, slotsOf } from './slots';

/** The flag store's key (value: the time the question showed, ms). */
export const SLOT_KINDS_INTRO_FLAG = 'intro.slotKinds';

/** Some column of the data set has a kind other than „Eigene“ (compartments of a project, of weekdays or „Heute“, r13-g17). */
export function kindsInUse(columns: readonly SlotColumn[]): boolean {
  return columns.some((c) => slotsOf(c).length > 0 && slotModeOf(c) !== 'free');
}

/**
 * The question is due for the compartments of `column`: the flag is read and not set (`seen` false – undefined = not read yet,
 * nothing is asked), the column has no compartments, and no column has a kind other than „Eigene“ (`kindsKnown`, kindsInUse).
 */
export function slotKindsIntroDue(seen: boolean | undefined, column: SlotColumn | undefined, kindsKnown: boolean): boolean {
  return seen === false && column !== undefined && slotsOf(column).length === 0 && !kindsKnown;
}

/** A stored flag value means „seen“ (any non-empty text). */
export function introSeenFrom(raw: string | undefined): boolean {
  return raw !== undefined && raw !== '';
}
