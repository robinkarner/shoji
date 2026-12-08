// Text of a calendar block in the hour grid (r13-u2, Auftrag runde13-oberflaeche U-E6; Robin N069 question 1: „nahe am google
// kalender. solange noch irgendwie platz klein siehe "Anrufen..." wenn immer noch zu lang ...“). The block is always as tall as its
// duration – the text adapts, the block never grows:
// - stack: the height carries title and time (from 44 px with the tokens): the title wraps over every line that has room, the last
//   visible one ends with „…“, the time stands below it. Narrow blocks packed beside others (under 84 px) use the height the same
//   way, without the time.
// - line: below that one row only – the title one type step smaller, no time, cut at the edge with „…“ (Robin's picture:
//   „Anrufen & Essendafsdf…“).
// - words only (R13-U2-B4): below `minWrapWidth` of text width (the 60 px of the compact blocks) a title of several lines breaks
//   only between words – breaking inside them there left one or two letters per line („P/a/r/al/le/l“). A word wider than the
//   line keeps its line and is cut with „…“ (textWrap wordBoundaryLines, blockTitleRows).
// The full title is always in the detail card (U-E7). Pure TypeScript, deterministic; the measures come from the tokens (DayColumn).

/** Measures of a block in the hour grid (DayColumn builds them from the tokens and cardCheckbox). */
export interface BlockTextMetrics {
  /** Border top and bottom (each). */
  border: number;
  /** Vertical padding of the stacked form (top and bottom each). */
  padY: number;
  /** Line height of the title. */
  titleLine: number;
  /** Time line: its gap above plus its line height. */
  timeLine: number;
  /** Below this block width the block shows no time (packed beside others). */
  narrowBelow: number;
  /** Horizontal padding (left; right without the checkbox). */
  padX: number;
  /** Horizontal padding of a narrow block. */
  padXNarrow: number;
  /** Room the checkbox takes at the right of the text. */
  checkboxReserve: number;
  /** Below this text width a title of several lines breaks only between words (R13-U2-B4; the compact blocks' minWrapWidth). */
  minWrapWidth: number;
}

export interface BlockTextInput {
  /** Height of the block as drawn (= its duration, at least the minimum height). */
  height: number;
  /** Width of the block; undefined = unknown (laid out in the flow), counts as wide. */
  width: number | undefined;
  /** The item has a clock time to show. */
  hasTime: boolean;
  /** A checkbox stands at the right of the title (r14-ks: nothing else – no drag grip in any input mode). */
  checkbox: boolean;
}

export interface BlockText {
  /** 'stack': title lines, then the time; 'line': one row in the smaller type. */
  form: 'stack' | 'line';
  /** Lines the title may use (the last visible one ends with „…“). */
  titleLines: number;
  /** The title stands one type step smaller (the line form). */
  small: boolean;
  /** The time line stands below the title. */
  showTime: boolean;
  /** Width the title wraps in (block minus paddings and checkbox); undefined while the width is unknown. */
  textWidth: number | undefined;
  /** The title's lines break only between words, each line cut with „…“ (narrow text, several lines; R13-U2-B4). */
  wordsOnly: boolean;
}

/** The rows a words-only title shows: the first `maxLines` lines; `cut` = more follow (the last row then ends with „…“). */
export function blockTitleRows(lines: readonly string[], maxLines: number): { rows: string[]; cut: boolean } {
  const most = Math.max(1, Math.floor(maxLines));
  return { rows: lines.slice(0, most), cut: lines.length > most };
}

/** Smallest height that carries title and time one below the other. */
export function blockStackMin(m: BlockTextMetrics): number {
  return 2 * m.border + 2 * m.padY + m.titleLine + m.timeLine;
}

/** How a block in the hour grid shows its title and time (U-E6). */
export function blockTextLayout(input: BlockTextInput, m: BlockTextMetrics): BlockText {
  const narrow = input.width !== undefined && input.width < m.narrowBelow;
  const padLeft = narrow ? m.padXNarrow : m.padX;
  const padRight = (narrow ? m.padXNarrow : m.padX) + (input.checkbox ? m.checkboxReserve : 0);
  const textWidth = input.width === undefined ? undefined : Math.max(0, input.width - 2 * m.border - padLeft - padRight);
  if (input.height < blockStackMin(m))
    return {
      form: 'line',
      titleLines: 1,
      small: true,
      showTime: false,
      textWidth,
      wordsOnly: false,
    };
  const showTime = input.hasTime && !narrow;
  const room = input.height - 2 * m.border - 2 * m.padY - (showTime ? m.timeLine : 0);
  const titleLines = Math.max(1, Math.floor(room / m.titleLine));
  return {
    form: 'stack',
    titleLines,
    small: false,
    showTime,
    textWidth,
    wordsOnly: titleLines > 1 && textWidth !== undefined && textWidth < m.minWrapWidth,
  };
}
