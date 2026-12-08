// Styled writing (r13-u14 requirement 2; U-E16, Robin N069 Frage 3 „Gestaltet, Zeichen leise“): the rules that say how the app's
// Markdown looks while it is written. Nothing is hidden and nothing is converted – the text stays exactly the typed text (the
// round trip is byte-equal, Konzept §15); the rules only name stretches of it: whole lines (headings H1–H3, quote, code block,
// table) and stretches inside a line (the marks `#`, `**`, `-`, `[ ]`, backticks …; bold, italic, struck, inline code, link
// text, the text of a ticked task). Code blocks and tables are monospace and nothing else.
// One rule set for both platforms: the web field (CodeMirror 6, CodeMirrorField.web.tsx) reads the tree its language keeps
// incrementally and asks only for the visible lines; natively the field splits the whole text into styled pieces
// (markdownSegments). The parser is @lezer/markdown – CommonMark like the reader's md4c, with the reader's extensions (tables,
// strikethrough, task lists; no bare-URL links). One known difference (R13-U14-B3): a line right after a table without a blank
// line ends the table here (GFM: a heading, a paragraph), while md4c keeps it as a row of the table. Pure TypeScript, deterministic.
// r13-g16 (G16-E5): the spaces before a sub-item's marker are a stretch of their own (`indent`, with the item's level) – the look
// draws them as wide as the reader indents that level, without changing a character.

import { type MarkdownParser, parser as commonmark, Strikethrough, Table, TaskList } from '@lezer/markdown';

/** The reader's Markdown (md4c with tables, strikethrough and task lists – MD4CParser.cpp – and no permissive autolinks). */
export const MARKDOWN_EXTENSIONS = [Table, TaskList, Strikethrough];

/** The parser of the styled field (the web field's language wraps the same one). */
export const markdownStyleParser: MarkdownParser = commonmark.configure(MARKDOWN_EXTENSIONS);

/** A syntax tree of the parser (the web field hands in the one its language keeps). */
export type MarkdownTree = ReturnType<MarkdownParser['parse']>;

/** How whole lines look: headings in the reader's sizes (H4–H6 as H3, like the reader), quote, code block, table. */
export type LineStyle = 'h1' | 'h2' | 'h3' | 'quote' | 'code' | 'table';

/**
 * How a stretch inside a line looks: a mark (quiet, one step smaller), bold, italic, struck, inline code, link text, ticked task,
 * and the indentation of a sub-item (r13-g16: drawn as wide as its level reads).
 */
export type SpanStyle = 'mark' | 'strong' | 'em' | 'strike' | 'code' | 'link' | 'done' | 'indent';

/** Every line that touches [from, to) has `style`. */
export interface StyledLines {
  from: number;
  to: number;
  style: LineStyle;
}

export interface StyledSpan {
  from: number;
  to: number;
  style: SpanStyle;
  /** `indent`: the sub-item's level (1 = a sub-item of a top-level item). */
  level?: number;
}

/** Characters before a list marker looked at for its indentation (a level-3 item has 12 spaces). */
const INDENT_LOOKBACK = 64;

export interface MarkdownStyles {
  lines: StyledLines[];
  /** Sorted by `from` (stable: an outer stretch before the inner one that starts at the same place). */
  spans: StyledSpan[];
}

type Node = NonNullable<MarkdownTree['topNode']['firstChild']>;

/** Nodes that are a mark as a whole. */
const MARK_NODES = new Set(['HeaderMark', 'QuoteMark', 'ListMark', 'TaskMarker', 'EmphasisMark', 'StrikethroughMark', 'CodeMark', 'LinkMark', 'LinkTitle', 'LinkLabel', 'HorizontalRule']);

/** Inline nodes whose text between their first and their last mark is styled (the marks stay marks). */
const BETWEEN_MARKS: Readonly<Record<string, SpanStyle>> = { StrongEmphasis: 'strong', Emphasis: 'em', Strikethrough: 'strike', InlineCode: 'code' };

/** Blocks shown as they are: monospace lines for code and tables, plain for HTML and link definitions – no rule inside. */
const PLAIN_BLOCKS: Readonly<Record<string, LineStyle | null>> = {
  FencedCode: 'code',
  CodeBlock: 'code',
  Table: 'table',
  HTMLBlock: null,
  CommentBlock: null,
  ProcessingInstructionBlock: null,
  LinkReference: null,
};

const HEADINGS: Readonly<Record<string, LineStyle>> = {
  ATXHeading1: 'h1',
  ATXHeading2: 'h2',
  ATXHeading3: 'h3',
  ATXHeading4: 'h3',
  ATXHeading5: 'h3',
  ATXHeading6: 'h3',
  SetextHeading1: 'h1',
  SetextHeading2: 'h2',
};

/** [end of the opening mark, start of the closing mark] of an inline node (the parser makes the node only with both marks). */
function betweenMarks(node: Node): [number, number] {
  return [node.firstChild!.to, node.lastChild!.from];
}

/** The text of a link between `[` and `]` (a link node always holds both). */
function linkText(node: Node): [number, number] {
  const marks = node.getChildren('LinkMark');
  return [marks[0].to, marks[1].from];
}

/**
 * The styles of the nodes of `tree` that touch [from, to) (default: all). `slice` reads the text (a ticked task is told by its
 * marker). Positions are those of the tree (the web field's document positions; natively string offsets).
 */
export function markdownStyles(tree: MarkdownTree, slice: (from: number, to: number) => string, from = 0, to: number = tree.length): MarkdownStyles {
  const lines: StyledLines[] = [];
  const spans: StyledSpan[] = [];
  const span = (a: number, b: number, style: SpanStyle) => {
    if (b > a) spans.push({ from: a, to: b, style });
  };
  tree.iterate({
    from,
    to,
    enter(ref) {
      const name = ref.name;
      if (name === 'ListMark') {
        // G16-E5: the spaces before a sub-item's marker (at the line's start or after a quote mark) carry its level
        let level = 0;
        for (let p = ref.node.parent?.parent; p; p = p.parent) if (p.name === 'ListItem') level++;
        if (level > 0) {
          const before = slice(Math.max(0, ref.from - INDENT_LOOKBACK), ref.from);
          const run = / *$/.exec(before)![0].length;
          const lead = before[before.length - run - 1];
          if (run > 0 && (lead === undefined || lead === '\n' || lead === '>')) spans.push({ from: ref.from - run, to: ref.from, style: 'indent', level });
        }
        span(ref.from, ref.to, 'mark');
        return false;
      }
      if (name in PLAIN_BLOCKS) {
        const style = PLAIN_BLOCKS[name];
        if (style) lines.push({ from: ref.from, to: ref.to, style });
        return false;
      }
      const heading = HEADINGS[name];
      if (heading) {
        lines.push({ from: ref.from, to: ref.to, style: heading });
        return;
      }
      if (name === 'Blockquote') {
        lines.push({ from: ref.from, to: ref.to, style: 'quote' });
        return;
      }
      if (MARK_NODES.has(name)) {
        span(ref.from, ref.to, 'mark');
        return false;
      }
      const between = BETWEEN_MARKS[name];
      if (between) {
        const [a, b] = betweenMarks(ref.node);
        span(a, b, between);
        // on into the marks (and the emphasis nested inside)
        return;
      }
      if (name === 'Link') {
        const [a, b] = linkText(ref.node);
        span(a, b, 'link');
        return;
      }
      if (name === 'URL') {
        // the address of a link or an image is a mark; an autolink `<https://…>` shows its address as the link
        span(ref.from, ref.to, ref.node.parent?.name === 'Autolink' ? 'link' : 'mark');
        return false;
      }
      if (name === 'Escape') {
        span(ref.from, ref.from + 1, 'mark');
        return false;
      }
      if (name === 'Task') {
        const marker = ref.node.getChild('TaskMarker');
        if (marker && /\[[xX]\]/.test(slice(marker.from, marker.to))) {
          // the text after the box without the space before it: the stroke starts at the first letter, as in the reader
          const rest = slice(marker.to, ref.to);
          span(marker.to + rest.length - rest.trimStart().length, ref.to, 'done');
        }
        return;
      }
      return;
    },
  });
  // stable: an outer stretch keeps its place before an inner one that starts at the same position
  spans.sort((a, b) => a.from - b.from);
  return { lines, spans };
}

/** One piece of the text with everything that styles it: the style of its line and the stretches it lies in. */
export interface StyledSegment {
  from: number;
  to: number;
  /** Styles of the piece's line (a heading in a quote has both), in a fixed order. */
  line: readonly LineStyle[];
  /** Stretches the piece lies in, in a fixed order (a mark inside bold has both). */
  spans: readonly SpanStyle[];
  /** r13-g16: a piece of a sub-item's indentation – its level (the look draws its spaces that wide). */
  indent?: number;
}

const LINE_ORDER: readonly LineStyle[] = ['h1', 'h2', 'h3', 'quote', 'code', 'table'];
const SPAN_ORDER: readonly SpanStyle[] = ['mark', 'strong', 'em', 'strike', 'code', 'link', 'done', 'indent'];
const INDENT_INDEX = SPAN_ORDER.indexOf('indent');

/** Start offsets of the lines of `text` (a line break belongs to the line before it; `\r\n` counts as one break). */
export function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return starts;
}

/** Index of the line holding `offset` (binary search in `starts`). */
function lineIndex(starts: readonly number[], offset: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * The whole text as consecutive styled pieces (natively the field's `Text` children): they cover [0, text.length) without gap
 * or overlap – joined they are the text, byte for byte. Neighbours with the same styles are one piece (also across lines).
 */
export function markdownSegments(text: string, tree: MarkdownTree = markdownStyleParser.parse(text)): StyledSegment[] {
  if (text.length === 0) return [];
  const styles = markdownStyles(tree, (a, b) => text.slice(a, b));
  const starts = lineStarts(text);
  // line styles per line, as bits in LINE_ORDER
  const lineBits = new Uint8Array(starts.length);
  for (const l of styles.lines) {
    const bit = 1 << LINE_ORDER.indexOf(l.style);
    const last = lineIndex(starts, Math.max(l.from, l.to - 1));
    for (let i = lineIndex(starts, l.from); i <= last; i++) lineBits[i] |= bit;
  }
  // span events: +1 at the start, −1 at the end of each stretch, per style
  const cuts = new Set<number>([0, text.length]);
  for (const s of styles.spans) {
    cuts.add(s.from);
    cuts.add(s.to);
  }
  for (const start of starts) cuts.add(start);
  const points = [...cuts].filter((p) => p >= 0 && p <= text.length).sort((a, b) => a - b);
  const opens = new Map<number, StyledSpan[]>();
  for (const s of styles.spans) {
    const list = opens.get(s.from);
    if (list) list.push(s);
    else opens.set(s.from, [s]);
  }
  const counts = new Array<number>(SPAN_ORDER.length).fill(0);
  const ends = new Map<number, number[]>();
  const out: StyledSegment[] = [];
  let key = '';
  /** The level of the indentation stretch open now (they never overlap). */
  let level = 0;
  for (let p = 0; p < points.length - 1; p++) {
    const a = points[p];
    const b = points[p + 1];
    for (const k of ends.get(a) ?? []) counts[k]--;
    ends.delete(a);
    for (const s of opens.get(a) ?? []) {
      const k = SPAN_ORDER.indexOf(s.style);
      counts[k]++;
      if (k === INDENT_INDEX) level = s.level ?? 1;
      const list = ends.get(s.to);
      if (list) list.push(k);
      else ends.set(s.to, [k]);
    }
    const bits = lineBits[lineIndex(starts, a)];
    const line = LINE_ORDER.filter((_, i) => bits & (1 << i));
    const spans = SPAN_ORDER.filter((_, i) => counts[i] > 0);
    const indent = counts[INDENT_INDEX] > 0 ? level : undefined;
    const nextKey = `${line.join(',')}|${spans.join(',')}|${indent ?? ''}`;
    const prev = out[out.length - 1];
    // an indentation piece stays a piece of its own (its width depends on its length)
    if (prev && nextKey === key && prev.to === a && indent === undefined) prev.to = b;
    else out.push(indent === undefined ? { from: a, to: b, line, spans } : { from: a, to: b, line, spans, indent });
    key = nextKey;
  }
  return out;
}
