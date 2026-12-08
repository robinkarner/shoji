// The list structure of Markdown as the reader reads it (r13-g16; Robin N098 V420 „tabs in aufzählungen muss multilayer
// aufzählungen ermögöliceh in md.“): which lines open a list item, how deep the item stands, which item a line belongs to. The
// rule is CommonMark's, like the reader's md4c – a line is inside an item when it reaches the item's content column (after
// „- “ two columns, after „1. “ three), a nested item starts at most three columns past it – with the parts a writer meets:
// blank lines inside a list, continuation and lazy lines, code fences, a paragraph without indentation ending the list, an
// ordered list after a paragraph only from 1. One rule for the editor's Tab, Umschalt+Tab and Enter (markdownEdit.ts) and for
// the preview's depth (markdownPreview.ts). Pure TypeScript, deterministic.

/** A list item's marker at the start of a line. */
export interface ItemMarker {
  /** Columns of the leading whitespace (a tab to the next multiple of 4). */
  indent: number;
  /** Characters of the leading whitespace. */
  lead: number;
  /** A bullet item's mark. */
  bullet?: '-' | '*' | '+';
  /** An ordered item's number as written („007“ stays) and its delimiter. */
  digits?: string;
  delim?: '.' | ')';
  /** Column where the item's content starts: the least indentation of a line inside it (CommonMark). */
  content: number;
  /** Only the marker (and a task box) – nothing written yet. */
  empty: boolean;
}

/** One open item while lines are read. */
interface OpenItem {
  line: number;
  content: number;
}

/** What a line is in the list structure. */
export type ListRole =
  /** The line opens an item: its depth (0 = a top-level item) and its parent item's line (-1 at the top). */
  | { kind: 'item'; marker: ItemMarker; depth: number; parent: number }
  /** The line belongs to an item without opening one (continuation, a lazy line, code inside it): its item's line. */
  | { kind: 'inside'; owner: number; depth: number; lazy: boolean }
  | { kind: 'blank' }
  /** Not in a list (and inside a code fence outside a list). */
  | { kind: 'outside' };

/** The state while the lines of a text are read one after the other. */
export interface ListState {
  open: OpenItem[];
  /** The line before continues a paragraph (a lazy line may follow; an ordered list may start only with 1). */
  paragraph: boolean;
  /** An open code fence's marker ('' none). */
  fence: string;
}

export const newListState = (): ListState => ({ open: [], paragraph: false, fence: '' });

const ITEM_RE = /^([ \t]*)(?:([-*+])|(\d{1,9})([.)]))([ \t]+)(.*)$/;
/** An empty item at the line's end: the marker with nothing after it but spaces (the editor's „- “ after Enter). */
const EMPTY_ITEM_RE = /^([ \t]*)(?:([-*+])|(\d{1,9})([.)]))([ \t]*)$/;
const TASK_BOX_RE = /^\[[ xX]\](?:[ \t]+|$)/;
const FENCE_RE = /^[ \t]*(```|~~~)/;
/** Lines that are a block of their own: never a lazy line (ATX heading, quote, fence, thematic break). */
const BLOCK_RE = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|>|```|~~~|([-*_])(?:[ \t]*\1){2,}[ \t]*$)/;
const THEMATIC_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;

/** Columns of `ws` starting at column `from` (a tab to the next multiple of 4). */
function columns(ws: string, from = 0): number {
  let n = from;
  for (const ch of ws) n += ch === '\t' ? 4 - (n % 4) : 1;
  return n - from;
}

/** Columns of a line's leading whitespace. */
export function leadColumns(line: string): number {
  return columns(/^[ \t]*/.exec(line)![0]);
}

/** The list item's marker at the start of `line` (CommonMark; a thematic break „- - -“ is none). */
export function itemMarker(line: string): ItemMarker | undefined {
  if (THEMATIC_RE.test(line)) return undefined;
  const m = ITEM_RE.exec(line) ?? EMPTY_ITEM_RE.exec(line);
  if (!m) return undefined;
  const lead = m[1];
  const indent = columns(lead);
  const mark = m[2] ?? `${m[3]}${m[4]}`;
  const markEnd = indent + mark.length;
  const after = m[5];
  const rest = m[6] ?? '';
  const gap = columns(after, markEnd);
  const empty = rest.trim() === '' || (TASK_BOX_RE.test(rest) && rest.replace(TASK_BOX_RE, '').trim() === '');
  // CommonMark: the content starts after 1–4 spaces; with 5 or more (indented code) or nothing after the marker one column past it
  const content = rest.trim() === '' || gap > 4 ? markEnd + 1 : markEnd + gap;
  return {
    indent,
    lead: lead.length,
    ...(m[2] ? { bullet: m[2] as '-' | '*' | '+' } : { digits: m[3], delim: m[4] as '.' | ')' }),
    content,
    empty,
  };
}

/**
 * Reads one line (without its line break) at index `line` and says what it is; `state` moves on. Lines must come in order from
 * the text's start (or from a line outside any list and outside a fence).
 */
export function listRole(state: ListState, raw: string, line: number): ListRole {
  const { open } = state;
  const top = open[open.length - 1];
  if (state.fence) {
    const f = FENCE_RE.exec(raw);
    if (f && f[1] === state.fence) state.fence = '';
    return top ? { kind: 'inside', owner: top.line, depth: open.length - 1, lazy: false } : { kind: 'outside' };
  }
  if (raw.trim() === '') {
    state.paragraph = false;
    return open.length ? { kind: 'blank' } : { kind: 'outside' };
  }
  const w = leadColumns(raw);
  const m = itemMarker(raw);
  // the level the line stands at: the open items whose content it reaches
  let k = open.length;
  while (k > 0 && w < open[k - 1].content) k--;
  const base = k ? open[k - 1].content : 0;
  // a marker 4 or more columns past the content of the item it would stand in (past the margin at the top) is code or text,
  // never an item (R13-G16-B3: „    - c“ under „  2. b“, whose content starts at 5, is a lazy line of „b“ in md4c, not an item)
  if (m && w < base + 4) {
    // a new list (no item of this level is closed by the line) after a paragraph: an ordered one only from 1 (CommonMark)
    const startsList = k === open.length;
    if (!(startsList && state.paragraph && m.digits !== undefined && Number(m.digits) !== 1)) {
      open.length = k;
      open.push({ line, content: m.content });
      state.paragraph = !m.empty;
      return { kind: 'item', marker: m, depth: k, parent: k ? open[k - 1].line : -1 };
    }
  }
  const block = BLOCK_RE.test(raw);
  // a lazy line: the paragraph of the deepest item goes on, however little the line is indented
  if (top && state.paragraph && !block && w < top.content) return { kind: 'inside', owner: top.line, depth: open.length - 1, lazy: true };
  open.length = k;
  const f = FENCE_RE.exec(raw);
  if (f) state.fence = f[1];
  // indented code (4 columns past the content, no paragraph open) is no paragraph
  state.paragraph = !block && !(w >= base + 4 && !state.paragraph);
  return k ? { kind: 'inside', owner: open[k - 1].line, depth: k - 1, lazy: false } : { kind: 'outside' };
}
