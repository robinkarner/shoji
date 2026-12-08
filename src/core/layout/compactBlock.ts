// Height of a compact calendar block after its title (r13-u2, Auftrag runde13-oberflaeche U-E6, requirement 2; Robin N061 V347:
// „langer namen/bezichnung in kalender auch 1-2 sätze müssen vollständig abgeblidet werden“). Where the height does not hang on a
// duration – the all-day row, the time-range sections, the tray as a sidebar, also on the phone – the block grows with its title up
// to `maxLines` lines, then „…“; the whole title is in the detail card (U-E7). ONE source for the block's drawn height, the
// section's fit („+ n weitere“), the landing place and the all-day row (DayColumn, Calendar's drag geometry): the view measures the
// title's lines at the width this function names and passes them back here.
// Pure TypeScript, deterministic; the measures come from the tokens (DayColumn: COMPACT_METRICS).

/** Measures of a compact block (DayColumn builds them from the tokens and cardCheckbox). */
export interface CompactBlockMetrics {
  /** Left border (the column's colour) and right border. */
  borderLeft: number;
  borderRight: number;
  /** Horizontal padding; a narrow block (under `narrowBelow`) takes the narrow one. */
  padX: number;
  padXNarrow: number;
  narrowBelow: number;
  /** Room the checkbox takes beside the title, and the least block width (left of a grip) that shows one. */
  checkboxReserve: number;
  checkboxMinWidth: number;
  /** The paperclip at the end of the title line (an item with documents, no time line): symbol plus gap. */
  clipReserve: number;
  /** Frame, padding and one title line (26 px). */
  oneLineH: number;
  /** One more title line. */
  titleLine: number;
  /** The time line below the title (gap plus line). */
  timeLine: number;
  /** Most title lines a compact block shows, then „…“ (U-E6: 6). */
  maxLines: number;
  /**
   * Below this text width a compact block keeps one line, cut with „…“: two items side by side in a week's all-day cell leave about
   * 37 px – wrapped there, every word broke in the middle („Muse/um/inklus/ive“). The card shows the whole title.
   */
  minWrapWidth: number;
}

export interface CompactTextInput {
  /** Width of the block's slot (r14-ks: no drag grip takes room in any input mode). */
  width: number;
  /** The paperclip stands at the end of the title line. */
  clip: boolean;
  /** r13-w5: the `Repeat` of a week item with one day stands there too (one more sign, as wide as the paperclip). */
  repeat?: boolean;
  /**
   * The item carries a checkbox where the block is wide enough (a task); false = an appointment (r13-u6, U-E10): no circle and no
   * sign in a calendar block, the title takes the width. Absent = true.
   */
  checkbox?: boolean;
  /**
   * r13-u11: the item shows a label – its symbol stands beside the paperclip where the block is wide enough (labelSignFits); absent =
   * none.
   */
  label?: boolean;
  /**
   * r13-g31 (G31-E3): the item shows a short note – its sign stands before `Repeat` and the paperclip where the block is wide enough
   * (quietSignFits, the label's rule); absent = none.
   */
  note?: boolean;
  /**
   * r13-kd7 (KV-09): the room of the estimate „~1 h“ at the title's end (its text and the gap), 0 or absent = none – shown only where
   * it costs the title no line (durationSignFits).
   */
  duration?: number;
}

/**
 * r13-kd7 (KD7-E1, criterion (c) „nichts springt“): the estimate „~1 h“ stands at the end of a compact block's title only where it
 * costs nothing – a block wide enough for the quiet signs (quietSignFits) whose title keeps the lines it has without it (`lines`:
 * measured beside the sign; `linesWithout`: the lines it shows without) and is never cut: below `minWrapWidth` a title does not wrap,
 * so there it must stand whole in its one line. Elsewhere the card, the details and the assistive label say it: setting a duration
 * never makes a block taller, a section's „+ n weitere“ never comes sooner and the all-day row above the hour grid never grows.
 */
export function durationSignFits(o: { width: number; textWidth: number; lines: number; linesWithout: number }, m: Pick<CompactBlockMetrics, 'narrowBelow' | 'minWrapWidth'>): boolean {
  return quietSignFits(o.width, m) && o.textWidth > 0 && o.lines === o.linesWithout && (o.textWidth >= m.minWrapWidth || o.lines === 1);
}

/**
 * Does a quiet sign that gives way in a narrow block fit into a block this wide – a label's symbol (r13-u11, U11 requirement 3 „im
 * Kalender-Block nur das Symbol, wo Platz ist“) and a short note's (r13-g31, G31-E3: „dieselbe Platzregel wie das Etikett-Zeichen“)?
 * Not in a narrow block (side by side with others): its title needs the room. One rule for the reserve here and the block's view.
 */
export function quietSignFits(width: number, m: Pick<CompactBlockMetrics, 'narrowBelow'>): boolean {
  return width >= m.narrowBelow;
}

/** The label's symbol (r13-u11): the rule of the quiet signs. */
export const labelSignFits = quietSignFits;

/** How a calendar item shows its label (labelFace). */
export type LabelFace = 'name' | 'sign' | 'none';

export interface LabelFaceInput {
  /** The item shows a label in its column (core/domain/labels shownLabelOf). */
  label: boolean;
  /** Width of the block (its slot). */
  width: number;
  /** The block has a line below its title – the time, a range's name: the name stands there after it. */
  metaLine: boolean;
  /** A line of its own may follow the title (a compact block whose lines are not capped below two). */
  lineRoom: boolean;
  /**
   * The name fits beside what the meta line holds (the time, the range's name, the other signs) – measured by the view; absent =
   * it fits. Only the meta line asks it: a line of its own holds the name.
   */
  nameFits?: boolean;
}

/**
 * r13-kd3 (Auftrag runde13-los-m KD3 requirement 9; KV-14, V399 „zudem auch nach wie vor den etiketten namen anzeigen im feld“):
 * the label's NAME stands small in the block – in its meta line (after the time or the range's name) or in a line of its own below
 * the title, as on the board's card; its symbol alone only where no line is free (a one-row block, a collapsed all-day row of one
 * line); nothing in a narrow block (quietSignFits: its title needs the room). One rule for the height (compactItemSize) and the view.
 */
export function labelFace(i: LabelFaceInput, m: Pick<CompactBlockMetrics, 'narrowBelow'>): LabelFace {
  if (!i.label || !quietSignFits(i.width, m)) return 'none';
  if (i.metaLine) return i.nameFits === false ? 'sign' : 'name';
  return i.lineRoom ? 'name' : 'sign';
}

/**
 * Width in which the title of a compact block wraps: slot minus borders, paddings, checkbox, paperclip, `Repeat`, and the label's and
 * the note's sign where they fit.
 */
export function compactTextWidth(input: CompactTextInput, m: CompactBlockMetrics): number {
  const narrowDay = input.width < NARROW_ROWS_BELOW;
  const pad = input.width < m.narrowBelow ? m.padXNarrow : m.padX;
  const pads = narrowDay ? NARROW_ROWS_PAD_LEFT + NARROW_ROWS_PAD_RIGHT : 2 * pad;
  const checkbox = input.checkbox !== false && input.width >= m.checkboxMinWidth;
  const quiet = quietSignFits(input.width, m) ? (input.label ? 1 : 0) + (input.note ? 1 : 0) : 0;
  // r14-ka1 (requirement 6): in a narrow day the paperclip and `Repeat` give way too (the block's view draws no signs there)
  const signs = narrowDay ? 0 : (input.clip ? 1 : 0) + (input.repeat ? 1 : 0) + quiet;
  const used = m.borderLeft + m.borderRight + pads + (checkbox ? m.checkboxReserve : 0) + signs * m.clipReserve + (input.duration ?? 0);
  return Math.max(0, input.width - used);
}

/**
 * r14-zz: width of the line below a compact block's title (a range's name in the hour view's all-day row): the circle stands beside
 * the title only, so the line takes its column too.
 */
export function compactLineWidth(slotWidth: number, m: CompactBlockMetrics): number {
  const pads = slotWidth < NARROW_ROWS_BELOW ? NARROW_ROWS_PAD_LEFT + NARROW_ROWS_PAD_RIGHT : 2 * (slotWidth < m.narrowBelow ? m.padXNarrow : m.padX);
  return Math.max(0, slotWidth - m.borderLeft - m.borderRight - pads);
}

/** Whether a compact block with this text width wraps its title at all (else one line with „…“, or rows: compactRows). */
export function compactWraps(textWidth: number, m: CompactBlockMetrics): boolean {
  return textWidth >= m.minWrapWidth;
}

/**
 * r14-ka1 (requirement 6, E14 „Woche am Handy“, about 49 px a day): below this slot width a compact block's title that does not
 * wrap takes rows broken only at its words and syllables (with the hyphen), at most NARROW_ROWS_MAX of them; a syllable that does not
 * fit its row ends with „…“, never a break between two letters. Wider slots keep their one line with „…“ (R13-U2-B4).
 */
export const NARROW_ROWS_BELOW = 56;
export const NARROW_ROWS_MAX = 2;
/**
 * The block's padding in a narrow day: 2 px after its coloured edge, 1 px before its right border. Nachbesserung (R14-KA1-G2, Robin
 * N222 „brutale Schlitzer“): with 3 px on either side a section's block at 390 kept 30 px of title – „Woh-“, „Team“ and „Blog-“
 * (32 to 34 px) were cut to „W…“, „Te…“, „Bl…“; now 33 px (as the week views of the phone's own calendars set their text
 * close to the edges in such narrow days).
 */
export const NARROW_ROWS_PAD_LEFT = 2;
export const NARROW_ROWS_PAD_RIGHT = 1;

/**
 * Does a compact block in a slot this wide show its time line (r14-ka1, requirement 6)? Not in a narrow day: its title takes that
 * row (as a narrow block of the hour grid shows no time) – one rule for the height, the section's title cap and the view.
 */
export function compactShowsTime(timed: boolean, slotWidth: number): boolean {
  return timed && slotWidth >= NARROW_ROWS_BELOW;
}

/** Does a compact block in a slot this wide, with this text width, draw its title in syllable rows (requirement 6)? */
export function compactRows(slotWidth: number, textWidth: number, m: CompactBlockMetrics): boolean {
  return slotWidth < NARROW_ROWS_BELOW && textWidth > 0 && !compactWraps(textWidth, m);
}

/** Title lines a compact block shows: the measured ones, at least 1, at most `cap` and `maxLines`. */
export function compactLines(measured: number, m: CompactBlockMetrics, cap: number = Number.POSITIVE_INFINITY): number {
  const most = Math.max(1, Math.min(m.maxLines, Math.floor(cap)));
  return Math.max(1, Math.min(most, Math.floor(measured)));
}

/** Height of a compact block with `lines` title lines, with or without the time line below. */
export function compactHeight(lines: number, timeLine: boolean, m: CompactBlockMetrics): number {
  return m.oneLineH + (Math.max(1, lines) - 1) * m.titleLine + (timeLine ? m.timeLine : 0);
}

/**
 * Title lines each item of the COLLAPSED all-day row may take (the row is chrome above the scrolling grid): as many as fit into
 * `share` of the window's height with `rows` items one below the other (1 side by side, 2 stacked), at least 1, at most
 * `maxLines`. Expanded („+ n weitere“) every item shows its own lines.
 */
export function allDayLineBudget(windowHeight: number, rows: number, share: number, rowPad: number, gap: number, m: CompactBlockMetrics): number {
  const room = Math.max(0, windowHeight) * share - 2 * rowPad - (rows - 1) * gap;
  const per = room / Math.max(1, rows);
  const lines = 1 + Math.floor((per - m.oneLineH) / m.titleLine);
  return Math.max(1, Math.min(m.maxLines, lines));
}
