// The chips of one choice in the details (r14-kg1, Auftrag runde14-1.1-marke-2 Paket KG1, ME13 form E; Robin N319 „für Kategorien …
// eher so wie B dort und dann einfach ein Plus als immer letztes Symbol“, N314 „nicht zu viel höher … flexibel ist von der Breite“):
// at most two rows of chips. The last chip of a category is „+“, and „+“ never stands alone in a row: where it no longer fits, the
// chip before it goes along (without „+“ – compartments, stages – the last two of three or more break together). Where two rows are
// not enough, the rest stands under „n weitere ˅“ right before „+“; „Ohne“ (the first choice) and the chosen one always stand, then the
// others in their own order – a name too long for the room left is skipped, so no row stays half empty. The chosen one moves right
// behind or before „Ohne“ only where that shows more chips (a long name far down the list). A press on „+“ opens the field of a new
// name over „+“ and what is right of it, where at least CHOICE_FIELD_MIN px are left there; else in a row of its own (choiceFieldSpot).
// Pure and deterministic: the widths are estimated from the font table (textWidth), before the paint.

import { SWITCH_LABEL_ROOM, switchNeed } from './detailsForm';
import { textWidth } from './textWidth';

/** Between two chips, in a row and (with a mouse) between the rows, px. */
export const CHOICE_GAP = 6;
/** Rows of chips at most. */
export const CHOICE_MAX_ROWS = 2;
/** The field of a new name beside „+“: at least „Name“ with its ✓, at most the longest name (24 characters) whole, px. */
export const CHOICE_FIELD_MIN = 100;
export const CHOICE_FIELD_MAX = 224;
/** The least room between a word and its cell's edge in a switch of compartments, px (ANFORDERUNGEN 20). */
export const SWITCH_AIR = 10;

/** A chip's face beside its label (Chip size 'm'): padding 2 × 10 and its frame 2, px. */
const CHIP_FRAME = 22;
/** Between a sign and the label (Chip gap), px. */
const SIGN_GAP = 6;
/** ▾ after the label of „n weitere“: 14 wide, 4 after the label (Chip chevron), px. */
const CHEVRON = 18;
/** Room the estimate keeps: a word is up to half a pixel wider than its sum (kerning) – the estimate is never narrower. */
const SLACK = 1;

/** A chip's width: its label in Inter medium at `fontSize`, a sign of `sign` px before it, at least `least` (a touch target). */
export function choiceChipWidth(label: string, fontSize: number, sign = 0, least = 0): number {
  return Math.max(least, Math.ceil(textWidth(label, 'medium', fontSize)) + SLACK + CHIP_FRAME + (sign > 0 ? sign + SIGN_GAP : 0));
}

/** The label of the chip that holds the rest. */
export const moreChoicesText = (n: number): string => `${n} weitere`;

/** The width of „n weitere ˅“. */
export function moreChipWidth(n: number, fontSize: number, least = 0): number {
  return Math.max(least, choiceChipWidth(moreChoicesText(n), fontSize) + CHEVRON);
}

/**
 * How many chips at the end break as one piece, so the last thing never stands alone in a row: with „+“ (`add` px wide) the last
 * chip and „+“, without „+“ the last two of three or more – where they fit into one row.
 */
export function tiedCount(widths: readonly number[], add: number, room: number, gap = CHOICE_GAP): 0 | 1 | 2 {
  const n = widths.length;
  if (add > 0) return n > 0 && widths[n - 1] + gap + add <= room ? 1 : 0;
  return n >= 3 && widths[n - 2] + gap + widths[n - 1] <= room ? 2 : 0;
}

/** The widths as they break: the tied end as one piece, „+“ in it (or after the chips where nothing ties). */
export function choiceUnits(widths: readonly number[], add: number, room: number, gap = CHOICE_GAP): number[] {
  const k = tiedCount(widths, add, room, gap);
  const all = add > 0 ? [...widths, add] : [...widths];
  if (k === 0) return all;
  const cut = widths.length - k;
  const piece = all.slice(cut);
  return [...all.slice(0, cut), piece.reduce((s, w) => s + w, gap * (piece.length - 1))];
}

/** Rows of `units` that wrap in `room` px (as a flex row that wraps). */
export function rowCount(units: readonly number[], room: number, gap = CHOICE_GAP): number {
  if (units.length === 0) return 0;
  let rows = 1;
  let x = 0;
  for (const w of units) {
    if (x > 0 && x + gap + w > room) {
      rows += 1;
      x = w;
    } else x += (x > 0 ? gap : 0) + w;
  }
  return rows;
}

export interface ChoiceRowsInput {
  /** Each choice's chip width, „Ohne“ (or the first choice) first. */
  widths: readonly number[];
  /** The chosen one's index (−1: none – the first counts as chosen). */
  current: number;
  /** The width of „+“, 0 without one. */
  add: number;
  /** The row's width, px; 0 = not known yet (all stand). */
  room: number;
  /** The width of „n weitere ˅“ for n hidden ones. */
  more: (n: number) => number;
  gap?: number;
  maxRows?: number;
}

/** Do these choices (indices) stand in the rows, with „n weitere“ for the rest and „+“ after them? */
function standsIn(shown: readonly number[], input: ChoiceRowsInput): boolean {
  const { widths, add, room, more, gap = CHOICE_GAP, maxRows = CHOICE_MAX_ROWS } = input;
  const rest = widths.length - shown.length;
  const units = choiceUnits([...shown.map((i) => widths[i]), ...(rest > 0 ? [more(rest)] : [])], add, room, gap);
  return rowCount(units, room, gap) <= maxRows;
}

/**
 * The choices that stand, in the order they are shown: as many as fit in the rows with „n weitere“ and „+“ after them – the first
 * („Ohne“) and the chosen one always, then one after the other in their order, a name too long for the room left skipped. Their own
 * order stays, unless the chosen one right behind or before the first one shows more chips (on a tie the own order wins).
 */
export function shownChoices(input: ChoiceRowsInput): number[] {
  const { widths, current, room } = input;
  const all = widths.map((_, i) => i);
  if (room <= 0 || standsIn(all, input)) return all;
  const chosen = Math.max(0, current);
  const fill = (order: number[]): number[] => {
    let shown = order.filter((i) => i === 0 || i === chosen);
    if (!standsIn(shown, input)) return [];
    for (const i of order) {
      if (shown.includes(i)) continue;
      const next = order.filter((j) => j === i || shown.includes(j));
      if (standsIn(next, input)) shown = next;
    }
    return shown;
  };
  const others = all.filter((i) => i !== 0 && i !== chosen);
  const orders = chosen > 1 ? [all, [0, chosen, ...others], [chosen, 0, ...others]] : [all];
  const best = orders.map(fill).reduce((a, b) => (b.length > a.length ? b : a));
  // not even the first and the chosen one fit: the chosen one alone (a row never shows nothing)
  return best.length > 0 ? best : [chosen];
}

/** How many chips at the end of the shown ones (with „n weitere“) go with „+“ or with each other as one piece. */
export function shownTied(input: ChoiceRowsInput, shown: readonly number[]): 0 | 1 | 2 {
  const { widths, add, room, more, gap = CHOICE_GAP } = input;
  const rest = widths.length - shown.length;
  return tiedCount([...shown.map((i) => widths[i]), ...(rest > 0 ? [more(rest)] : [])], add, room, gap);
}

export interface FieldSpot {
  left: number;
  top: number;
  width: number;
}

/**
 * Where the field of a new name lies: from „+“'s left edge (`left`, `top` in the row) to the row's end, at most CHOICE_FIELD_MAX
 * wide – nothing else moves and no chip lies under it, since „+“ is the last one. null: less than CHOICE_FIELD_MIN px are left
 * there – the field takes a row of its own under the chips.
 */
export function choiceFieldSpot(left: number, top: number, room: number): FieldSpot | null {
  const free = room - left;
  return free >= CHOICE_FIELD_MIN ? { left, top, width: Math.min(free, CHOICE_FIELD_MAX) } : null;
}

/**
 * The compartments (or stages) stand as a switch only where all its cells are equally wide and every word keeps SWITCH_AIR px on
 * both sides in `room` px; else they are chips like the categories (ANFORDERUNGEN 20, 21).
 */
export function slotsAsSwitch(labels: readonly string[], fontSize: number, touch: boolean, room: number): boolean {
  if (labels.length === 0) return false;
  return switchNeed(labels, fontSize, touch) + labels.length * 2 * (SWITCH_AIR - SWITCH_LABEL_ROOM) <= room;
}
