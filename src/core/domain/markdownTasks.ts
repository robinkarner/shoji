// Checklisten im Markdown: Aufzählen und Umschalten des n-ten Task-Items.
// Der Renderer liefert nur den Tap (index, checked); der Text wird hier umgeschrieben.
// Überspringt Code-Fences, versteht verschachtelte Listen, erhält CRLF. Plan §5.2.
// Dazu Zeilen-Helfer für das Umschalten Lesen ↔ Schreiben im Dokument (Plan §6.6).
// R13-G16-B3: a task is a line the reader reads as a list item (listRole, markdownLists.ts – the rule of the preview rows too);
// a lazy line, code or an ordered list after a paragraph not from 1 only looks like one, so ticking never hits such a line.

import { listRole, newListState } from './markdownLists';

export interface TaskItem {
  index: number; // laufende Nummer über das ganze Dokument (0-basiert)
  line: number; // Zeilennummer (0-basiert)
  checked: boolean;
  text: string;
  indent: string;
}

const TASK_RE = /^(\s*(?:[-*+]|\d+[.)])\s+)\[([ xX])\](\s.*|)$/;
const FENCE_RE = /^\s*(```|~~~)/;

function splitLines(md: string): { lines: string[]; eol: string } {
  const eol = md.includes('\r\n') ? '\r\n' : '\n';
  return { lines: md.split(/\r?\n/), eol };
}

/** The checklist items in the reader's order: only lines it reads as a list item (listRole, which also skips code fences). */
export function listTaskItems(md: string): TaskItem[] {
  const { lines } = splitLines(md);
  const items: TaskItem[] = [];
  const lists = newListState();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (listRole(lists, line, i).kind !== 'item') continue;
    const m = TASK_RE.exec(line);
    if (!m) continue;
    items.push({
      index: items.length,
      line: i,
      checked: m[2] !== ' ',
      text: m[3].trim(),
      indent: m[1].slice(0, m[1].length - m[1].trimStart().length),
    });
  }
  return items;
}

/** Setzt das n-te Task-Item auf checked/unchecked; unbekannter Index lässt den Text unverändert. */
export function toggleTaskItem(md: string, index: number, checked: boolean): string {
  const { lines, eol } = splitLines(md);
  const items = listTaskItems(md);
  const target = items[index];
  if (!target) return md;
  // listTaskItems hat genau diese Zeile (gleiche Zeilenteilung) mit TASK_RE erkannt — der Treffer ist sicher.
  const m = TASK_RE.exec(lines[target.line]) as RegExpExecArray;
  lines[target.line] = `${m[1]}[${checked ? 'x' : ' '}]${m[3]}`;
  return lines.join(eol);
}

export function countTasks(md: string): { done: number; total: number } {
  const items = listTaskItems(md);
  return { done: items.filter((t) => t.checked).length, total: items.length };
}

// ——— Zeilen und Absätze (Plan §6.6 „Umschalten ohne Scroll-Verlust, Cursor-Zeile ↔ Absatz“) ———
// Zeilenende ist „\n“; ein „\r“ davor (CRLF) gehört zur Zeile, Offsets zählen es also mit – sie bleiben Offsets im Originaltext.

/** Ganzzahl im Bereich [min, max]; NaN zählt als min, Bruchteile werden abgeschnitten. */
function clampIndex(n: number, min: number, max: number): number {
  return Number.isNaN(n) ? min : Math.max(min, Math.min(max, Math.trunc(n)));
}

/** Anzahl der Zeilen: Zeilenumbrüche + 1 – ein leerer Text hat eine (leere) Zeile, ein abschließender Umbruch öffnet eine weitere. */
export function lineCount(md: string): number {
  let n = 1;
  for (let i = 0; i < md.length; i++) if (md.charCodeAt(i) === 10) n++;
  return n;
}

/** Zeile (0-basiert), in der der Offset steht; der Offset wird auf [0, Textlänge] geklemmt. Direkt hinter „\n“ = nächste Zeile. */
export function lineAtOffset(md: string, offset: number): number {
  return lineCount(md.slice(0, clampIndex(offset, 0, md.length))) - 1;
}

/**
 * Offset des Absatzanfangs zur Zeile (0-basiert, geklemmt): zurück bis hinter die letzte Leerzeile davor (nur Leerraum, auch
 * „\r“). Leerzeilen gehören zum Absatz darüber – auch mehrere in Folge, der Renderer zeigt sie wie eine; vor dem ersten
 * Absatz gehören sie zum Textanfang. Dort steht nach dem Umschalten Lesen → Schreiben der Cursor.
 */
export function paragraphStartOffset(md: string, line: number): number {
  const lines = md.split('\n');
  let l = clampIndex(line, 0, lines.length - 1);
  const blank = (i: number) => lines[i].trim() === '';
  if (blank(l)) while (l > 0 && blank(l - 1)) l--; // Leerzeilen-Folge: zu ihrer ersten Leerzeile
  while (l > 0 && !blank(l - 1)) l--;
  let offset = 0;
  for (let i = 0; i < l; i++) offset += lines[i].length + 1;
  return offset;
}

// ——— Konfliktkopie (Plan §8.2, Konzept §14 „nie stillschweigend“) ———

/** Fence-Zeichen eines am Textende noch offenen Code-Blocks, sonst ''. Fence-Zeilen wie im Leser (listRole, markdownLists.ts). */
function openFenceAtEnd(lines: readonly string[]): string {
  let marker = '';
  for (const line of lines) {
    const fence = FENCE_RE.exec(line);
    if (!fence) continue;
    if (!marker) marker = fence[1];
    else if (fence[1] === marker) marker = '';
  }
  return marker;
}

/**
 * Entwurf als Konfliktkopie unter das Dokument hängen: Linie, fette Zeile „Konfliktkopie – <label>“, dann `copy`. Ein am Ende
 * offener Code-Block wird vorher geschlossen (sonst stünde die Kopie darin); Leerraum am Ende beider Texte fällt weg.
 * Zeilenenden folgen dem Dokument (CRLF bleibt CRLF). Ein leeres Dokument bekommt nur den Block.
 */
export function appendConflictCopy(markdown: string, copy: string, label: string): string {
  const { lines, eol } = splitLines(markdown);
  const fence = openFenceAtEnd(lines);
  const head = markdown.replace(/\s+$/, '');
  const body = copy.replace(/\s+$/, '').split(/\r?\n/).join(eol);
  const block = ['---', '', `**Konfliktkopie** – ${label}`, '', body].join(eol) + eol;
  if (!head) return block;
  return `${head}${fence ? `${eol}${fence}` : ''}${eol}${eol}${block}`;
}
