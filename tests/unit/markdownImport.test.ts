// Markdown import in src/core (r12c/p16c requirement 1 and 3): the title from the first level-1 heading or the file name, the size
// check, what the toast says about rejected files, and the file name of an export.

import { describe, expect, it } from 'vitest';

import { DOCUMENT_SIZE } from '../../src/core/domain/documents';
import { utf8Size } from '../../src/core/domain/markdownBlocks';
import {
  firstHeading,
  IMPORT_MAX_BYTES,
  IMPORT_MAX_FILES,
  importedLabel,
  importRejectionNote,
  importResultText,
  importTitle,
  normalizeImported,
  planMarkdownImport,
  titleFromFileName,
  withMarkdownEnding,
} from '../../src/core/domain/markdownImport';
import { TITLE_MAX, validateDocument } from '../../src/core/domain/validate';

describe('title from the file name', () => {
  it('drops the folder and the .md / .markdown / .txt ending, any case', () => {
    expect(titleFromFileName('Reise-Plan.md')).toBe('Reise-Plan');
    expect(titleFromFileName('Notizen.MARKDOWN')).toBe('Notizen');
    expect(titleFromFileName('einkauf liste.txt')).toBe('einkauf liste');
    expect(titleFromFileName('ordner/unter\\ordner/Idee.md')).toBe('Idee');
    expect(titleFromFileName('archiv.tar.md')).toBe('archiv.tar');
  });

  it('keeps other endings and dots, collapses whitespace, clips at TITLE_MAX characters', () => {
    expect(titleFromFileName('daten.csv')).toBe('daten.csv');
    expect(titleFromFileName('  a   b .md')).toBe('a b');
    expect(titleFromFileName('.md')).toBe('');
    const long = titleFromFileName(`${'ä'.repeat(300)}.md`);
    expect(Array.from(long)).toHaveLength(TITLE_MAX);
    expect(long.endsWith('…')).toBe(true);
  });
});

describe('first level-1 heading', () => {
  it('takes the first # heading, as plain text, without a closing # run', () => {
    expect(firstHeading('Vorspann\n\n# Meine **Reise** nach `Rom` #\n\n# Zweite')).toBe('Meine Reise nach Rom');
    expect(firstHeading('# [Link](https://x.y) Titel')).toBe('Link Titel');
    expect(firstHeading('   # eingerückt')).toBe('eingerückt');
  });

  it('is only a level-1 heading: ## and #tag are no title; C# keeps its hash', () => {
    expect(firstHeading('## Unterpunkt\n#tag\nText')).toBeUndefined();
    expect(firstHeading('# C#')).toBe('C#');
    expect(firstHeading('#')).toBeUndefined();
    expect(firstHeading('# \n# Danach')).toBe('Danach');
  });

  it('reads a one-line setext heading, but not one over a list, a quote or a paragraph of several lines', () => {
    expect(firstHeading('Titel\n=====\n\nText')).toBe('Titel');
    expect(firstHeading('Text\nTitel\n=====')).toBeUndefined();
    expect(firstHeading('- Punkt\n=====')).toBeUndefined();
    expect(firstHeading('> Zitat\n===')).toBeUndefined();
    expect(firstHeading('Absatz\n\nTitel\n===')).toBe('Titel');
  });

  it('skips code fences (an open fence runs to the end) and YAML front matter', () => {
    expect(firstHeading('```sh\n# kein Titel\n```\n# Echter')).toBe('Echter');
    expect(firstHeading('~~~\n# nur Code')).toBeUndefined();
    expect(firstHeading('---\ntitle: x\n# Kommentar im YAML\n---\n# Titel')).toBe('Titel');
    expect(firstHeading('---\n# Kommentar\n...\n# Titel')).toBe('Titel');
    // no closing line: not front matter, the rule is a rule
    expect(firstHeading('---\n# Titel')).toBe('Titel');
  });

  it('finds the heading anywhere in the text, with CRLF line breaks too', () => {
    expect(firstHeading('a\r\nb\r\n# Spät\r\n')).toBe('Spät');
  });

  it('P16C-B2: single emphasis and strike-through go too – not inside a word, not round a blank', () => {
    expect(firstHeading('# Echte H1 *kursiv*')).toBe('Echte H1 kursiv');
    expect(firstHeading('# _Notiz_ zu ~~alt~~ neu')).toBe('Notiz zu alt neu');
    expect(firstHeading('# **fett** und *kursiv* und *noch eins*')).toBe('fett und kursiv und noch eins');
    expect(firstHeading('Über *Rom*\n===')).toBe('Über Rom');
    // snake_case and a product of numbers stay as they are
    expect(firstHeading('# snake_case_name bleibt')).toBe('snake_case_name bleibt');
    expect(firstHeading('# 2 * 3 * 4')).toBe('2 * 3 * 4');
    expect(firstHeading('# Grüße_aus_Wien')).toBe('Grüße_aus_Wien');
  });
});

describe('importTitle', () => {
  it('heading wins over the file name; no heading → file name; neither → empty (the library shows the first line)', () => {
    expect(importTitle('notizen.md', '# Echter Titel\ntext')).toBe('Echter Titel');
    expect(importTitle('notizen.md', 'nur Text')).toBe('notizen');
    expect(importTitle('.md', 'nur Text')).toBe('');
  });
});

describe('planMarkdownImport', () => {
  it('two files make two documents in the order picked, text normalized (BOM, CRLF)', () => {
    const plan = planMarkdownImport([
      { name: 'eins.md', text: '﻿# Eins\r\nZeile\r\n' },
      { name: 'zwei.txt', text: 'ohne Überschrift\rZeile 2' },
    ]);
    expect(plan.rejected).toEqual([]);
    expect(plan.documents).toEqual([
      { title: 'Eins', markdown: '# Eins\nZeile\n' },
      { title: 'zwei', markdown: 'ohne Überschrift\nZeile 2' },
    ]);
  });

  it('a file over 200 kB is rejected by its bytes (not read: empty text, real size), exactly 200 kB passes', () => {
    const plan = planMarkdownImport([
      { name: 'riesig.md', text: '', bytes: DOCUMENT_SIZE + 1 },
      { name: 'gerade.md', text: 'x'.repeat(DOCUMENT_SIZE) },
      { name: 'zu-gross.md', text: 'ä'.repeat(DOCUMENT_SIZE / 2 + 1) },
    ]);
    expect(plan.rejected).toEqual([
      { name: 'riesig.md', reason: 'size' },
      { name: 'zu-gross.md', reason: 'size' },
    ]);
    expect(plan.documents.map((d) => d.title)).toEqual(['gerade']);
    // what is taken passes the store's own check
    for (const d of plan.documents) expect(validateDocument({ kind: 'document', markdown: d.markdown })).toEqual([]);
  });

  it('P16C-B1: a file whose text is over 200 kB in UTF-8 is rejected by its name although the file is smaller – the others go in', () => {
    // a Windows-1252 file of 199 000 bytes, 3000 of them „ä“ (one byte there, two in UTF-8)
    const latin = { name: 'alt-windows.txt', text: `${'ä'.repeat(3000)}${'x'.repeat(196_000)}`, bytes: 199_000 };
    const plan = planMarkdownImport([{ name: 'klein.md', text: 'ein Satz' }, latin]);
    expect(plan.rejected).toEqual([{ name: 'alt-windows.txt', reason: 'size' }]);
    expect(plan.documents.map((d) => d.title)).toEqual(['klein']);
    for (const d of plan.documents) expect(validateDocument({ kind: 'document', markdown: d.markdown })).toEqual([]);
  });

  it('a file with NUL bytes is no text file', () => {
    const plan = planMarkdownImport([{ name: 'bild.md', text: 'PNG\u0000\u0000data' }, { name: 'ok.md', text: 'gut' }]);
    expect(plan.rejected).toEqual([{ name: 'bild.md', reason: 'binary' }]);
    expect(plan.documents).toHaveLength(1);
  });

  it('an empty file is a document with the title of its file name', () => {
    expect(planMarkdownImport([{ name: 'leer.md', text: '' }]).documents).toEqual([{ title: 'leer', markdown: '' }]);
  });

  it('one import takes at most IMPORT_MAX_FILES files and IMPORT_MAX_BYTES bytes; the rest is named', () => {
    const many = Array.from({ length: IMPORT_MAX_FILES + 3 }, (_, i) => ({ name: `n${i}.md`, text: 'x' }));
    const plan = planMarkdownImport(many);
    expect(plan.documents).toHaveLength(IMPORT_MAX_FILES);
    expect(plan.rejected).toEqual([2, 1, 0].map((k) => ({ name: `n${IMPORT_MAX_FILES + 2 - k}.md`, reason: 'limit' })));
    const big = Array.from({ length: IMPORT_MAX_BYTES / DOCUMENT_SIZE + 1 }, (_, i) => ({ name: `g${i}.md`, text: 'y'.repeat(DOCUMENT_SIZE) }));
    const bytes = planMarkdownImport(big);
    expect(bytes.documents).toHaveLength(IMPORT_MAX_BYTES / DOCUMENT_SIZE);
    expect(bytes.rejected).toEqual([{ name: `g${IMPORT_MAX_BYTES / DOCUMENT_SIZE}.md`, reason: 'limit' }]);
    // a file is measured as bytes, not characters
    expect(utf8Size('ä')).toBe(2);
  });
});

describe('texts for the toast', () => {
  it('importedLabel counts', () => {
    expect(importedLabel(1)).toBe('1 Dokument importiert');
    expect(importedLabel(2)).toBe('2 Dokumente importiert');
  });

  it('one rejected file is named, several are counted, reasons are joined', () => {
    expect(importRejectionNote([{ name: 'groß.md', reason: 'size' }])).toBe('„groß.md“ ist zu groß (höchstens 200 kB)');
    expect(importRejectionNote([{ name: 'a.md', reason: 'size' }, { name: 'b.md', reason: 'size' }])).toBe('2 Dateien sind zu groß (höchstens 200 kB)');
    expect(importRejectionNote([{ name: 'x.pdf', reason: 'binary' }])).toBe('„x.pdf“ ist keine Textdatei');
    expect(
      importRejectionNote([
        { name: 'a.md', reason: 'size' },
        { name: 'b.png', reason: 'binary' },
        { name: 'c.png', reason: 'binary' },
        { name: 'd.md', reason: 'limit' },
      ]),
    ).toBe('„a.md“ ist zu groß (höchstens 200 kB) · 2 Dateien sind keine Textdateien · 1 Datei nicht importiert (höchstens 100 Dateien und 5 MB auf einmal)');
    expect(importRejectionNote([])).toBe('');
  });

  it('a long file name is cut', () => {
    const note = importRejectionNote([{ name: `${'a'.repeat(100)}.md`, reason: 'size' }]);
    expect(note.startsWith(`„${'a'.repeat(39)}…“`)).toBe(true);
  });

  it('the result: label, then what was left out; with nothing imported only the reason', () => {
    expect(importResultText(2, '')).toBe('2 Dokumente importiert');
    expect(importResultText(1, '„x.md“ ist zu groß (höchstens 200 kB)')).toBe('1 Dokument importiert · „x.md“ ist zu groß (höchstens 200 kB)');
    expect(importResultText(0, '„x.md“ ist zu groß (höchstens 200 kB)')).toBe('Nichts importiert: „x.md“ ist zu groß (höchstens 200 kB)');
  });
});

describe('normalizeImported and the export name', () => {
  it('drops one BOM and turns CRLF and CR into LF', () => {
    expect(normalizeImported('﻿a\r\nb\rc\n')).toBe('a\nb\nc\n');
    expect(normalizeImported('schon\nfertig')).toBe('schon\nfertig');
  });

  it('withMarkdownEnding adds .md once', () => {
    expect(withMarkdownEnding('Reiseplan')).toBe('Reiseplan.md');
    expect(withMarkdownEnding('readme.md')).toBe('readme.md');
    expect(withMarkdownEnding('Notizen.MARKDOWN')).toBe('Notizen.MARKDOWN');
    expect(withMarkdownEnding('v1.2')).toBe('v1.2.md');
  });
});
