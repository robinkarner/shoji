// Writing comfort in the Markdown editor (r12c/p16a requirement 4b; Konzept §15, Robin's document
// ):
// pure edits of a text with its selection – bold, italic, link around the selection, continuing and ending a list on Enter,
// indenting list lines on Tab, the current line as a heading (r13-u1, U-E2) – and HTML from the clipboard turned into Markdown
// with an own tokenizer (no DOM, no package).
// The editor applies the result (web: as one native edit, so the browser's own text undo keeps working).
// r13-g16 (G16-E1 to E4): Tab nests an item under the item above it with 4 spaces, the list structure from markdownLists.ts.

import { leadColumns, type ListRole, listRole, newListState } from './markdownLists';

/** A text with its selection [start, end) – start === end is the caret. */
export interface TextState {
  text: string;
  start: number;
  end: number;
}

/** One replacement that turns `prev` into `next`: the range [from, to) of `prev` replaced by `insert` (common head and tail kept). */
export interface Replacement {
  from: number;
  to: number;
  insert: string;
}

/** The smallest single replacement from `prev` to `next` (the editor applies it as one native edit). */
export function replacementOf(prev: string, next: string): Replacement {
  let head = 0;
  const max = Math.min(prev.length, next.length);
  while (head < max && prev.charCodeAt(head) === next.charCodeAt(head)) head++;
  let tail = 0;
  while (tail < max - head && prev.charCodeAt(prev.length - 1 - tail) === next.charCodeAt(next.length - 1 - tail)) tail++;
  return { from: head, to: prev.length - tail, insert: next.slice(head, next.length - tail) };
}

const clampState = (s: TextState): TextState => {
  const start = Math.max(0, Math.min(s.text.length, Math.min(s.start, s.end)));
  const end = Math.max(start, Math.min(s.text.length, Math.max(s.start, s.end)));
  return { text: s.text, start, end };
};

/** Length of the run of `ch` ending at `i` (exclusive) going left, and starting at `i` going right. */
function runLeft(text: string, i: number, ch: string): number {
  let n = 0;
  while (i - n - 1 >= 0 && text[i - n - 1] === ch) n++;
  return n;
}
function runRight(text: string, i: number, ch: string): number {
  let n = 0;
  while (i + n < text.length && text[i + n] === ch) n++;
  return n;
}

/**
 * Strg/Cmd+B (`**`) and Strg/Cmd+I (`*`): wraps the selection in the mark, or takes the mark away when the selection already
 * stands in exactly it („***x***“ counts as bold and italic). Whitespace at the edges of the selection stays outside the marks
 * (Markdown ignores „** x **“). Without a selection the pair is inserted with the caret between. The selection stays on the text.
 */
export function wrapSelection(state: TextState, mark: '**' | '*'): TextState {
  const s = clampState(state);
  const ch = mark[0];
  const n = mark.length;
  let { start, end } = s;
  const { text } = s;
  // whitespace at the edges stays outside
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  if (start === end && s.start !== s.end) return s; // only whitespace selected
  // unwrap: the marks stand right around the selection (a run of n, or of 3 = bold and italic)
  const left = runLeft(text, start, ch);
  const right = runRight(text, end, ch);
  const around = Math.min(left, right);
  if (start < end && around >= n && (around === n || around === 3)) {
    const next = text.slice(0, start - n) + text.slice(start, end) + text.slice(end + n);
    return { text: next, start: start - n, end: end - n };
  }
  // unwrap: the selection itself starts and ends with the marks
  const inner = text.slice(start, end);
  const innerLeft = runRight(inner, 0, ch);
  const innerRight = runLeft(inner, inner.length, ch);
  const innerAround = Math.min(innerLeft, innerRight);
  if (inner.length > 2 * n && innerAround >= n && (innerAround === n || innerAround === 3)) {
    const next = text.slice(0, start) + inner.slice(n, inner.length - n) + text.slice(end);
    return { text: next, start, end: end - 2 * n };
  }
  const next = text.slice(0, start) + mark + inner + mark + text.slice(end);
  return { text: next, start: start + n, end: end + n };
}

/** Text of a link without a selection (Strg/Cmd+K on the caret). */
export const LINK_PLACEHOLDER = 'Link';

/**
 * Strg/Cmd+K: a link around the selection – „[Auswahl]()“ with the caret in the address. A selection that is an address itself
 * becomes the address („[](https://…)“, caret in the text). Without a selection „[Link]()“, caret in the address.
 */
export function wrapLink(state: TextState): TextState {
  const s = clampState(state);
  const { text, start, end } = s;
  const sel = text.slice(start, end);
  if (/^(https?:\/\/|mailto:)\S+$/i.test(sel.trim())) {
    const url = sel.trim();
    const next = `${text.slice(0, start)}[](${url})${text.slice(end)}`;
    return { text: next, start: start + 1, end: start + 1 };
  }
  const label = sel || LINK_PLACEHOLDER;
  const next = `${text.slice(0, start)}[${label}]()${text.slice(end)}`;
  const caret = start + label.length + 3;
  return { text: next, start: caret, end: caret };
}

/** Start and end of the line around index `i` (end without the line break). */
function lineAt(text: string, i: number): { start: number; end: number } {
  const start = text.lastIndexOf('\n', i - 1) + 1;
  const nl = text.indexOf('\n', i);
  return { start, end: nl < 0 ? text.length : nl };
}

/** The list marker at the start of a line: indentation, the marker as written, and what the next item starts with. */
interface ListMarker {
  indent: string;
  /** The whole marker with its space(s), e.g. „- [x] “ or „12. “. */
  marker: string;
  /** The marker of the next item: „- [ ] “ (unchecked) after a task, „13. “ after „12. “. */
  next: string;
}

const TASK_RE = /^(\s*)([-*+])(\s+)\[[ xX]\](\s+)/;
const BULLET_RE = /^(\s*)([-*+])(\s+)/;
const ORDERED_RE = /^(\s*)(\d{1,9})([.)])(\s+)/;

function listMarker(line: string): ListMarker | undefined {
  let m = TASK_RE.exec(line);
  if (m) return { indent: m[1], marker: m[0].slice(m[1].length), next: `${m[2]}${m[3]}[ ]${m[4]}` };
  m = ORDERED_RE.exec(line);
  if (m) return { indent: m[1], marker: m[0].slice(m[1].length), next: `${Number(m[2]) + 1}${m[3]}${m[4]}` };
  m = BULLET_RE.exec(line);
  if (m) return { indent: m[1], marker: m[0].slice(m[1].length), next: `${m[2]}${m[3]}` };
  return undefined;
}

/**
 * Enter in a list line: the next line starts with the next marker („- “, „- [ ] “, „n+1. “, same indentation); the text after
 * the caret moves along. Enter in an empty sub-item steps it one level up like Umschalt+Tab (r13-g16, G16-E4); in an empty
 * top-level item it ends the list: the marker goes and a blank line separates the list from what follows (Obsidian keeps the
 * line, but then Markdown reads the next line into the last item). undefined: not in a list line, or the caret stands inside
 * the marker – Enter does what it always does.
 */
export function continueList(state: TextState): TextState | undefined {
  const s = clampState(state);
  const { text, start, end } = s;
  const line = lineAt(text, start);
  const m = listMarker(text.slice(line.start, line.end));
  if (!m) return undefined;
  const contentStart = line.start + m.indent.length + m.marker.length;
  if (start < contentStart) return undefined;
  const rest = text.slice(end, lineAt(text, end).end);
  const content = text.slice(contentStart, line.end);
  if (!content.trim() && start === end) {
    // G16-E4: an empty sub-item goes one level up (the caret stays in it); only at the top Enter ends the list
    const up = m.indent ? indentLines(s, true) : undefined;
    if (up && up.text !== text) return up;
    // an empty item ends the list: the marker goes (the indentation too); after a list line a blank line follows, so what is
    // typed next is a paragraph of its own (Markdown would otherwise take it into the last item)
    const before = text.slice(0, line.start);
    const prevLine = line.start > 0 ? text.slice(lineAt(text, line.start - 1).start, line.start - 1) : '';
    // the previous line belongs to the list: an item, or an item's indented continuation
    const gap = listMarker(prevLine) || (prevLine.trim() && /^\s/.test(prevLine)) ? '\n' : '';
    const next = before + gap + text.slice(line.end);
    const caret = line.start + gap.length;
    return { text: next, start: caret, end: caret };
  }
  const insert = `\n${m.indent}${m.next}`;
  const next = text.slice(0, start) + insert + rest.replace(/^\s+/, '') + text.slice(end + rest.length);
  const caret = start + insert.length;
  return { text: next, start: caret, end: caret };
}

/**
 * Spaces a sub-item stands in from its parent item (r13-g16, G16-E2): CommonMark-safe under „-“, „*“, „+“, „- [ ]“ and „1.“ to
 * „99.“, robust when a number grows, like Obsidian's Tab of 4 columns. A wider marker („100. “) takes its content column.
 */
export const LIST_INDENT = '    ';

/** The lines of a text and where each starts. */
function splitLines(text: string): { lines: string[]; starts: number[] } {
  const lines = text.split('\n');
  const starts: number[] = [];
  let at = 0;
  for (const l of lines) {
    starts.push(at);
    at += l.length + 1;
  }
  return { lines, starts };
}

/** Index of the line starting at or holding `offset`. */
function lineIndexAt(starts: readonly number[], offset: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** A line's new start: `lead` columns of spaces in place of its old whitespace, `digits` in place of an ordered item's number. */
interface LineChange {
  /** Characters of the old start that are replaced (whitespace, and the number when it changes). */
  from: number;
  /** The new start. */
  insert: string;
}

/**
 * Tab / Umschalt+Tab on list lines (r13-g16, G16-E1 to E3; N098 V420): Tab makes the item a sub-item of the item above it
 * – one level deeper, never more than one below it; without an item above at its level (the first item of a list) nothing
 * changes. Umschalt+Tab lifts the item one level; at the top nothing changes. An item moves with what belongs to it (its
 * sub-items, continuation lines), several touched items move together and keep their structure; when the first can not move,
 * none does. Indentation (G16-E2): the siblings' it joins, else 4 spaces past its parent (a wider marker: its content column);
 * the levels of older texts (2 or 3 spaces) count as they are. An ordered item (G16-E3) indented starts its sub-list with 1 –
 * or counts on the one right above –, outdented it counts on the level it joins; the delimiter stays, items after it keep their
 * numbers (the reader counts itself). Never a tab character. The caret and the selection move with their text.
 * Returns the state unchanged when a list line can not move (Tab is taken there – G16-E1), undefined outside lists (Tab stays
 * the focus change, G16-E7).
 */
export function indentLines(state: TextState, outdent: boolean): TextState | undefined {
  const s = clampState(state);
  const { text } = s;
  const { lines, starts } = splitLines(text);
  const firstLine = lineIndexAt(starts, s.start);
  // a selection ending right at a line start does not take that line
  const lastIndex = s.end > s.start && text[s.end - 1] === '\n' ? s.end - 1 : s.end;
  const lastLine = lineIndexAt(starts, lastIndex);

  // the list structure from the text's start through the end of the list block that holds the selection
  const roles: ListRole[] = [];
  const st = newListState();
  for (let i = 0; i < lines.length; i++) {
    const r = listRole(st, lines[i], i);
    roles.push(r);
    if (i > lastLine && r.kind === 'outside') break;
  }
  const items = new Map<number, Extract<ListRole, { kind: 'item' }>>();
  roles.forEach((r, i) => {
    if (r.kind === 'item') items.set(i, r);
  });

  // the items the selection touches (a continuation line stands for its item); a line outside a list: no list edit
  const touched: number[] = [];
  for (let i = firstLine; i <= lastLine; i++) {
    const r = roles[i];
    if (r.kind === 'outside') return undefined;
    if (r.kind === 'blank') continue;
    const item = r.kind === 'item' ? i : r.owner;
    if (!touched.includes(item)) touched.push(item);
  }
  if (!touched.length) return undefined;

  const parentOf = (i: number) => items.get(i)!.parent;
  const isBelow = (i: number, root: number) => {
    for (let p = parentOf(i); p >= 0; p = parentOf(p)) if (p === root) return true;
    return false;
  };
  const roots = touched.filter((t) => !touched.some((o) => o !== t && isBelow(t, o))).sort((a, b) => a - b);
  const depth = (i: number) => items.get(i)!.depth;
  /** The item before `i` at its level under the same parent (-1: it is the first). */
  const prevSibling = (i: number) => {
    for (let j = i - 1; j >= 0; j--) {
      const r = roles[j];
      if (r.kind === 'outside') return -1;
      if (r.kind !== 'item') continue;
      if (r.depth === depth(i)) return j;
      if (r.depth < depth(i)) return -1;
    }
    return -1;
  };
  if (!outdent && prevSibling(roots[0]) < 0) return s;
  if (outdent && depth(roots[0]) === 0) return s;
  const moving = outdent ? roots.filter((r) => depth(r) > 0) : roots;

  /** The last line of an item with everything that belongs to it (sub-items, continuation and lazy lines; no blank lines at the end). */
  const subtreeEnd = (root: number) => {
    let last = root;
    for (let j = root + 1; j < roles.length; j++) {
      const r = roles[j];
      if (r.kind === 'blank') continue;
      const owner = r.kind === 'item' ? j : r.kind === 'inside' ? r.owner : -1;
      if (owner !== root && !(owner >= 0 && isBelow(owner, root))) break;
      last = j;
    }
    return last;
  };

  // new depth, indentation (columns), content column and number of every moved item; the others keep theirs
  const newDepth = new Map<number, number>();
  const newIndent = new Map<number, number>();
  const newContent = new Map<number, number>();
  const newDigits = new Map<number, string>();
  const changes = new Map<number, LineChange>();
  const depthNow = (i: number) => newDepth.get(i) ?? depth(i);
  const indentNow = (i: number) => newIndent.get(i) ?? items.get(i)!.marker.indent;
  const contentNow = (i: number) => newContent.get(i) ?? items.get(i)!.marker.content;
  const digitsNow = (i: number) => newDigits.get(i) ?? items.get(i)!.marker.digits;
  const step = outdent ? -1 : 1;

  for (const root of moving) {
    const m = items.get(root)!.marker;
    const end = subtreeEnd(root);
    const want = depth(root) + step;
    for (let j = root; j <= end; j++) if (items.has(j)) newDepth.set(j, depth(j) + step);
    // where it lands: the nearest item above at its new level (a sibling) or one above it (the parent)
    let sibling = -1;
    let parent = -1;
    for (let j = root - 1; j >= 0; j--) {
      if (!items.has(j)) {
        if (roles[j].kind === 'outside') break;
        continue;
      }
      const d = depthNow(j);
      if (d === want) {
        sibling = j;
        break;
      }
      if (d < want) {
        parent = j;
        break;
      }
    }
    const indent = sibling >= 0 ? indentNow(sibling) : parent >= 0 ? indentNow(parent) + Math.max(LIST_INDENT.length, contentNow(parent) - indentNow(parent)) : 0;
    // G16-E3: an ordered item counts on an ordered sibling with its delimiter, else it starts at 1
    let digits = m.digits;
    if (m.digits !== undefined) {
      const sib = sibling >= 0 ? items.get(sibling)!.marker : undefined;
      const sibDigits = sibling >= 0 ? digitsNow(sibling) : undefined;
      digits = sib && sibDigits !== undefined && sib.delim === m.delim ? String(Number(sibDigits) + 1) : '1';
    }
    const content = indent + (m.content - m.indent) + ((digits?.length ?? 0) - (m.digits?.length ?? 0));
    const shift = content - m.content;
    newIndent.set(root, indent);
    newContent.set(root, content);
    if (digits !== undefined) newDigits.set(root, digits);
    changes.set(root, { from: m.lead + (digits !== m.digits ? m.digits!.length : 0), insert: ' '.repeat(indent) + (digits !== m.digits ? digits! : '') });
    // what belongs to it moves with its content column (lazy lines stay lazy, blank lines blank)
    for (let j = root + 1; j <= end; j++) {
      const r = roles[j];
      if (r.kind === 'blank' || (r.kind === 'inside' && r.lazy)) continue;
      const lead = /^[ \t]*/.exec(lines[j])![0];
      const cols = Math.max(0, leadColumns(lines[j]) + shift);
      changes.set(j, { from: lead.length, insert: ' '.repeat(cols) });
      if (r.kind === 'item') {
        newIndent.set(j, cols);
        newContent.set(j, r.marker.content + shift);
      }
    }
  }
  if (!changes.size) return s;

  // the new text, the selection's ends moved with the text of their line (inside a changed start: kept inside the new one)
  const out = lines.slice();
  const move = (offset: number) => {
    const i = lineIndexAt(starts, offset);
    let shift = 0;
    for (const [j, c] of changes) if (j < i) shift += c.insert.length - c.from;
    const c = changes.get(i);
    const r = offset - starts[i];
    if (!c) return offset + shift;
    const d = c.insert.length - c.from;
    return starts[i] + shift + (r >= c.from ? r + d : Math.max(0, Math.min(c.insert.length, r + d)));
  };
  for (const [j, c] of changes) out[j] = c.insert + lines[j].slice(c.from);
  const start = move(s.start);
  const end = s.end === s.start ? start : move(s.end);
  return { text: out.join('\n'), start: Math.min(start, end), end: Math.max(start, end) };
}

// ── Headings (r13-u1, U-E2) ──

/** A heading level the editor sets: 1–3; 0 = normal text. */
export type HeadingStep = 0 | 1 | 2 | 3;

/** Quote marks at the start of a line („> “, nested): a heading inside a quote stays inside it. */
const QUOTE_PREFIX_RE = /^(?:[ \t]{0,3}>[ \t]?)*/;
/** An ATX heading's marker (up to three spaces, 1–6 „#“, then a space or the line's end). */
const HEADING_MARK_RE = /^[ \t]{0,3}(#{1,6})(?:[ \t]+|$)/;
/** A list marker with an optional task box: a line made a heading leaves its list. */
const LIST_MARK_RE = /^[ \t]*(?:[-*+][ \t]+\[[ xX]\][ \t]+|[-*+][ \t]+|\d{1,9}[.)][ \t]+)/;

/** Heading level of a line (1–6), 0 for any other line. */
export function headingLevelOf(line: string): number {
  const rest = line.slice(QUOTE_PREFIX_RE.exec(line)![0].length);
  const m = HEADING_MARK_RE.exec(rest);
  return m ? m[1].length : 0;
}

/** The line with `level` (0: its heading marker goes; 1–3: „#“ × level, a heading or list marker before it goes). */
function withHeading(line: string, level: HeadingStep): { line: string; from: number; to: number } {
  const quote = QUOTE_PREFIX_RE.exec(line)![0];
  const rest = line.slice(quote.length);
  const heading = HEADING_MARK_RE.exec(rest);
  const list = heading || level === 0 ? null : LIST_MARK_RE.exec(rest);
  const old = heading?.[0] ?? list?.[0] ?? '';
  const mark = level > 0 ? `${'#'.repeat(level)} ` : '';
  return { line: quote + mark + rest.slice(old.length), from: quote.length + old.length, to: quote.length + mark.length };
}

const FENCE_MARK_RE = /^\s*(```|~~~)/;

/** The code fence open after a line (its marker, '' = none), given the one open before it. */
function fenceAfter(open: string, line: string): string {
  const m = FENCE_MARK_RE.exec(line);
  if (!m) return open;
  return !open ? m[1] : m[1] === open ? '' : open;
}

/** The code fence open at the start of `at` (a line start). */
function fenceAt(text: string, at: number): string {
  let open = '';
  let start = 0;
  while (start < at) {
    const nl = text.indexOf('\n', start);
    if (nl < 0 || nl >= at) break;
    open = fenceAfter(open, text.slice(start, nl));
    start = nl + 1;
  }
  return open;
}

/**
 * Sets the heading level of every line the selection touches (U-E2: the current line becomes a heading, not a new line
 * „## Überschrift“): 1–3 put „#“ × level in front – an existing heading or list marker goes, quote marks stay –, 0 takes the
 * heading marker away. Blank lines in a selection of several lines and lines inside a code fence stay as they are. The caret and
 * the selection move with the text of their line (inside the old marker: to the start of the text).
 */
export function setHeading(state: TextState, level: HeadingStep): TextState {
  const s = clampState(state);
  const { text } = s;
  const first = lineAt(text, s.start).start;
  const lastIndex = s.end > s.start && text[s.end - 1] === '\n' ? s.end - 1 : s.end;
  const last = lineAt(text, lastIndex).end;
  const lines = text.slice(first, last).split('\n');
  const single = lines.length === 1;
  let pos = first;
  let start = s.start;
  let end = s.end;
  let shift = 0;
  let fence = fenceAt(text, first);
  const out: string[] = [];
  for (const l of lines) {
    // a fence line and every line inside a fence stay code
    const code = !!fence || FENCE_MARK_RE.test(l);
    fence = fenceAfter(fence, l);
    const skip = (!single && l.trim() === '') || code;
    const r = skip ? { line: l, from: 0, to: 0 } : withHeading(l, level);
    const delta = r.line.length - l.length;
    // an offset in this line: after the old marker it moves by delta, inside it to the start of the text
    const move = (o: number) => (o < pos || o > pos + l.length ? o : o - pos < r.from ? pos + shift + r.to : o + shift + delta);
    if (s.start >= pos && s.start <= pos + l.length) start = move(s.start);
    if (s.end >= pos && s.end <= pos + l.length) end = move(s.end);
    out.push(r.line);
    shift += delta;
    pos += l.length + 1;
  }
  const next = text.slice(0, first) + out.join('\n') + text.slice(last);
  return { text: next, start: Math.min(start, end), end: Math.max(start, end) };
}

/** The level of the first line the selection touches that is no blank line (0 when none). */
function firstLevel(state: TextState): number {
  const s = clampState(state);
  const lastIndex = s.end > s.start && s.text[s.end - 1] === '\n' ? s.end - 1 : s.end;
  const lines = s.text.slice(lineAt(s.text, s.start).start, lineAt(s.text, lastIndex).end).split('\n');
  return headingLevelOf(lines.find((l) => l.trim() !== '') ?? lines[0]);
}

/** Strg/Cmd+1/2/3 (U-E2): the lines become headings of that level – or text again when the first already is one of it. */
export function toggleHeading(state: TextState, level: 1 | 2 | 3): TextState {
  return setHeading(state, firstLevel(state) === level ? 0 : level);
}

/** The toolbar's heading button (U-E2): the current line steps text → H1 → H2 → H3 → text (h4–h6 count as H3). */
export function cycleHeading(state: TextState): TextState {
  const level = Math.min(3, firstLevel(state));
  return setHeading(state, ((level + 1) % 4) as HeadingStep);
}

// ── The toolbar's formats (r14-gl6, G-E14; N378) ──

/** The prefix the toolbar's „Liste“ and „Checkbox“ switch. */
export type LinePrefix = '- ' | '- [ ] ';

/** Quote marks and indentation before a line's list marker: they stay. */
const LINE_LEAD_RE = /^(?:[ \t]{0,3}>[ \t]?)*[ \t]*/;
/** A list marker after the lead: a task („- [ ] “, „- [x] “), a bullet or a numbered one. */
const LEAD_TASK_RE = /^[-*+][ \t]+\[[ xX]\](?:[ \t]+|$)/;
const LEAD_BULLET_RE = /^[-*+](?:[ \t]+|$)/;
const LEAD_ORDERED_RE = /^\d{1,9}[.)](?:[ \t]+|$)/;

/** The list marker after a line's lead (its length and kind), none: ''. */
function leadMarker(rest: string): { mark: string; task: boolean } {
  const task = LEAD_TASK_RE.exec(rest);
  if (task) return { mark: task[0], task: true };
  const m = LEAD_BULLET_RE.exec(rest) ?? LEAD_ORDERED_RE.exec(rest);
  return { mark: m?.[0] ?? '', task: false };
}

/** The lines a selection touches: from the start of its first to the end of its last (a selection ending after „\n“ leaves the next). */
function touchedLines(s: TextState): { first: number; last: number } {
  const lastIndex = s.end > s.start && s.text[s.end - 1] === '\n' ? s.end - 1 : s.end;
  return { first: lineAt(s.text, s.start).start, last: lineAt(s.text, lastIndex).end };
}

/**
 * The toolbar's „Liste“ (`- `) and „Checkbox“ (`- [ ] `): every line the selection touches gets the prefix after its indentation
 * and quote marks – a list marker of the other kind (bullet, number, task) is replaced –, or, when all of them have it already,
 * loses it. Blank lines of a selection over several lines and lines of a code fence stay as they are; nothing is deleted. The caret
 * and the selection move with the text of their line (inside an old marker: to the start of the text), as setHeading does.
 */
export function toggleLinePrefix(state: TextState, prefix: LinePrefix): TextState {
  const s = clampState(state);
  const { text } = s;
  const { first, last } = touchedLines(s);
  const lines = text.slice(first, last).split('\n');
  const single = lines.length === 1;
  const wantTask = prefix !== '- ';
  // which lines take part, and whether all of them have the prefix already (then it goes)
  let fence = fenceAt(text, first);
  const parts = lines.map((l) => {
    const code = !!fence || FENCE_MARK_RE.test(l);
    fence = fenceAfter(fence, l);
    const lead = LINE_LEAD_RE.exec(l)![0];
    const marker = leadMarker(l.slice(lead.length));
    const has = marker.mark !== '' && marker.task === wantTask && (wantTask || LEAD_BULLET_RE.test(marker.mark));
    return { l, lead, marker, has, skip: code || (!single && l.trim() === '') };
  });
  const active = parts.filter((p) => !p.skip);
  if (active.length === 0) return s;
  const remove = active.every((p) => p.has);
  let pos = first;
  let start = s.start;
  let end = s.end;
  let shift = 0;
  const out: string[] = [];
  for (const p of parts) {
    const keep = p.skip || (!remove && p.has);
    const mark = remove ? '' : prefix;
    const line = keep ? p.l : p.lead + mark + p.l.slice(p.lead.length + p.marker.mark.length);
    const from = keep ? 0 : p.lead.length + p.marker.mark.length;
    const to = keep ? 0 : p.lead.length + mark.length;
    const delta = line.length - p.l.length;
    const move = (o: number) => (o < pos || o > pos + p.l.length ? o : o - pos < from ? pos + shift + to : o + shift + delta);
    if (s.start >= pos && s.start <= pos + p.l.length) start = move(s.start);
    if (s.end >= pos && s.end <= pos + p.l.length) end = move(s.end);
    out.push(line);
    shift += delta;
    pos += p.l.length + 1;
  }
  if (s.end > last) end = s.end + shift;
  const next = text.slice(0, first) + out.join('\n') + text.slice(last);
  return { text: next, start: Math.min(start, end), end: Math.max(start, end) };
}

/** What the toolbar's „Code“ marks in a new fence (G-E14: the text to type over). */
export const CODE_PLACEHOLDER = 'code';

/** A fence line of its own („```“ or „~~~“, nothing after it but spaces). */
const FENCE_ONLY_RE = /^[ \t]{0,3}(```|~~~)[ \t]*$/;

/**
 * The toolbar's „Code“: a selection in one line gets backticks around it (a longer run, spaced, where it holds one itself), a
 * selection over several lines a fence around its lines; again (backticks or a fence right around it) they go. Without a selection
 * a fence with „code“ marked inside: in a blank line there, else after the caret's line – nothing is cut. The selection stays on
 * the text.
 */
export function toggleCode(state: TextState): TextState {
  const s = clampState(state);
  const { text } = s;
  if (s.start === s.end) {
    const line = lineAt(text, s.start);
    const blank = text.slice(line.start, line.end).trim() === '';
    const at = blank ? line.start : line.end;
    const head = text.slice(0, at) + (blank ? '' : '\n') + '```\n';
    const next = `${head}${CODE_PLACEHOLDER}\n\`\`\`${text.slice(blank ? line.end : at)}`;
    return { text: next, start: head.length, end: head.length + CODE_PLACEHOLDER.length };
  }
  const { first, last } = touchedLines(s);
  // a fence right around the selection's lines goes
  const above = first > 0 ? lineAt(text, first - 1) : undefined;
  const below = last < text.length ? lineAt(text, last + 1) : undefined;
  if (above && below && FENCE_ONLY_RE.test(text.slice(above.start, above.end)) && FENCE_ONLY_RE.test(text.slice(below.start, below.end))) {
    const cut = first - above.start;
    return { text: text.slice(0, above.start) + text.slice(first, last) + text.slice(below.end), start: s.start - cut, end: s.end - cut };
  }
  if (text.slice(first, last).includes('\n')) {
    const next = `${text.slice(0, first)}\`\`\`\n${text.slice(first, last)}\n\`\`\`${text.slice(last)}`;
    return { text: next, start: s.start + 4, end: s.end + 4 };
  }
  // one line: whitespace at the edges stays outside
  let start = s.start;
  let end = s.end;
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  if (start === end) return s;
  // backticks right around it (also spaced, „`` a`b ``“) go
  const left = runLeft(text, start, '`');
  const right = runRight(text, end, '`');
  if (left > 0 && left === right) return { text: text.slice(0, start - left) + text.slice(start, end) + text.slice(end + right), start: start - left, end: end - left };
  if (text[start - 1] === ' ' && text[end] === ' ') {
    const l2 = runLeft(text, start - 1, '`');
    if (l2 > 0 && l2 === runRight(text, end + 1, '`')) return { text: text.slice(0, start - l2 - 1) + text.slice(start, end) + text.slice(end + l2 + 1), start: start - l2 - 1, end: end - l2 - 1 };
  }
  const inner = text.slice(start, end);
  const longest = Math.max(0, ...(inner.match(/`+/g) ?? []).map((r) => r.length));
  const ticks = '`'.repeat(longest + 1);
  const pad = longest > 0 ? ' ' : '';
  const open = ticks + pad;
  return { text: text.slice(0, start) + open + inner + pad + ticks + text.slice(end), start: start + open.length, end: end + open.length };
}

/** The table the toolbar puts (its first cell „A“ is marked). */
export const TABLE_BLOCK = '| A | B |\n| --- | --- |\n| 1 | 2 |';

/**
 * The toolbar's „Tabelle“: the block after the end of the selection's last line (in a blank line: there), a blank line before and
 * after it where text is, none doubled; the selection's text is kept. Its first cell is marked.
 */
export function insertTable(state: TextState): TextState {
  const s = clampState(state);
  const { text } = s;
  const { last } = touchedLines(s);
  const line = lineAt(text, last);
  const blank = text.slice(line.start, line.end).trim() === '';
  const head = text.slice(0, blank ? line.start : line.end);
  const tail = text.slice(line.end);
  const before = head === '' || head.endsWith('\n\n') ? '' : head.endsWith('\n') ? '\n' : '\n\n';
  const after = tail === '' || tail.startsWith('\n\n') ? '' : '\n';
  const cell = head.length + before.length + 2;
  return { text: head + before + TABLE_BLOCK + after + tail, start: cell, end: cell + 1 };
}

// ── Keys of the editor ──

/** The parts of a key event the editor looks at. */
export interface EditorKey {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  /** An input method is composing (no shortcut then). */
  isComposing?: boolean;
}

/** What a key does in the writing field: an edit of the text, the switch Lesen | Schreiben, or nothing (the key as usual). */
export type EditorKeyCommand = { kind: 'edit'; next: TextState } | { kind: 'mode' } | undefined;

/**
 * The editor's keys (requirement 4b): Strg/Cmd+B bold, Strg/Cmd+I italic, Strg/Cmd+K link, Strg/Cmd+E (also with Umschalt, the
 * fallback where Chrome keeps Strg+E) Lesen | Schreiben, Strg/Cmd+1/2/3 the line as heading H1/H2/H3 or text again (U-E2), Enter
 * continues or ends a list (after a heading it starts normal text: no marker follows), Tab and Umschalt+Tab indent list lines.
 * Everything else (and Tab outside a list: the focus change) stays with the field.
 */
export function editorKeyCommand(ev: EditorKey, state: TextState): EditorKeyCommand {
  if (ev.altKey || ev.isComposing) return undefined;
  const mod = ev.ctrlKey || ev.metaKey;
  const key = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
  if (mod && key === 'e') return { kind: 'mode' };
  if (mod) {
    if (ev.shiftKey) return undefined;
    // U-E2: Strg/Cmd+1/2/3 make the current line a heading of that level, or text again
    if (key === '1' || key === '2' || key === '3') return { kind: 'edit', next: toggleHeading(state, Number(key) as 1 | 2 | 3) };
    if (key === 'b') return { kind: 'edit', next: wrapSelection(state, '**') };
    if (key === 'i') return { kind: 'edit', next: wrapSelection(state, '*') };
    if (key === 'k') return { kind: 'edit', next: wrapLink(state) };
    return undefined;
  }
  if (key === 'Enter' && !ev.shiftKey) {
    const next = continueList(state);
    return next ? { kind: 'edit', next } : undefined;
  }
  if (key === 'Tab') {
    const next = indentLines(state, ev.shiftKey);
    return next ? { kind: 'edit', next } : undefined;
  }
  return undefined;
}

/**
 * Native: Enter has no key event with the caret – the field reports the new text. A line break typed at the caret of a list line
 * (`prev` + „\n“ at `caret`) continues or ends the list like Enter on the web; undefined: anything else.
 */
export function listEnterFromChange(prev: string, caret: number, next: string): TextState | undefined {
  if (next.length !== prev.length + 1 || next[caret] !== '\n') return undefined;
  if (next.slice(0, caret) !== prev.slice(0, caret) || next.slice(caret + 1) !== prev.slice(caret)) return undefined;
  return continueList({ text: prev, start: caret, end: caret });
}

// ── HTML from the clipboard → Markdown ──

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', shy: '', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', bdquo: '„', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', sbquo: '‚', euro: '€', copy: '©', reg: '®', trade: '™', times: '×', middot: '·', bull: '•', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß' };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, name: string) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name] ?? whole;
  });
}

function attr(attrs: string, name: string): string | undefined {
  const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs);
  return m ? decodeEntities(m[2] ?? m[3] ?? m[4] ?? '') : undefined;
}

/** Tags whose content is never text (styles, scripts, the document head). */
const SKIPPED = new Set(['script', 'style', 'head', 'title', 'template', 'noscript', 'svg', 'math']);
/** Block tags: their content starts and ends a line. */
const BLOCKS = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'nav', 'figure', 'figcaption', 'address', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'h4', 'h5', 'h6']);
/** Blocks separated by a blank line from what stands before and after. */
const SPACED = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'blockquote', 'table', 'figure', 'hr']);

interface InlineMark {
  /** What was written for the opening (empty: nothing, e.g. Google Docs' „bold“ wrapper with normal weight). */
  open: string;
  /** Position of the opening in the inline buffer. */
  at: number;
}

/**
 * HTML of the clipboard (web `paste` with text/html) as Markdown – for the basic tags h1–h3, p, br, strong/b, em/i, a, ul/ol/li,
 * code/pre and blockquote (Konzept §15); every other tag gives its text (tables row by row), scripts, styles and comments
 * nothing. Bold and italic also from inline styles (Google Docs writes `<span style="font-weight:700">` and wraps everything in a
 * `<b style="font-weight:normal">`). Text is taken as it is (no escaping of `*` or `_`); images are left out (C-E7: no images in
 * Runde 12). An own tokenizer, no DOM – the same on every platform.
 */
export function htmlToMarkdown(html: string): string {
  const out: string[] = [];
  let inline = '';
  let marker: string | undefined;
  let heading = '';
  const lists: { ordered: boolean; n: number; width: number }[] = [];
  let quote = 0;
  let pre = 0;
  let preText = '';
  let skip = 0;
  let gap = false;
  const marks: { name: string; mark: InlineMark }[] = [];
  const links: { at: number; href: string | undefined }[] = [];

  const quotePrefix = () => '> '.repeat(quote);
  const pushLine = (line: string) => out.push(line.trimEnd() === '' ? quotePrefix().trimEnd() : line);
  const blankLine = () => {
    if (out.length && out[out.length - 1].replace(/^(> ?)*/, '').trim() !== '') pushLine(quotePrefix());
  };
  /** Indentation of a line inside the open lists: the content column of every enclosing item (the current one too without marker). */
  const listIndent = (withMarker: boolean) => {
    const levels = withMarker ? lists.slice(0, -1) : lists;
    return levels.map((l) => ' '.repeat(l.width)).join('');
  };
  const flush = () => {
    // marks still open end with this line and open again on the next (emphasis does not run over a block); an empty one goes
    let text = inline;
    for (let i = marks.length - 1; i >= 0; i--) {
      const { open, at } = marks[i].mark;
      if (!open) continue;
      if (text.slice(at + open.length).trim()) text = text.trimEnd() + open;
      else text = text.slice(0, at) + text.slice(at + open.length);
    }
    text = text.replace(/[ \t]+$/g, '').replace(/^[ \t]+/, '');
    inline = '';
    links.length = 0; // a link does not run over a block either: its bracket stays as text
    for (const mk of marks) {
      mk.mark.at = inline.length;
      inline += mk.mark.open;
    }
    if (!text) return;
    if (gap) blankLine();
    gap = false;
    const lines = text.split('\n');
    lines.forEach((l, i) => {
      const lead = i === 0 && marker ? listIndent(true) + marker : listIndent(false);
      pushLine(quotePrefix() + lead + (i === 0 ? heading : '') + l.trimStart());
    });
    marker = undefined;
    heading = '';
  };
  const block = (spaced: boolean) => {
    // a paragraph right inside a list item carries the item's text: the marker waits for it
    if (marker && !inline.replace(/\*|`/g, '').trim()) return;
    flush();
    // tight lists: no blank lines between the items' paragraphs
    if (spaced && lists.length === 0) gap = true;
  };
  const openMark = (name: string, mark: string) => {
    marks.push({ name, mark: { open: mark, at: inline.length } });
    inline += mark;
  };
  const closeMark = (name: string) => {
    for (let i = marks.length - 1; i >= 0; i--) {
      if (marks[i].name !== name) continue;
      const { open, at } = marks.splice(i, 1)[0].mark;
      if (!open) return;
      const content = inline.slice(at + open.length);
      if (!content.trim()) {
        // nothing inside: no marks (the content's spaces stay)
        inline = inline.slice(0, at) + content;
        return;
      }
      // spaces at the edges go outside the marks („**x** “, not „**x **“)
      const lead = /^\s*/.exec(content)![0];
      const trail = /\s*$/.exec(content)![0];
      inline = `${inline.slice(0, at)}${lead}${open}${content.trim()}${open}${trail}`;
      return;
    }
  };

  const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<!(?:[^>]*)>|<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|[^<]+|</g;
  let m: RegExpExecArray | null;
  while ((m = TOKEN.exec(html))) {
    const token = m[0];
    const name = m[1]?.toLowerCase();
    if (!name) {
      if (token.startsWith('<!')) continue; // comment, doctype
      if (skip) continue;
      const text = decodeEntities(token);
      if (pre) {
        preText += text;
        continue;
      }
      const collapsed = text.replace(/\s+/g, ' ');
      inline += /(^|[\s\n])$/.test(inline) || inline === '' ? collapsed.replace(/^ /, '') : collapsed;
      continue;
    }
    const closing = token[1] === '/';
    const attrs = m[2] ?? '';
    if (SKIPPED.has(name)) {
      if (closing) skip = Math.max(0, skip - 1);
      else if (!/\/\s*$/.test(attrs)) skip++;
      continue;
    }
    if (skip) continue;
    if (pre && name !== 'pre' && name !== 'br') continue; // code, spans inside a code block: only its text
    switch (name) {
      case 'br':
        if (pre) preText += '\n';
        else inline = `${inline.replace(/[ \t]+$/, '')}  \n`; // hard line break
        break;
      case 'hr':
        block(true);
        pushLine(`${quotePrefix()}---`);
        gap = true;
        break;
      case 'h1':
      case 'h2':
      case 'h3':
        block(true);
        if (!closing) heading = `${'#'.repeat(Number(name[1]))} `;
        break;
      case 'blockquote':
        block(true);
        quote = Math.max(0, quote + (closing ? -1 : 1));
        break;
      case 'pre':
        if (!closing) {
          block(true);
          pre++;
          preText = '';
        } else if (pre) {
          pre--;
          const lines = preText.replace(/^\n/, '').replace(/\n+$/, '').split('\n');
          if (gap) blankLine();
          gap = false;
          const lead = quotePrefix() + listIndent(false);
          pushLine(`${lead}\`\`\``);
          for (const l of lines) pushLine(lead + l);
          pushLine(`${lead}\`\`\``);
          gap = true;
        }
        break;
      case 'ul':
      case 'ol':
        flush();
        if (!closing) {
          const start = Number(attr(attrs, 'start'));
          lists.push({ ordered: name === 'ol', n: Number.isFinite(start) && start > 0 ? start : 1, width: 2 });
          if (lists.length === 1) gap = true;
        } else {
          lists.pop();
          marker = undefined;
          if (lists.length === 0) gap = true;
        }
        break;
      case 'li':
        flush();
        if (closing) marker = undefined;
        else {
          const list = lists[lists.length - 1];
          if (!list) {
            marker = '- ';
          } else if (list.ordered) {
            marker = `${list.n}. `;
            list.width = marker.length;
            list.n += 1;
          } else {
            marker = '- ';
          }
        }
        break;
      case 'strong':
      case 'b': {
        if (closing) closeMark(name);
        else openMark(name, /font-weight\s*:\s*(normal|[1-4]00)\b/i.test(attr(attrs, 'style') ?? '') ? '' : '**');
        break;
      }
      case 'em':
      case 'i':
        if (closing) closeMark(name);
        else openMark(name, '*');
        break;
      case 'span': {
        if (closing) {
          closeMark('span-i');
          closeMark('span-b');
          break;
        }
        const style = attr(attrs, 'style') ?? '';
        openMark('span-b', /font-weight\s*:\s*(bold|[6-9]00)\b/i.test(style) ? '**' : '');
        openMark('span-i', /font-style\s*:\s*italic\b/i.test(style) ? '*' : '');
        break;
      }
      case 'code':
        if (closing) closeMark('code');
        else openMark('code', '`');
        break;
      case 'a': {
        if (!closing) {
          const href = attr(attrs, 'href');
          links.push({ at: inline.length, href: href && !/^\s*javascript:/i.test(href) ? href.trim() : undefined });
          inline += '[';
          break;
        }
        const link = links.pop();
        if (!link) break;
        const label = inline.slice(link.at + 1);
        if (!link.href || !label.trim()) inline = inline.slice(0, link.at) + label;
        else inline = `${inline.slice(0, link.at)}[${label.trim()}](${link.href})`;
        break;
      }
      case 'td':
      case 'th':
        if (!closing && !/(^|\n)$/.test(inline)) inline += ' | ';
        break;
      case 'img':
        break;
      default:
        if (BLOCKS.has(name)) block(SPACED.has(name));
        break;
    }
  }
  flush();
  // unclosed marks: whatever stands stays as text
  return out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\s*\n/, '')
    .trimEnd();
}
