// Preview rows of a document (r12fs/fs10 requirement 1; cases of the analysis vorschau-pinnwand.md (a) §5): recognition, the
// budgets, the stored form there and back, the one-line form, the rows without the title, the line budget of a card.

import { describe, expect, it } from 'vitest';

import { displayTitle, metaOf } from '../../src/core/domain/documents';
import {
  decodePreview,
  encodePreview,
  fitPreviewRows,
  META_FORMAT,
  PREVIEW_CHARS,
  PREVIEW_ROW_CHARS,
  PREVIEW_ROWS,
  previewBody,
  previewLineBudget,
  previewOneLine,
  previewPlainText,
  previewRowCount,
  type PreviewRow,
  previewRowsOf,
  withoutTitleLine,
  rowPlain,
} from '../../src/core/domain/markdownPreview';
import { listTaskItems } from '../../src/core/domain/markdownTasks';
import type { Document } from '../../src/core/domain/types';

const SEED = {
  jahresziele: '# Jahresziele\n\n- [ ] Zehn Kilometer unter einer Stunde\n- [x] Steuer bis Juli\n- [ ] Zwei Bücher je Monat\n\n## Warum\n\nEin Ziel je Bereich, nicht mehr.',
  leseliste: '# Leseliste\n\n| Titel | Stand |\n| --- | --- |\n| Der Zauberberg | begonnen |\n| Stoner | offen |\n| Middlemarch | offen |',
  packliste: '# Packliste Wandern\n\n- [ ] Regenjacke\n- [ ] Erste Hilfe\n- [ ] Wasser 1,5 l\n- [ ] Karte offline\n- [ ] Stirnlampe',
  fahrrad: '- [ ] Fahrrad zur Werkstatt\n- [ ] Reifen prüfen',
};

/** A document's index row as metaOf writes it. */
const metaFor = (markdown: string, title = ''): ReturnType<typeof metaOf> =>
  metaOf({ id: 'd', title, markdown, kind: 'document', createdAt: 1, updatedAt: 1 } satisfies Document);

const marks = (rows: readonly PreviewRow[]) => rows.map((r) => [r.mark, r.text, r.depth]);

describe('previewRowsOf: rows with marks', () => {
  it('checkboxes open and done, bullets, numbers with their label, headings', () => {
    expect(marks(previewRowsOf(SEED.jahresziele))).toEqual([
      ['heading', 'Jahresziele', 0],
      ['open', 'Zehn Kilometer unter einer Stunde', 0],
      ['done', 'Steuer bis Juli', 0],
      ['open', 'Zwei Bücher je Monat', 0],
      ['heading', 'Warum', 0],
      ['text', 'Ein Ziel je Bereich, nicht mehr.', 0],
    ]);
    const rows = previewRowsOf('- Milch\n* Brot\n+ Kaffee\n1. Erstens\n2) Zweitens\n10. Zehntens');
    expect(marks(rows)).toEqual([
      ['bullet', 'Milch', 0],
      ['bullet', 'Brot', 0],
      ['bullet', 'Kaffee', 0],
      ['number', 'Erstens', 0],
      ['number', 'Zweitens', 0],
      ['number', 'Zehntens', 0],
    ]);
    expect(rows.slice(3).map((r) => r.label)).toEqual(['1.', '2)', '10.']);
    // the checkbox rule of listTaskItems: numbered checkboxes too, an x in either case
    expect(marks(previewRowsOf('1. [X] fertig\n- [ ]   offen'))).toEqual([
      ['done', 'fertig', 0],
      ['open', 'offen', 0],
    ]);
  });

  it('depth from the indentation against the list levels (2 or 4 spaces, a tab), at most 2; text ends the list', () => {
    expect(marks(previewRowsOf('- a\n  - b\n    - c\n      - d\n  - e\n- f'))).toEqual([
      ['bullet', 'a', 0],
      ['bullet', 'b', 1],
      ['bullet', 'c', 2],
      ['bullet', 'd', 2],
      ['bullet', 'e', 1],
      ['bullet', 'f', 0],
    ]);
    expect(marks(previewRowsOf('- [ ] a\n    - [x] b\n\tc'))).toEqual([
      ['open', 'a', 0],
      ['done', 'b', 1],
      ['text', 'c', 0],
    ]);
    expect(previewRowsOf('Absatz\n  - a')[1].depth).toBe(0);
  });

  it('r13-g16 requirement 3: the depth md4c reads – a sub-item reaches its parent’s content column (numbers, 4 and 2 spaces)', () => {
    // Tab since G16: 4 spaces under any marker – nested
    expect(marks(previewRowsOf('1. a\n    1. b\n        1. c\n2. d'))).toEqual([
      ['number', 'a', 0],
      ['number', 'b', 1],
      ['number', 'c', 2],
      ['number', 'd', 0],
    ]);
    // the old Tab's 2 spaces under „1. “ do not reach its content (column 3): the reader shows a sibling, so does the preview
    expect(marks(previewRowsOf('1. a\n  2. b\n- c\n  - d'))).toEqual([
      ['number', 'a', 0],
      ['number', 'b', 0],
      ['bullet', 'c', 0],
      ['bullet', 'd', 1],
    ]);
    // R13-G16-B3: „    - [ ] c“ under „  2. b“ (content column 5) is a lazy line of „b“ in the reader – text, no box; „d“ is the box
    const lazy = '1. a\n  2. b\n    - [ ] c\n- [ ] d';
    expect(marks(previewRowsOf(lazy)).map(([mark]) => mark)).toEqual(['number', 'number', 'text', 'open']);
    expect(listTaskItems(lazy).map((t) => t.text)).toEqual(['d']);
    // mixed: 2-space and 4-space levels, a task under a number, a blank line inside the list, a paragraph ends it
    expect(marks(previewRowsOf('- a\n  - b\n\n    - [ ] c\n10. x\n    - y\n\nText\n    - z'))).toEqual([
      ['bullet', 'a', 0],
      ['bullet', 'b', 1],
      ['open', 'c', 2],
      ['number', 'x', 0],
      ['bullet', 'y', 1],
      ['text', 'Text', 0],
      ['text', '- z', 0],
    ]);
    // an ordered list starts after a paragraph only from 1 (CommonMark): „2. b“ is text of the paragraph
    expect(marks(previewRowsOf('Absatz\n2. b'))).toEqual([
      ['text', 'Absatz', 0],
      ['text', '2. b', 0],
    ]);
  });

  it('a table: header row and body rows with their cells, the delimiter row dropped, escaped pipes stay', () => {
    const rows = previewRowsOf(SEED.leseliste);
    expect(rows.map((r) => [r.mark, r.cells ?? r.text])).toEqual([
      ['heading', 'Leseliste'],
      ['table', ['Titel', 'Stand']],
      ['table', ['Der Zauberberg', 'begonnen']],
      ['table', ['Stoner', 'offen']],
      ['table', ['Middlemarch', 'offen']],
    ]);
    expect(rows[2].text).toBe('Der Zauberberg · begonnen');
    expect(previewRowsOf('| **a** \\| b | | c |')[0].cells).toEqual(['a | b', 'c']);
  });

  it('quotes and paragraphs as text, code lines as text without fences, escapes and inline marks gone, empty lines dropped', () => {
    expect(marks(previewRowsOf('> Zitat **fett**\n> - im Zitat\n\n\n```js\nconst a = 1;\n\n```\nnach `code` und [Link](x) und \\*Stern\\* ~~weg~~'))).toEqual([
      ['text', 'Zitat fett', 0],
      ['text', 'im Zitat', 0],
      ['text', 'const a = 1;', 0],
      ['text', 'nach code und Link und *Stern* weg', 0],
    ]);
    // rules dropped, a Setext underline makes the line above a heading
    expect(marks(previewRowsOf('Titel\n=====\nText\n\n---\n\n***\nZwei\n---'))).toEqual([
      ['heading', 'Titel', 0],
      ['text', 'Text', 0],
      ['heading', 'Zwei', 0],
    ]);
    expect(previewRowsOf('')).toEqual([]);
    expect(previewRowsOf('\n\n- [ ]\n#nohead')).toEqual([{ mark: 'text', text: '#nohead', depth: 0 }]);
    expect(previewRowsOf('a\r\nb')).toEqual([
      { mark: 'text', text: 'a', depth: 0 },
      { mark: 'text', text: 'b', depth: 0 },
    ]);
  });

  it('budgets: at most 8 rows, 120 characters a row (cut with „…“), 240 characters stored in all', () => {
    const many = Array.from({ length: 20 }, (_, i) => `- Punkt ${i}`).join('\n');
    expect(previewRowsOf(many)).toHaveLength(PREVIEW_ROWS);
    const long = previewRowsOf('x'.repeat(500))[0].text;
    expect(Array.from(long)).toHaveLength(PREVIEW_ROW_CHARS);
    expect(long.endsWith('…')).toBe(true);
    // long paragraphs: the third is cut to what is left of the 240
    const paras = Array.from({ length: 5 }, (_, i) => `${String(i).repeat(100)}`).join('\n\n');
    const rows = previewRowsOf(paras);
    const stored = encodePreview(rows);
    expect(stored.length).toBeLessThanOrEqual(PREVIEW_CHARS);
    expect(rows).toHaveLength(3);
    expect(rows[2].text.endsWith('…')).toBe(true);
    // table cells cut too, the stored form stays within the budget
    const wide = previewRowsOf(`| ${'a'.repeat(90)} | ${'b'.repeat(90)} |`)[0];
    expect(wide.cells).toEqual(['a'.repeat(90), `${'b'.repeat(26)}…`]);
    // a 200-kB text: only its start is read (the walk stops at the budget)
    expect(previewRowsOf(`${'- x\n'.repeat(50_000)}`)).toHaveLength(PREVIEW_ROWS);
    // never a split surrogate pair
    expect(previewRowsOf('😀'.repeat(200))[0].text).toBe(`${'😀'.repeat(119)}…`);
  });
});

describe('stored form: encodePreview / decodePreview', () => {
  it('prefixes, tabs between cells and two spaces a level – there and back', () => {
    const fahrrad = previewRowsOf(SEED.fahrrad);
    expect(encodePreview(fahrrad)).toBe('☐ Fahrrad zur Werkstatt\n☐ Reifen prüfen');
    // r13-g16: „    - [x] c“ under „  1. b“ (content column 5) is b's sibling in the reader – depth 1, not 2
    const mixed = previewRowsOf('# Titel\n- a\n  1. b\n       - [x] c\n| x | y |\n| einzeln |\nText');
    const stored = encodePreview(mixed);
    expect(stored).toBe('# Titel\n• a\n  1. b\n    ☑ c\nx\ty\neinzeln\t\nText');
    expect(decodePreview(stored)).toEqual(mixed);
    expect(decodePreview(encodePreview(previewRowsOf(SEED.leseliste)))).toEqual(previewRowsOf(SEED.leseliste));
  });

  it('a text row that would read as a mark keeps its text (escaped with a backslash)', () => {
    const rows: PreviewRow[] = ['# kein Titel', '• kein Punkt', '1. Januar', '☐ kein Kästchen', '☑ auch nicht', '\\ Pfad'].map((text) => ({ mark: 'text', text, depth: 0 }));
    const stored = encodePreview(rows);
    expect(stored.split('\n').every((l) => l.startsWith('\\'))).toBe(true);
    expect(decodePreview(stored)).toEqual(rows);
    // from Markdown: an escaped hash and a code line
    const fromMd = previewRowsOf('\\# kein Titel\n```\n# Kommentar\n```');
    expect(decodePreview(encodePreview(fromMd))).toEqual(fromMd);
    expect(marks(fromMd)).toEqual([
      ['text', '# kein Titel', 0],
      ['text', '# Kommentar', 0],
    ]);
  });

  it('an old one-line preview (format 1) reads as one text row; empty reads as none; META_FORMAT is 2', () => {
    expect(decodePreview('Fahrrad zur Werkstatt Reifen prüfen')).toEqual([{ mark: 'text', text: 'Fahrrad zur Werkstatt Reifen prüfen', depth: 0 }]);
    expect(decodePreview('')).toEqual([]);
    expect(META_FORMAT).toBe(2);
    expect(previewRowCount('')).toBe(0);
    expect(previewRowCount('a\nb\nc')).toBe(3);
  });
});

describe('one line, without the title, plain lines', () => {
  it('previewOneLine: rows by „ · “, cells by „, “ (the seed examples word for word)', () => {
    expect(previewOneLine(previewBody(metaFor(SEED.packliste, 'Packliste Wandern')))).toBe('Regenjacke · Erste Hilfe · Wasser 1,5 l · Karte offline · Stirnlampe');
    expect(previewOneLine(previewBody(metaFor(SEED.leseliste, 'Leseliste')))).toBe('Titel, Stand · Der Zauberberg, begonnen · Stoner, offen · Middlemarch, offen');
    expect(previewOneLine(previewBody(metaFor(SEED.jahresziele, 'Jahresziele')))).toBe('Zehn Kilometer unter einer Stunde · Steuer bis Juli · Zwei Bücher je Monat · Warum · Ein Ziel je Bereich, nicht mehr.');
    expect(previewOneLine([])).toBe('');
  });

  it('previewBody: own title, derived title, a title cut with „…“, and „Rezept“ never takes „Rezepte“', () => {
    // own title that the text repeats as its heading
    expect(previewBody(metaFor(SEED.packliste, 'Packliste Wandern'))[0]).toEqual({ mark: 'open', text: 'Regenjacke', depth: 0 });
    // derived title (the first line)
    const gedanken = metaFor('Gedanken zur Wochenplanung\n\nWas am Montag feststeht, hält.');
    expect(gedanken.title).toBe('Gedanken zur Wochenplanung');
    expect(marks(previewBody(gedanken))).toEqual([['text', 'Was am Montag feststeht, hält.', 0]]);
    // a long first line: the title is cut, the body goes on where it stopped
    const long = `${'Wort '.repeat(30).trim()} Ende`;
    const cut = metaFor(`${long}\nZweite Zeile`);
    expect(cut.title.endsWith('…')).toBe(true);
    const body = previewBody(cut);
    expect(`${cut.title.slice(0, -1)} ${body[0].text}`.replace(/\s+/g, ' ')).toBe(Array.from(long).slice(0, PREVIEW_ROW_CHARS - 1).join('').trimEnd() + '…');
    expect(body[1].text).toBe('Zweite Zeile');
    // only the whole title
    expect(previewBody(metaFor('# Rezepte\n\nLinsen', 'Rezept'))[0]).toEqual({ mark: 'heading', text: 'Rezepte', depth: 0 });
    // an own title ending in „…“ is not a cut title
    expect(previewBody(metaFor('Plan… weiter\nx', 'Plan…'))[0].text).toBe('Plan… weiter');
    // a note: its title is its first line; the card shows all rows (decodePreview), the library row the rest
    const note = metaFor(SEED.fahrrad);
    expect(note.title).toBe(displayTitle({ title: '', markdown: SEED.fahrrad }));
    expect(marks(previewBody(note))).toEqual([['open', 'Reifen prüfen', 0]]);
    expect(previewBody({ title: 'Ohne Titel', ownTitle: '', preview: '' })).toEqual([]);
  });

  it('previewBody compares title and first row as one line: runs of spaces and tabs never show the title twice', () => {
    expect(marks(previewBody(metaFor('# Hallo   Welt\n\nText')))).toEqual([['text', 'Text', 0]]);
    expect(marks(previewBody(metaFor('Erste\tZeile  mit Tab\nZweite')))).toEqual([['text', 'Zweite', 0]]);
    expect(marks(previewBody(metaFor('# Plan\n\nRest', 'Plan  ')))).toEqual([['text', 'Rest', 0]]);
    // a cut derived title with a run of spaces: the body still goes on where the title stopped
    const long = `Anfang   ${'Wort '.repeat(30).trim()}`;
    const body = previewBody(metaFor(`${long}\nZweite`));
    expect(body[0].text.startsWith('Wort')).toBe(true);
    expect(body[body.length - 1].text).toBe('Zweite');
  });

  it('plain lines without marks (copy, estimate): a table row as plainTextOf writes it', () => {
    const rows = previewRowsOf(`${SEED.fahrrad}\n| a | b |`);
    expect(previewPlainText(rows)).toBe('Fahrrad zur Werkstatt\nReifen prüfen\na  b');
    expect(rowPlain(rows[2])).toBe('a  b');
  });
});

describe('a card\'s lines', () => {
  it('fitPreviewRows: a list row one line, a paragraph as many as it needs, all within the budget', () => {
    const rows = previewRowsOf(SEED.jahresziele);
    expect(fitPreviewRows(rows, 3, 40).map((f) => [f.row.text, f.lines])).toEqual([
      ['Jahresziele', 1],
      ['Zehn Kilometer unter einer Stunde', 1],
      ['Steuer bis Juli', 1],
    ]);
    const para = previewRowsOf(`${'Satz '.repeat(24)}\n- danach`);
    expect(fitPreviewRows(para, 3, 30).map((f) => f.lines)).toEqual([3]);
    expect(fitPreviewRows(para, 8, 30).map((f) => f.lines)).toEqual([4, 1]);
    // no width: one character a line – the paragraph takes every line
    expect(fitPreviewRows(para, 8, 0).map((f) => f.lines)).toEqual([8]);
    expect(fitPreviewRows([], 8, 30)).toEqual([]);
  });

  it('previewLineBudget: what fits the frame below the head, 3 to 8 lines', () => {
    expect(previewLineBudget(96, 22, 20)).toBe(3);
    expect(previewLineBudget(142, 22, 20)).toBe(6);
    expect(previewLineBudget(400, 22, 20)).toBe(8);
    expect(previewLineBudget(Number.NaN, 22, 20)).toBe(3);
    expect(previewLineBudget(100, 22, 0)).toBe(3);
  });
});

describe('withoutTitleLine: the full card shows the title once (W19, FS-E14)', () => {
  /** The card's call: the index row's display title and own title (metaOf). */
  const cardText = (markdown: string, own = '') => withoutTitleLine(markdown, metaFor(markdown, own));

  it('a heading or a first line that reads as the title goes – own or derived title, runs of spaces and tabs as one', () => {
    expect(cardText(SEED.jahresziele, 'Jahresziele')).toBe('\n- [ ] Zehn Kilometer unter einer Stunde\n- [x] Steuer bis Juli\n- [ ] Zwei Bücher je Monat\n\n## Warum\n\nEin Ziel je Bereich, nicht mehr.');
    expect(cardText(SEED.jahresziele)).toBe(cardText(SEED.jahresziele, 'Jahresziele'));
    expect(cardText('Gedanken zur Wochenplanung\n\nWas am Montag feststeht.')).toBe('\nWas am Montag feststeht.');
    expect(withoutTitleLine('# Hallo   **Welt**\nText', { title: 'Hallo Welt', ownTitle: 'Hallo Welt' })).toBe('Text');
    // FS10-PINNWAND-B1: the display title keeps runs of spaces and tabs, the line is compared flat
    expect(withoutTitleLine('#\tHallo Welt\nText', { title: 'Hallo\t  Welt', ownTitle: 'Hallo\t  Welt' })).toBe('Text');
    expect(cardText('## Jahresziele ##\r\n\r\nText', 'Jahresziele')).toBe('\r\nText');
    // a Setext heading: the line and its underline
    expect(withoutTitleLine('Plan\n====\nRest', { title: 'Plan', ownTitle: '' })).toBe('Rest');
  });

  it('a derived title cut with „…“: its line goes on where the title stopped – as previewBody, its marks kept', () => {
    const long = 'Was am Montag feststeht, hält. Was am Freitag noch offen ist, wandert – oder fällt weg, ohne schlechtes Gewissen.';
    const meta = metaFor(`${long}\n\nZweiter Absatz.`);
    expect(meta.title.endsWith('…')).toBe(true);
    const rest = withoutTitleLine(`${long}\n\nZweiter Absatz.`, meta);
    expect(rest).toBe(`${previewBody(meta)[0].text}\n\nZweiter Absatz.`);
    expect(rest.startsWith('Was am Montag')).toBe(false);
    expect(rest).toBe('llt weg, ohne schlechtes Gewissen.\n\nZweiter Absatz.');
    // a heading keeps its marks; inline marks before the cut („**Montag**“, a link) are read through
    const heading = '# Was am **Montag** feststeht, hält. Was am [Freitag](x) noch offen ist, wandert – oder fällt weg, ohne Gewissen.\nText';
    const hm = metaFor(heading);
    expect(hm.title).toBe('Was am Montag feststeht, hält. Was am Freitag noch offen ist, wandert – oder fä…');
    expect(withoutTitleLine(heading, hm)).toBe('# llt weg, ohne Gewissen.\nText');
    expect(previewBody(hm)[0]).toMatchObject({ mark: 'heading', text: 'llt weg, ohne Gewissen.' });
  });

  it('NACHTRAG-FS-B1: a cut right before a block mark leaves the rest paragraph text (escaped), as previewBody keeps a text row', () => {
    // 79 characters: the derived title (80) is this plus „…“, the line goes on after one space
    const prefix = 'Plan '.repeat(16).trimEnd();
    const rest = (after: string, below = '\nText') => {
      const markdown = `${prefix} ${after}${below}`;
      const meta = metaFor(markdown);
      expect(meta.title).toBe(`${prefix}…`);
      return withoutTitleLine(markdown, meta);
    };
    // each block mark: its first character (a number: its delimiter) gets a CommonMark escape
    expect(rest('- Milch')).toBe('\\- Milch\nText');
    expect(rest('* Brot')).toBe('\\* Brot\nText');
    expect(rest('+ Kaffee')).toBe('\\+ Kaffee\nText');
    expect(rest('24. Mai')).toBe('24\\. Mai\nText');
    expect(rest('3) Punkt')).toBe('3\\) Punkt\nText');
    expect(rest('# Kopf')).toBe('\\# Kopf\nText');
    expect(rest('###### Kopf')).toBe('\\###### Kopf\nText');
    expect(rest('> Zitat')).toBe('\\> Zitat\nText');
    expect(rest('```js')).toBe('\\```js\nText');
    expect(rest('~~~')).toBe('\\~~~\nText');
    expect(rest('---')).toBe('\\---\nText');
    expect(rest('___')).toBe('\\___\nText');
    expect(rest('<div>')).toBe('\\<div>\nText');
    expect(rest('[a]: https://example.org')).toBe('\\[a]: https://example.org\nText');
    // a task: the reader's task indexes stay those of the text (the rest is no task, the next one keeps index 0)
    const task = `${prefix} - [ ] Aufgabe\n- [ ] Echte Aufgabe`;
    const shown = withoutTitleLine(task, metaFor(task));
    expect(shown).toBe('\\- [ ] Aufgabe\n- [ ] Echte Aufgabe');
    expect(listTaskItems(shown).map((t) => [t.index, t.text])).toEqual([[0, 'Echte Aufgabe']]);
    expect(previewBody(metaFor(task))[0]).toEqual({ mark: 'text', text: '- [ ] Aufgabe', depth: 0 });
    // no block mark: unchanged (no space after the mark, more than nine digits, a link, an autolink, a hashtag)
    expect(rest('-Wort')).toBe('-Wort\nText');
    expect(rest('#hashtag')).toBe('#hashtag\nText');
    expect(rest('1234567890. Zahl')).toBe('1234567890. Zahl\nText');
    expect(rest('--- weiter')).toBe('--- weiter\nText');
    expect(rest('[Link](https://example.org) weiter')).toBe('[Link](https://example.org) weiter\nText');
    expect(rest('<https://example.org> weiter')).toBe('<https://example.org> weiter\nText');
    // a heading's rest stays heading text; a Setext underline stays below the escaped rest
    expect(rest('- Milch', '\n====')).toBe('\\- Milch\n====');
    const atx = `# ${prefix} - Milch\nText`;
    expect(withoutTitleLine(atx, metaFor(atx))).toBe('# - Milch\nText');
  });

  it('anything else stays: another title, a list item or task (its index), a quote, an empty title, an own title with „…“, a cut inside a mark', () => {
    expect(withoutTitleLine('# Rezepte\n\nLinsen', { title: 'Rezept', ownTitle: 'Rezept' })).toBe('# Rezepte\n\nLinsen');
    expect(cardText(SEED.fahrrad)).toBe(SEED.fahrrad);
    expect(cardText('1. Erstens\n2. Zweitens')).toBe('1. Erstens\n2. Zweitens');
    expect(cardText('> Zitat\nText')).toBe('> Zitat\nText');
    expect(withoutTitleLine('Text', { title: '', ownTitle: '' })).toBe('Text');
    expect(withoutTitleLine('', { title: 'Titel', ownTitle: 'Titel' })).toBe('');
    // an own title that ends with „…“ is the user's: the text's first line stays whole
    expect(withoutTitleLine('Ideen für den Sommer und noch mehr\nText', { title: 'Ideen…', ownTitle: 'Ideen…' })).toBe('Ideen für den Sommer und noch mehr\nText');
    // the cut falls inside **…**: no source prefix reads as the title – the text stays whole
    const marked = `Kurz vorweg: ${'a'.repeat(60)} **wichtig und noch viel mehr Text danach** Ende.`;
    expect(withoutTitleLine(marked, metaFor(marked))).toBe(marked);
  });
});
