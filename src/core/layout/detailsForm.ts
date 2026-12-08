// The details' form from „Zeit“ on (r14-dz, Auftrag runde14-1.0.2-teil-d Paket DZ, E45; Robin N268 „als hätte man einfach die
// Buttons da reingeworfen“, N283 „C, aber etwas noch krasser verbessert“): one row per thing – „Zeitangabe“, „Bereich“ or
// „Uhrzeit“, „Dauer“, „Wiederholen“ – with the name in a column of its own left of the control. The column is as wide as the
// longest name (never a fixed 100 px); where the time switch „Nur Tag · Zeitbereich · Uhrzeit“ would have to cut a label beside it
// (the phone at 360, a column of the two-column panel, a narrow touch panel), every name of the block stands above its control
// instead – one decision for the whole block, so its rows never mix both places. Decided from the width alone, before the paint
// (no measuring, no jump). Pure, deterministic. Nachbesserung r14-dz: the rows under „Wiederholen“ in the same grid (subGrid), a
// list that would cut its entries beside the column with its name above it (rowPlace). r14-nf: the row „Ausnahmen“ (exceptionsLine).

import { QUIET_GAP, QUIET_PAD } from './segmented';
import { boldReserve, textWidth } from './textWidth';

/** The rows' names, in their order (the column takes the longest of all of them, so a mode switch never moves a control). */
export const TIME_FORM_NAMES = ['Zeitangabe', 'Bereich', 'Uhrzeit', 'Dauer', 'Wiederholen'] as const;

/** The labels of the time switch (PlaceParts TimeModeSwitch). */
export const TIME_MODE_LABELS = ['Nur Tag', 'Zeitbereich', 'Uhrzeit'] as const;

/** Space between the name column and the controls, px (the 4-px grid; 8 left the names glued to the controls in C). */
export const FORM_GAP = 12;

/**
 * The least room between a switch label and its face's edge, px: a chosen face never touches its word (the stretched cells share
 * the width evenly; at the narrow stage „Zeitbereich“ keeps 5 px on both sides).
 */
export const SWITCH_LABEL_ROOM = 4;

/** A touch target (D7). */
const TOUCH_TARGET = 44;

/** Where the names stand: in their column left of the controls, or above each control. */
export type NamePlace = 'left' | 'above';

export interface FormLayout {
  place: NamePlace;
  /** The name column's width, px (also where the names stand above: the column the rule weighed). */
  column: number;
  /** Space between the column and the controls, px. */
  gap: number;
  /** The controls' width, px: beside the column, or the whole width where the names stand above. */
  control: number;
  /** Where the controls start from the block's edge, px (0 where the names stand above). */
  indent: number;
}

/**
 * The name column's width: the widest name in Inter medium at `fontSize` (the names are set in the regular face, which is
 * narrower – the column never cuts one), rounded up.
 */
export function nameColumnWidth(names: readonly string[], fontSize: number): number {
  if (names.length === 0) return 0;
  return Math.ceil(Math.max(...names.map((n) => textWidth(n, 'medium', fontSize))));
}

/**
 * The least width of a stretched switch (Segmented `stretch`, size 's') with every label whole: its cells share the width evenly,
 * each as wide as the widest label's semibold reserve with SWITCH_LABEL_ROOM on both sides and the half gaps beside its face (at
 * the touch at least 44 px), plus the track's padding and frame.
 */
export function switchNeed(labels: readonly string[], fontSize: number, touch: boolean): number {
  if (labels.length === 0) return 0;
  const half = QUIET_GAP / 2;
  const widest = Math.max(...labels.map((l) => boldReserve(l, fontSize)));
  const cell = Math.max(touch ? TOUCH_TARGET : 0, widest + 2 * SWITCH_LABEL_ROOM + 2 * half);
  return labels.length * cell + 2 * (QUIET_PAD - half);
}

/**
 * The form's layout in `width` px: the names left where the controls keep `need` px beside the column (the switch whole), else
 * above.
 */
export function formLayout(width: number, column: number, need: number): FormLayout {
  const beside = width - column - FORM_GAP;
  if (beside >= need) return { place: 'left', column, gap: FORM_GAP, control: beside, indent: column + FORM_GAP };
  return { place: 'above', column, gap: FORM_GAP, control: width, indent: 0 };
}

/**
 * A row's own place (Nachbesserung r14-dz, R14-DZ-G3): a list whose entries would be cut beside the column („Bereich“ with long
 * range names, `need` px for its widest entry) puts its name above it and takes the block's whole width – only that row; a block
 * whose names stand above keeps them there.
 */
export function rowPlace(layout: FormLayout, need: number): NamePlace {
  return layout.place === 'left' && need > layout.control ? 'above' : layout.place;
}

/** The label column of the repeat editor's and a routine's rows outside a block with the names left (as before r14-dz), px. */
export const SUB_LABEL_W = 52;
/** Between such a label and its control, px. */
export const SUB_GAP = 6;

/**
 * The grid of what stands under the row „Wiederholen“ (the repeat editor, a routine's rows; Nachbesserung r14-dz, R14-DZ-B1 and
 * -G1: one grid for the whole block). Where the names stand left, a row's label („Uhrzeit“, „Beginn“, „Serie“, „Ausnahmen“) stands
 * in the form's name column and its control at the controls' edge, as the form's own rows; a row without a label („Als Routine
 * zählen“, „Pausieren …“) starts at that edge too. Elsewhere the rows keep their own column of SUB_LABEL_W at the block's edge.
 */
export interface SubGrid {
  /** The label column's width, px (the control starts SUB_GAP after it). */
  label: number;
  /** Where a row without a label starts, px from the block's edge. */
  edge: number;
  /** The room from `edge` to the block's right edge, px; undefined where the rows keep their own column. */
  room?: number;
}

export function subGrid(layout: FormLayout | null): SubGrid {
  if (!layout || layout.place !== 'left') return { label: SUB_LABEL_W, edge: 0 };
  return { label: layout.indent - SUB_GAP, edge: layout.indent, room: layout.control };
}

/**
 * Where a wide piece without a label starts (the weekdays, the editor's mode switch, a week's grid): at the controls' edge where it
 * keeps `need` px there, else at the block's edge (seven touch targets of 44 px do not fit beside the column of a narrow panel).
 */
export function wideStart(grid: SubGrid, need: number): number {
  return grid.room !== undefined && grid.room >= need ? grid.edge : 0;
}

/** Between the parts of the exceptions' row where a few px are missing (r14-nf, E66). */
export const EXCEPTIONS_TIGHT_GAP = 4;
/** Room the estimated widths keep free (kerning, a word up to half a pixel wider than its sum). */
const EXCEPTIONS_SLACK = 1;

/** How the row „Ausnahmen“ stands. */
export interface ExceptionsLine {
  /**
   * 'grid': „Ausnahmen“ in the name column, all lines of its entries at the controls' edge; 'block': the whole row from the block's
   * edge on.
   */
  start: 'grid' | 'block';
  /** Between its parts, px. */
  gap: number;
  /** false: more than one line – the last exception and „+ Datum“ stand in one piece and break together. */
  oneLine: boolean;
}

/**
 * The row „Ausnahmen“ of a routine (r14-nf, E66; R14-DZ-B5): „+ Datum“ stands in the line of the last exception, never alone. The
 * entries (each exception's width, or the word „keine“) and the button stand at the controls' edge where they fit in one line
 * there; else the whole row begins at the block's edge where that brings everything into one line – with a smaller gap where only a
 * few px are missing. Where it wraps anyway (long dates, many exceptions), the last entry takes the button along and all lines stay
 * at the controls' edge (Nachbesserung, R14-NF-G1: from the block's edge on the lines began at three left edges and saved nothing
 * with three or five exceptions); without that edge (the phone at 360) they wrap at the block's.
 */
export function exceptionsLine(label: number, entries: readonly number[], add: number, grid: SubGrid, block: number): ExceptionsLine {
  const parts = entries.reduce((sum, w) => sum + w, add);
  const need = (gap: number) => parts + gap * entries.length + EXCEPTIONS_SLACK;
  if (grid.room !== undefined && need(SUB_GAP) <= grid.room) return { start: 'grid', gap: SUB_GAP, oneLine: true };
  for (const gap of [SUB_GAP, EXCEPTIONS_TIGHT_GAP]) if (label + gap + need(gap) <= block) return { start: 'block', gap, oneLine: true };
  return { start: grid.room !== undefined ? 'grid' : 'block', gap: SUB_GAP, oneLine: false };
}

/**
 * A routine's rule and its „Ändern …“ in the row „Wiederholen“ (Nachbesserung r14-dz, R14-DZ-B3, -G2; Anf. 4 „Nichts bricht um,
 * was heute in einer Zeile steht“): beside each other where both fit; „Ändern …“ under the rule where only that keeps the rule in
 * one line; beside where the rule wraps anyway (no row more).
 */
export function changePlace(ruleWidth: number, changeWidth: number, room: number): 'beside' | 'below' {
  if (ruleWidth + SUB_GAP + changeWidth <= room) return 'beside';
  return ruleWidth <= room ? 'below' : 'beside';
}
