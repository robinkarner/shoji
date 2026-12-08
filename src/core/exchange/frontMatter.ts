// YAML front matter of a Markdown file (r13-s5 requirements 2 and 4): the head between two lines „---“ that Obsidian, Jekyll and
// most editors show as properties. Writing: a fixed small subset – each value a JSON string, number, boolean or null (JSON
// scalars are valid YAML 1.2), lists as block lists of JSON strings, „[]“ when empty – so the reader below reads it back exactly.
// Reading: that subset and what notes from other apps commonly carry – plain, single- and double-quoted scalars, flow lists
// „[a, b]“, block lists, block scalars „|“ and „>“, comments; anything else (nested maps, anchors) is left out of `data` and
// counted in `skipped`, never an error. The body is the text after the closing line, byte for byte. Pure TypeScript.

export type FrontValue = string | number | boolean | null | string[];

/** One line of a head as written: key and value. */
export type FrontField = readonly [string, FrontValue];

function scalarText(v: string | number | boolean | null): string {
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'null';
  return String(v);
}

/** The head as text: „---“, one line per field (a list over several), „---“, each line ended with \n. */
export function formatFrontMatter(fields: readonly FrontField[]): string {
  const lines = ['---'];
  for (const [key, value] of fields) {
    if (Array.isArray(value)) {
      if (value.length === 0) lines.push(`${key}: []`);
      else lines.push(`${key}:`, ...value.map((v) => `  - ${JSON.stringify(v)}`));
    } else lines.push(`${key}: ${scalarText(value as string | number | boolean | null)}`);
  }
  lines.push('---');
  return `${lines.join('\n')}\n`;
}

export interface SplitFrontMatter {
  /** Was there a head (a first line „---“ and a closing line „---“ or „...“)? */
  present: boolean;
  /** The fields read (keys as written). */
  data: Record<string, FrontValue>;
  /** Keys whose value had a form this reader leaves out (a nested map, …). */
  skipped: string[];
  /** The text after the head – the whole text when there is none. */
  body: string;
  /** The head used Windows line ends (\r\n) – the file went through a Windows editor. */
  crlf: boolean;
}

const KEY_RE = /^([^\s#'"\-[{][^:]*?|"[^"]*"|'[^']*')[ \t]*:(?:[ \t]+(.*))?$/;
const LIST_ITEM_RE = /^([ \t]*)-(?:[ \t]+(.*))?$/;

function unquoteKey(key: string): string {
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) return key.slice(1, -1);
  return key;
}

/** Without a trailing comment („wert # Kommentar“); a „#“ inside a word stays. */
function withoutComment(text: string): string {
  const i = text.search(/[ \t]#/);
  return (i < 0 ? text : text.slice(0, i)).trim();
}

/** One scalar as YAML reads it (the common forms); a broken quoted one is taken as written. */
function parseScalar(raw: string): string | number | boolean | null {
  const text = raw.trim();
  if (text.startsWith('"')) {
    const end = text.lastIndexOf('"');
    const quoted = end > 0 ? text.slice(0, end + 1) : text;
    try {
      return JSON.parse(quoted) as string;
    } catch {
      return quoted.replace(/^"|"$/g, '');
    }
  }
  if (text.startsWith("'")) {
    const end = text.lastIndexOf("'");
    return (end > 0 ? text.slice(1, end) : text.slice(1)).replace(/''/g, "'");
  }
  const plain = withoutComment(text);
  if (plain === '' || plain === '~' || plain === 'null' || plain === 'Null' || plain === 'NULL') return null;
  if (/^(?:true|True|TRUE)$/.test(plain)) return true;
  if (/^(?:false|False|FALSE)$/.test(plain)) return false;
  if (/^[-+]?\d+(?:\.\d+)?$/.test(plain)) return Number(plain);
  return plain;
}

/** „[a, "b, c", 'd']“ → its items as strings (commas inside quotes stay). */
function parseFlowList(text: string): string[] {
  const inner = text.trim().slice(1, -1);
  const items: string[] = [];
  let cur = '';
  let quote = '';
  for (const ch of inner) {
    if (quote) {
      cur += ch;
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === ',') {
      items.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) items.push(cur);
  return items.map((s) => String(parseScalar(s) ?? '')).filter((s) => s !== '');
}

/** The head lines → fields; forms this reader leaves out land in `skipped`. */
function parseHead(lines: readonly string[]): { data: Record<string, FrontValue>; skipped: string[] } {
  const data: Record<string, FrontValue> = {};
  const skipped: string[] = [];
  let i = 0;
  const indented = (line: string) => /^[ \t]/.test(line) || line.trim() === '';
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || line.trimStart().startsWith('#')) {
      i++;
      continue;
    }
    const m = KEY_RE.exec(line);
    if (!m || /^[ \t]/.test(line)) {
      i++; // a line this reader does not understand at the top level
      continue;
    }
    const key = unquoteKey(m[1].trim());
    const rest = (m[2] ?? '').trim();
    i++;
    if (rest === '' || rest.startsWith('#')) {
      // a block list, a nested map or nothing
      const block: string[] = [];
      while (i < lines.length && (indented(lines[i]) || LIST_ITEM_RE.test(lines[i]))) block.push(lines[i++]);
      const filled = block.filter((l) => l.trim() && !l.trim().startsWith('#'));
      if (filled.length === 0) data[key] = null;
      else if (filled.every((l) => LIST_ITEM_RE.test(l))) data[key] = filled.map((l) => String(parseScalar(LIST_ITEM_RE.exec(l)?.[2] ?? '') ?? ''));
      else skipped.push(key);
      continue;
    }
    if (rest.startsWith('|') || rest.startsWith('>')) {
      const block: string[] = [];
      while (i < lines.length && indented(lines[i])) block.push(lines[i++]);
      while (block.length && !block[block.length - 1].trim()) block.pop();
      const indent = Math.min(...block.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length));
      const body = block.map((l) => l.slice(Number.isFinite(indent) ? indent : 0));
      data[key] = rest.startsWith('|') ? body.join('\n') : body.join(' ').replace(/\s+/g, ' ').trim();
      continue;
    }
    if (rest.startsWith('[') && withoutComment(rest).endsWith(']')) {
      data[key] = parseFlowList(withoutComment(rest));
      continue;
    }
    if (rest.startsWith('{') || rest.startsWith('&') || rest.startsWith('*') || rest.startsWith('!')) {
      skipped.push(key);
      continue;
    }
    data[key] = parseScalar(rest);
  }
  return { data, skipped };
}

/** Splits a Markdown text into its head (if any) and its body. A missing closing line means: no head, all body. */
export function splitFrontMatter(text: string): SplitFrontMatter {
  const start = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const none: SplitFrontMatter = { present: false, data: {}, skipped: [], body: text, crlf: false };
  const firstEnd = text.indexOf('\n', start);
  if (firstEnd < 0 || text.slice(start, firstEnd).replace(/\r$/, '').trimEnd() !== '---') return none;
  const crlf = text[firstEnd - 1] === '\r';
  const lines: string[] = [];
  let pos = firstEnd + 1;
  while (pos <= text.length) {
    const next = text.indexOf('\n', pos);
    const end = next < 0 ? text.length : next;
    const line = text.slice(pos, end).replace(/\r$/, '');
    if (line.trimEnd() === '---' || line.trimEnd() === '...') {
      const { data, skipped } = parseHead(lines);
      return { present: true, data, skipped, body: next < 0 ? '' : text.slice(next + 1), crlf };
    }
    lines.push(line);
    if (next < 0) break;
    pos = next + 1;
  }
  return none;
}

/** A field as one string (a list: its items joined with „, “); undefined when missing or empty. */
export function frontString(data: Readonly<Record<string, FrontValue>>, key: string): string | undefined {
  const v = data[key];
  if (v === null || v === undefined) return undefined;
  const s = Array.isArray(v) ? v.join(', ') : String(v);
  return s.trim() ? s : undefined;
}
