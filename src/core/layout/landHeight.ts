// The height a card dragged on the board lands with (R13-U11-B1, R13-U11-B5): the gap and the landing place have the height the
// card has after the drop, so no neighbour moves when it is let go. The height changes with the meta line only, and the line
// comes or goes in two ways: a label bound to a column shows only there (core/domain/labels shownLabelOf), and a compartment of a
// day gives a card the date of that day – „Allgemein“ of a column whose compartment has the card's day takes it (core/domain/
// slots slotDropPatch; the phone counts both through droppedItem). r13-g21 (G21-E3): „Heute“ gives a card today's date, and its
// „Allgemein“ takes the date of a card that stood in it by its date. Pure worklets on numbers and strings: the board's drag reads
// them per target change, never per frame.

import { isoWeekday } from '../domain/isoWeek';
import { slotModeOf, slotsOf } from '../domain/slots';
import type { Column, Id, IsoDate } from '../domain/types';

/** What decides a dragged card's meta line after the drop – set once at the lift. */
export interface LandMeta {
  /** Something keeps the line wherever it lands: documents, a routine's signs, a short note (metaLine keepsMetaLine), a label that shows in every column. */
  fixed: boolean;
  /** The ISO weekday (1 Mo … 7 So) of its date; 0 = no date. */
  day: number;
  /** The column its stored label is bound to ('' = none, or one that shows everywhere – then `fixed`). */
  labelColumn: string;
  /**
   * r13-g21: an open task (no appointment, not done) – on an earlier day of today's week it stands in „Heute“ (core/domain/slots
   * inToday), so „Allgemein“ of that cell takes its date. Absent = false.
   */
  open?: boolean;
}

/**
 * The weekdays of a column's compartments in their order (0 = a compartment without a day), for every column with compartments
 * that is not a project (a project's stages never touch the date); others are absent. The board's cells hold their sections in
 * this order (cellSections), the drag looks the target section up here. r13-g21: a „Heute“ column's one compartment is the
 * negative weekday of `today` (it dates the card today); without `today` it has none (core/domain/slots: no compartment anywhere).
 * Only the cell of today's week has it – the drag reads the entry only for a target cell with sections.
 */
export function compartmentDays(columns: readonly Pick<Column, 'id' | 'slots' | 'slotMode'>[], today?: IsoDate): Record<Id, number[]> {
  const out: Record<Id, number[]> = {};
  for (const c of columns) {
    const slots = slotsOf(c);
    const mode = slotModeOf(c);
    if (slots.length === 0 || mode === 'stages') continue;
    if (mode === 'today') {
      if (today !== undefined) out[c.id] = [-isoWeekday(today)];
      continue;
    }
    out[c.id] = slots.map((s) => s.weekday ?? 0);
  }
  return out;
}

/**
 * Does the card show its meta line after landing in section `toSection` of column `toColumnId`? `days` = that column's
 * compartmentDays entry (undefined: no compartments – also a cell without them –, or a project). A compartment of a day, and
 * „Heute“, dates the card; „Allgemein“ (`toSection` = the number of compartments) takes the date when a compartment has its day,
 * or – „Heute“ – when the card stood there by its date (today's weekday, or an earlier one as an open task); elsewhere the date
 * stays.
 */
export function landsWithMeta(meta: LandMeta, toColumnId: Id, days: readonly number[] | undefined, toSection: number): boolean {
  'worklet';
  if (meta.fixed || (meta.labelColumn !== '' && meta.labelColumn === toColumnId)) return true;
  if (days === undefined) return meta.day > 0;
  if (toSection >= 0 && toSection < days.length) return days[toSection] !== 0 || meta.day > 0;
  if (meta.day === 0) return false;
  for (let i = 0; i < days.length; i++) {
    if (days[i] === meta.day) return false;
    if (days[i] < 0 && (meta.day === -days[i] || (meta.day < -days[i] && meta.open === true))) return false;
  }
  return true;
}

/**
 * The height the card lands with: `height` = its height now (with `hasMeta`, its meta line at the lift), `other` = its height
 * with the line toggled (core/layout/density cardHeightOtherMeta).
 */
export function landHeight(height: number, other: number, hasMeta: boolean, meta: LandMeta, toColumnId: Id, days: readonly number[] | undefined, toSection: number): number {
  'worklet';
  return landsWithMeta(meta, toColumnId, days, toSection) === hasMeta ? height : other;
}
