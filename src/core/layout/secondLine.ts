// The second line of an element (r14-zz, Auftrag runde14-1.1-marke-1 Paket ZZ; KE14, KE15; Robin N300): what stands in it at a given
// width. Reckoned before it is drawn, from the widths the view draws its texts with – a part stands whole or not at all, never a half
// sign at the edge, never „…“ in a clock time or a day. Where everything fits, nothing is left out.
// - Calendar (blockLine, KE14): the time of a block and the signs after it. The note's sign goes first, then the category, then the
//   paperclip, then `Repeat`, then the end of the time („10:00“); the start always stands. KE14 names neither the paperclip nor
//   `Repeat`: as signs they give way before the end (Nachbesserung, R14-ZZ-B2, R14-ZZ-G1 – „10:00 ↻“ stood alone among whole times).
// - Week board, phone, pinboard (cardLine, KE15): the line of a card. First the estimate („~2 h“), then the time range, then a
//   routine's note, then the end of a clock time (GF9), then „heute“ and „morgen“ turn into the weekday („seit Mo“ into „Mo“); the
//   category's name gives way before all of that (it shrinks by layout, GF9; r14-bf, KE17: never below four of its letters – then its
//   symbol stands alone, `labelName`). Only then the quiet signs – flame and
//   goal, the note's sign, the category's symbol, the paperclip; the day beside a clock time is the very last to go and is never cut.
// The order is fixed and nothing comes back: a line that has left out its range shows no estimate again.
// Pure TypeScript, deterministic; the widths come from the view (ui/common/measureText uiTextWidth, monoTextWidth).

import type { MetaParts } from '../domain/placement';

// ------------------------------------------------------------------------------------------------------------ calendar block

export interface BlockLineInput {
  /** Width the line may take: inside the block's paddings (the circle stands beside the title only, so its column counts in). */
  room: number;
  /**
   * How far beyond the room a sign at the line's end may reach, into the block's right padding: it ends at least BLOCK_SIGN_AIR before
   * the block's edge (KE14; R14-ZZ-G3: with the whole padding kept free a sign went that stood 8 px before the edge). The time never.
   */
  air: number;
  /** Width of the whole time „10:00–11:00“ (a narrow block's time is its start alone: the same width as `start`). */
  whole: number;
  /** Width of the start „10:00“. */
  start: number;
  /** Width of one sign, and the gap between two parts of the line. */
  sign: number;
  gap: number;
  /** The category: its whole width with its name, 0 = it shows no name here (its symbol alone, or none). */
  labelName: number;
  label: boolean;
  note: boolean;
  repeat: boolean;
  docs: boolean;
}

/** What stands in a block's time line. */
export interface BlockLine {
  time: 'whole' | 'start';
  label: 'name' | 'sign' | 'none';
  note: boolean;
  repeat: boolean;
  docs: boolean;
}

/** Rounding of the browser's layout (1/64 px) and of the canvas: so much over the room is still the room. */
const EPS = 0.1;

/** Least distance of a sign to the right edge of its block, px (KE14). */
export const BLOCK_SIGN_AIR = 4;

/** BlockLineInput `air` of a block with this right padding inside its border. */
export function blockSignAir(padRight: number, border: number): number {
  return Math.max(0, padRight + border - BLOCK_SIGN_AIR);
}

/** Does the line end with a sign (BlockSigns: the category, the note, `Repeat`, the paperclip)? */
const endsWithSign = (l: BlockLine): boolean => l.note || l.repeat || l.docs || l.label === 'sign';

/** Width of a block's time line as it stands. */
export function blockLineWidth(i: BlockLineInput, l: BlockLine): number {
  const signs = [l.label === 'name' ? i.labelName : l.label === 'sign' ? i.sign : 0, l.note ? i.sign : 0, l.repeat ? i.sign : 0, l.docs ? i.sign : 0];
  return (l.time === 'whole' ? i.whole : i.start) + signs.reduce((w, s) => (s > 0 ? w + i.gap + s : w), 0);
}

/** KE14: the time line of a calendar block – note, category (its name, then its symbol), paperclip, `Repeat`; then the end. */
export function blockLine(i: BlockLineInput): BlockLine {
  const line: BlockLine = { time: 'whole', label: i.label ? (i.labelName > 0 ? 'name' : 'sign') : 'none', note: i.note, repeat: i.repeat, docs: i.docs };
  const steps: (() => void)[] = [
    () => (line.note = false),
    () => (line.label = line.label === 'name' ? 'sign' : line.label),
    () => (line.label = 'none'),
    () => (line.docs = false),
    () => (line.repeat = false),
    () => (line.time = 'start'),
  ];
  for (const step of steps) {
    if (blockLineWidth(i, line) <= i.room + (endsWithSign(line) ? i.air : 0) + EPS) break;
    step();
  }
  return line;
}

// ---------------------------------------------------------------------------------------------------------------- board card

/** Widths of the texts of a card's line as the view draws them. */
export interface LineMeasure {
  /** In the UI font (the day, the separator, the range, the pattern). */
  ui: (text: string) => number;
  /** In the mono font (the clock time). */
  mono: (text: string) => number;
  /** The estimate „~2 h“ as DurationSign draws it. */
  estimate: (text: string) => number;
}

/** What a card's line could hold. Widths in px; 0 = not there. */
export interface CardLineFacts {
  /** The day with its time or range (placement metaParts); absent: the item has no date. */
  parts?: MetaParts;
  /** A routine's pattern („jede Woche“) in a line without a date. */
  pattern?: string;
  /** A routine's week („ausgelassen“), after the rest of the text. */
  after?: string;
  /** The estimate „~2 h“ ('' = none; an item with a clock time has none). */
  estimate?: string;
  /** Least width of the category: its symbol (its name gives way by layout). */
  label?: number;
  /**
   * r14-bf (KE17): least width of the category with a piece of its name (symbol, gap, its first four letters with „…“, or a shorter
   * name whole) – narrower the symbol stands alone, before anything else gives way (no „F…“). Absent: the name gives way by layout alone.
   */
  labelName?: number;
  /** The note's sign, the paperclip with its number, a routine's flame and goal. */
  note?: number;
  clip?: number;
  signs?: number;
  /** Gap between two parts of the line (not inside the text). */
  gap: number;
  /**
   * How far beyond the text area the note's sign or the paperclip at the line's end may reach: it keeps 4 px from the circle, as a
   * sign in the calendar from the block's edge (R14-ZZ-G4: a category went for less than 1 px). The text never. Absent = 0.
   */
  air?: number;
}

/** What stands in a card's line; the text parts as they are drawn one after the other. */
export interface CardLine {
  /** The day with what joins it to the next part („heute · “, „Mo “, „Mo“); '' = none. */
  day: string;
  /** Is `day` the weekday in place of the word („Do“ for „heute“, „Mo“ for „seit Mo“)? */
  short: boolean;
  start?: string;
  /** „–10:00“ */
  end?: string;
  /** The time range with nothing before it („Abend“; `day` carries the separator). */
  range?: string;
  pattern?: string;
  /** The routine's note, with its separator where text stands before it. */
  after?: string;
  estimate?: string;
  /**
   * 'name': symbol and name, the name as wide as the line leaves it; 'sign': the symbol alone – as soon as anything else was left out
   * (the name gives way first, GF9; the room a dropped part leaves never brings back two of its letters); 'none'.
   */
  label: 'name' | 'sign' | 'none';
  note: boolean;
  clip: boolean;
}

/** Between two parts of the text. */
export const LINE_SEPARATOR = ' · ';

type Drop = 'labelName' | 'estimate' | 'range' | 'after' | 'end' | 'weekday' | 'pattern' | 'signs' | 'note' | 'label' | 'clip' | 'day';

/** The fixed order (KE15, GF9): what goes first stands first; only what the card has at all. */
function dropsOf(f: CardLineFacts): Drop[] {
  const p = f.parts;
  const timed = p?.start !== undefined;
  const all: [Drop, boolean][] = [
    ['labelName', !!f.label && !!f.labelName],
    ['estimate', !!f.estimate],
    ['range', !!p && !timed && p.range !== undefined],
    ['after', !!f.after],
    ['end', timed && p?.end !== undefined],
    ['weekday', p?.weekday !== undefined && p.weekday !== p.day],
    ['pattern', !p && !!f.pattern],
    ['signs', !!f.signs],
    ['note', !!f.note],
    ['label', !!f.label],
    ['clip', !!f.clip],
    ['day', timed],
  ];
  return all.filter(([, has]) => has).map(([d]) => d);
}

/** How many steps the line can give way. */
export function cardLineSteps(f: CardLineFacts): number {
  return dropsOf(f).length;
}

/** The line after `level` steps (0 = everything stands). */
export function cardLineAt(f: CardLineFacts, level: number): CardLine {
  const gone = new Set(dropsOf(f).slice(0, Math.max(0, level)));
  const p = f.parts;
  const label = !f.label || gone.has('label') ? 'none' : gone.size > 0 ? 'sign' : 'name';
  const out: CardLine = { day: '', short: false, label, note: !!f.note && !gone.has('note'), clip: !!f.clip && !gone.has('clip') };
  if (p) {
    const short = gone.has('weekday') && p.weekday !== undefined;
    const name = short && p.weekday !== undefined ? p.weekday : p.day;
    out.short = short;
    if (p.start !== undefined) {
      // a weekday is followed by the time directly („Mo 09:00“), a word by the separator (placement metaParts `join`)
      if (!gone.has('day')) out.day = `${name}${short ? ' ' : p.join}`;
      out.start = p.start;
      if (p.end !== undefined && !gone.has('end')) out.end = `–${p.end}`;
    } else if (p.range !== undefined && !gone.has('range')) {
      out.day = `${name}${LINE_SEPARATOR}`;
      out.range = p.range;
    } else out.day = name;
  } else if (f.pattern && !gone.has('pattern')) out.pattern = f.pattern;
  if (f.after && !gone.has('after')) out.after = `${p || out.pattern ? LINE_SEPARATOR : ''}${f.after}`;
  if (f.estimate && !gone.has('estimate')) out.estimate = f.estimate;
  return out;
}

/** The plain text before the estimate („heute · Abend“, „Di 14:00–15:30“, „jede Woche · ausgelassen“). */
export function cardLineText(l: CardLine): string {
  return `${l.day}${l.start ?? ''}${l.end ?? ''}${l.range ?? ''}${l.pattern ?? ''}${l.after ?? ''}`;
}

/** Width of the line as it stands after `level` steps. */
export function cardLineWidth(f: CardLineFacts, level: number, m: LineMeasure): number {
  const l = cardLineAt(f, level);
  const gone = new Set(dropsOf(f).slice(0, Math.max(0, level)));
  const ui = `${l.range ?? ''}${l.pattern ?? ''}${l.after ?? ''}`;
  const time = `${l.start ?? ''}${l.end ?? ''}`;
  const text = (l.day ? m.ui(l.day) : 0) + (time ? m.mono(time) : 0) + (ui ? m.ui(ui) : 0);
  // after text the estimate follows the separator, else it is a part of the row of its own
  const estimate = l.estimate ? m.estimate(l.estimate) : 0;
  const block = estimate > 0 && text > 0 ? text + m.ui(LINE_SEPARATOR) + estimate : text + estimate;
  const row = [l.label === 'none' ? 0 : l.label === 'name' ? (f.labelName ?? f.label ?? 0) : (f.label ?? 0), block, l.note ? (f.note ?? 0) : 0, l.clip ? (f.clip ?? 0) : 0, gone.has('signs') ? 0 : (f.signs ?? 0)].filter((w) => w > 0);
  return row.reduce((w, part) => w + part, 0) + Math.max(0, row.length - 1) * f.gap;
}

/** KE15: how many steps the line gives way at `room` px – the first that fits, else the last (the shortest line there is). */
export function cardLineLevel(f: CardLineFacts, room: number, m: LineMeasure): number {
  const drops = dropsOf(f);
  const last = drops.length;
  for (let level = 0; level < last; level++) {
    const l = cardLineAt(f, level);
    // flame and goal stand last where they stand, in a box of their own that cuts (CardView metaSigns)
    const ends = (l.note || l.clip) && !(f.signs && !drops.slice(0, level).includes('signs'));
    if (cardLineWidth(f, level, m) <= room + (ends ? (f.air ?? 0) : 0) + EPS) return level;
  }
  return last;
}

// -------------------------------------------------------------------------------------------------------- one text, several forms

/**
 * The first of several forms of one text that fits (a routine's „nächster: morgen“ → „nächster: Fr“ → „Fr“, the days of an
 * appointment series), else the last: the index. One rule with the lines above.
 */
export function formLevel(forms: readonly string[], room: number, width: (text: string) => number): number {
  for (let i = 0; i < forms.length - 1; i++) if (width(forms[i]) <= room + EPS) return i;
  return Math.max(0, forms.length - 1);
}
