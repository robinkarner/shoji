// Document core in src/core (r12c/p15b requirements 1–4): plain text and blocks of Markdown (markdownBlocks.ts), the display
// title and the library row (documents.ts), how an undo section row of a document is applied, the links per item, the search
// with its folding rule (documentSearch.ts) and the invariants of a document (validate.ts).

import { describe, expect, it } from 'vitest';

import { DOCUMENT_SIZE, displayTitle, documentEditOutcome, documentFromMeta, documentLinkKey, groupLinks, linksOfDocument, metaOf, nextLinkSort, snapshotOfMeta, UNTITLED, withLinks, withoutDocumentLinks, withoutItemLinks } from '../../src/core/domain/documents';
import { foldText, searchDocuments } from '../../src/core/domain/documentSearch';
import { fallbackBlocks, inlinePlain, plainInline, plainTextOf, previewLines, utf8Size } from '../../src/core/domain/markdownBlocks';
import { PREVIEW_CHARS } from '../../src/core/domain/markdownPreview';
import type { Document, DocumentMeta, DocumentSnapshot, ItemDocument, SectionEdit } from '../../src/core/domain/types';
import { validateDocument } from '../../src/core/domain/validate';
import { linkId } from '../../src/core/sync/schema';

const doc = (over: Partial<Document> = {}): Document => ({ id: 'd', title: '', markdown: '', createdAt: 1, updatedAt: 2, ...over });

describe('markdownBlocks: plain text, preview lines, UTF-8 size', () => {
  it('plainTextOf drops block and inline markers, keeps code lines, drops fences and rules', () => {
    const md = [
      '# Überschrift **fett**',
      '> Zitat mit [Link](https://x.y)',
      '- [ ] Aufgabe _wichtig_',
      '1. erster ~~alt~~',
      '---',
      '| A | B |',
      '| --- | :-: |',
      '| 1 | 2 |',
      '```js',
      'const x = **y**;',
      '```',
      'Text mit \\*Stern\\* und `code`',
    ].join('\r\n');
    expect(plainTextOf(md).split('\n')).toEqual(['Überschrift fett', 'Zitat mit Link', 'Aufgabe wichtig', 'erster alt', 'A  B', '1  2', 'const x = **y**;', 'Text mit *Stern* und code']);
    expect(plainTextOf('')).toBe('');
    // an open fence runs to the end; single stars inside words or with spaces stay (5 * 3 * 2)
    expect(plainTextOf('```\n# kein Titel')).toBe('# kein Titel');
    expect(plainTextOf('5 * 3 * 2')).toBe('5 * 3 * 2');
  });

  it('previewLines gives the first non-empty plain lines (the preview rows: markdownPreview.test.ts)', () => {
    expect(previewLines('\n\n# Eins\n\n- zwei\ndrei', 2)).toEqual(['Eins', 'zwei']);
    expect(previewLines('x', 0)).toEqual([]);
    expect(inlinePlain('  [a](b) `c` **d** \\*e\\*  ')).toBe('a c d *e*');
  });

  it('utf8Size counts UTF-8 bytes: ASCII 1, umlauts 2, euro 3, emoji 4, a lone surrogate 3', () => {
    expect(utf8Size('')).toBe(0);
    expect(utf8Size('abc')).toBe(3);
    expect(utf8Size('äöüß')).toBe(8);
    expect(utf8Size('€')).toBe(3);
    expect(utf8Size('🏃')).toBe(4);
    expect(utf8Size('\ud83c')).toBe(3);
    expect(utf8Size('\ud83cx')).toBe(4);
    expect(utf8Size('x'.repeat(DOCUMENT_SIZE))).toBe(DOCUMENT_SIZE);
  });

  it('the reader fallback moved into the core unchanged: blocks and inline markers', () => {
    expect(plainInline('- **a** `b` [c](d)')).toBe('• a b c');
    const blocks = fallbackBlocks('# Titel\nText\n- [x] erledigt\n```\ncode\n```');
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'text', 'task', 'code']);
  });
});

describe('documents: display title, library row, links', () => {
  it('displayTitle: own title, else the first plain line (Markdown removed, umlauts kept), cut at 80 characters, else „Ohne Titel“', () => {
    expect(displayTitle(doc({ title: '  Eigener  ', markdown: '# anders' }))).toBe('Eigener');
    expect(displayTitle(doc({ markdown: '\n\n## **Größe** & `Übung`\nmehr' }))).toBe('Größe & Übung');
    expect(displayTitle(doc({ markdown: '- [ ] Äpfel kaufen' }))).toBe('Äpfel kaufen');
    expect(displayTitle(doc({ markdown: '---\n```\n```\n' }))).toBe(UNTITLED);
    expect(displayTitle(doc())).toBe('Ohne Titel');
    const long = 'ä'.repeat(100);
    const cut = displayTitle(doc({ markdown: long }));
    expect(Array.from(cut)).toHaveLength(80);
    expect(cut.endsWith('…')).toBe(true);
    expect(displayTitle(doc({ markdown: '🏃'.repeat(80) }))).toBe('🏃'.repeat(80)); // 80 code points fit
  });

  it('metaOf: display title, own title, kind (absent = document), colour, size and preview; documentFromMeta rebuilds the document', () => {
    const note = doc({ id: 'n', markdown: '# Einkauf\n- Äpfel', kind: 'note', colorKey: 'green' });
    const meta = metaOf(note);
    // the preview as rows with marks (r12fs/fs10, META_FORMAT 2)
    expect(meta).toEqual({ id: 'n', title: 'Einkauf', ownTitle: '', kind: 'note', colorKey: 'green', createdAt: 1, updatedAt: 2, size: 18, preview: '# Einkauf\n• Äpfel' });
    expect(metaOf(doc({ markdown: 'x' }))).toMatchObject({ kind: 'document', preview: 'x' });
    expect('colorKey' in metaOf(doc())).toBe(false);
    expect(metaOf(doc({ markdown: Array.from({ length: 9 }, () => 'a'.repeat(100)).join('\n\n') })).preview.length).toBeLessThanOrEqual(PREVIEW_CHARS);
    expect(documentFromMeta(meta, 'neu', 9)).toEqual({ id: 'n', title: '', markdown: 'neu', kind: 'note', colorKey: 'green', createdAt: 1, updatedAt: 9 });
    expect(snapshotOfMeta(meta)).toEqual({ id: 'n', title: '', kind: 'note', colorKey: 'green', createdAt: 1, updatedAt: 2 });
  });

  it('documentLinkKey is the sync record id of a link', () => {
    expect(documentLinkKey({ itemId: 'i', documentId: 'd' })).toBe(linkId('i', 'd'));
  });

  it('links per item: grouped in order, changed per item (other lists keep their identity), removed per item or document', () => {
    const l = (itemId: string, documentId: string, sort: number): ItemDocument => ({ itemId, documentId, sort });
    const map = groupLinks([l('a', 'd2', 1), l('a', 'd1', 0), l('b', 'd1', 0)]);
    expect(map.get('a')?.map((x) => x.documentId)).toEqual(['d1', 'd2']);
    expect(nextLinkSort(map.get('a')!)).toBe(2);
    expect(nextLinkSort([])).toBe(0);
    const next = withLinks(map, [l('a', 'd3', 5), l('a', 'd1', 9)], [{ itemId: 'a', documentId: 'd2' }]);
    expect(next.get('a')?.map((x) => [x.documentId, x.sort])).toEqual([
      ['d3', 5],
      ['d1', 9],
    ]);
    expect(next.get('b')).toBe(map.get('b'));
    expect(withLinks(map, [], [])).toBe(map);
    expect(withLinks(map, [], [{ itemId: 'b', documentId: 'd1' }]).has('b')).toBe(false);
    expect(linksOfDocument(map, 'd1').map((x) => x.itemId).sort()).toEqual(['a', 'b']);
    const noD1 = withoutDocumentLinks(map, ['d1']);
    expect([...noD1.keys()]).toEqual(['a']);
    expect(noD1.get('a')?.map((x) => x.documentId)).toEqual(['d2']);
    expect(withoutItemLinks(map, ['x'])).toBe(map);
    expect([...withoutItemLinks(map, ['a']).keys()]).toEqual(['b']);
  });
});

describe('documents: applying an undo section row (documentEditOutcome)', () => {
  const ctx = { at: 50, ownRevision: false, conflictLabel: 'dieses Gerät, 2026-10-09 12:00' };
  const full = doc({ id: 'd', title: 'T', markdown: 'Text', kind: 'document', updatedAt: 10 });
  const created: SectionEdit<DocumentSnapshot> = { id: 'd', before: null, after: full };

  it('created / removed: undo removes, redo brings the whole row back as it was; a vanished document stays vanished', () => {
    expect(documentEditOutcome(full, created, 'undo', ctx)).toEqual({ remove: true });
    expect(documentEditOutcome(undefined, created, 'undo', ctx)).toEqual({});
    expect(documentEditOutcome(undefined, created, 'redo', ctx)).toEqual({ put: full });
    const removed: SectionEdit<DocumentSnapshot> = { id: 'd', before: full, after: null };
    expect(documentEditOutcome(undefined, removed, 'undo', ctx)).toEqual({ put: full });
    expect(documentEditOutcome(full, removed, 'redo', ctx)).toEqual({ remove: true });
  });

  it('a field edit sets only the fields that differ between before and after; a later rename survives the undo of a recolour', () => {
    const before = { id: 'd', title: 'T', kind: 'note' as const, colorKey: 'blue' as const, createdAt: 1, updatedAt: 10 };
    const recolour: SectionEdit<DocumentSnapshot> = { id: 'd', before, after: { ...before, colorKey: 'red', updatedAt: 11 } };
    const current = { ...full, kind: 'note' as const, title: 'Später umbenannt', colorKey: 'red' as const, updatedAt: 20 };
    expect(documentEditOutcome(current, recolour, 'undo', ctx)).toEqual({ put: { ...current, colorKey: 'blue', updatedAt: 50 } });
    // removing a colour: the field goes
    const uncolour: SectionEdit<DocumentSnapshot> = { id: 'd', before, after: { ...before, colorKey: undefined } };
    expect(documentEditOutcome({ ...current, colorKey: 'blue' }, uncolour, 'redo', ctx).put).not.toHaveProperty('colorKey');
    // nothing to change (the current document already has the target) or removed meanwhile: nothing written
    expect(documentEditOutcome({ ...current, colorKey: 'blue' }, recolour, 'undo', ctx)).toEqual({});
    expect(documentEditOutcome(undefined, recolour, 'undo', ctx)).toEqual({});
  });

  it('a text edit: the target text when the stored text is the source text or of this session, else a conflict copy below the stored text', () => {
    const text: SectionEdit<DocumentSnapshot> = { id: 'd', before: { ...full, markdown: 'alt' }, after: { ...full, markdown: 'neu', updatedAt: 11 } };
    expect(documentEditOutcome({ ...full, markdown: 'neu' }, text, 'undo', ctx)).toEqual({ put: { ...full, markdown: 'alt', updatedAt: 50 } });
    const synced = { ...full, markdown: 'vom Abgleich' };
    const out = documentEditOutcome(synced, text, 'undo', ctx);
    expect(out.conflict).toBe(true);
    expect(out.put?.markdown.startsWith('vom Abgleich')).toBe(true);
    expect(out.put?.markdown).toContain('**Konfliktkopie** – dieses Gerät, 2026-10-09 12:00');
    expect(out.put?.markdown.endsWith('alt\n')).toBe(true);
    expect(documentEditOutcome(synced, text, 'undo', { ...ctx, ownRevision: true })).toEqual({ put: { ...full, markdown: 'alt', updatedAt: 50 } });
  });
});

describe('documentSearch: folding rule and search over index and plain text', () => {
  const meta = (id: string, title: string, updatedAt: number): DocumentMeta => ({ id, title, ownTitle: title, kind: 'document', createdAt: 1, updatedAt, size: 0, preview: '' });

  it('foldText: lower case without diacritics, length-preserving for Latin letters', () => {
    expect(foldText('Übung CAFÉ Straße')).toBe('ubung cafe straße');
    expect(foldText('ÄÖÜ äöü').length).toBe('ÄÖÜ äöü'.length);
  });

  it('title hits first, then text hits, each newest first; without plain text titles only; an empty query finds nothing', () => {
    const metas = [meta('a', 'Einkauf', 1), meta('b', 'Notizen', 5), meta('c', 'Übungsplan', 3), meta('d', 'Liste', 9)];
    const texts = new Map([
      ['b', foldText('Äpfel und Birnen kaufen')],
      ['d', foldText('nichts')],
      ['a', foldText('Brot')],
    ]);
    expect(searchDocuments('kauf', metas, texts)).toEqual(['a', 'b']);
    expect(searchDocuments('  ÜBUNG ', metas, texts)).toEqual(['c']);
    expect(searchDocuments('apfel', metas, texts)).toEqual(['b']);
    expect(searchDocuments('apfel', metas)).toEqual([]);
    expect(searchDocuments('i', metas, texts)).toEqual(['d', 'b', 'a']); // three titles with an i, newest first
    expect(searchDocuments('   ', metas, texts)).toEqual([]);
  });
});

describe('validateDocument', () => {
  it('kind and colour must be known; the size counts UTF-8 bytes up to 200 kB (the size check can be left out: import, sync)', () => {
    expect(validateDocument({ markdown: 'x' })).toEqual([]);
    expect(validateDocument({ markdown: 'x', kind: 'note', colorKey: 'olive' })).toEqual([]);
    expect(validateDocument({ markdown: 'x', kind: 'zettel' as never }).map((e) => e.code)).toEqual(['DOCUMENT_KIND']);
    expect(validateDocument({ markdown: 'x', colorKey: 'amber' as never }).map((e) => e.code)).toEqual(['DOCUMENT_COLOR']);
    expect(validateDocument({ markdown: 'a'.repeat(DOCUMENT_SIZE) })).toEqual([]);
    const big = validateDocument({ markdown: 'ä'.repeat(DOCUMENT_SIZE / 2 + 1) });
    expect(big).toEqual([{ code: 'DOCUMENT_SIZE', message: 'Dokument zu groß (höchstens 200 kB)' }]);
    expect(validateDocument({ markdown: 'ä'.repeat(DOCUMENT_SIZE) }, { size: false })).toEqual([]);
  });
});
