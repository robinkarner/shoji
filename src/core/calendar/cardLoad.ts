// The words of the time chip in the calendar's detail card when its range has something planned (r13-kd7, KV-09; r14-kg2, ME14
// requirement 6, ANFORDERUNGEN 30): the sentence („Nachmittag · 2 h 30 von 4 h geplant“) where it fits the chip's room whole, else the
// section's short form („Nachmittag · 2 h 30 / 4 h“) – never cut. Beside the card's name column the chip has 160 px of text (before
// r14-kg2 the whole row, 240). Pure, deterministic: widths from the font table (textWidth), no measuring.
// Replaces core/calendar/whenRow.ts (whenRowPlan, R14-KO-G1): the card's „Wann“ row of wrapping chips is gone, „Zeitangabe“ is a row
// of its own (the „+“ of KO stays whole beside it, the range's name gives way).

import { loadParts, loadSentence, partsText, type RangeLoad } from '../layout/rangeLoad';
import { textWidth } from '../layout/textWidth';

/** The time chip's text room beside the card's name column, px (ME14 requirement 6: „breiter als 160“). */
export const CARD_LOAD_ROOM = 160;

/** The time chip's words for a range with something planned: the sentence where it is at most `room` px wide, else the short form. */
export function cardLoadLabel(rangeName: string, load: RangeLoad, size: number, room: number = CARD_LOAD_ROOM): string {
  const sentence = `${rangeName} · ${loadSentence(load)}`;
  return textWidth(sentence, 'medium', size) <= room ? sentence : `${rangeName} · ${partsText({ ...loadParts(load), without: '' })}`;
}
