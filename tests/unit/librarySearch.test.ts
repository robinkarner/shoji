// r12c/p16a (Auftrag runde12-los-c, Paket 16a Anf. 2, 3, 6): the library's search, filter and list rules in the core – the
// folding rule (one-byte fast path, same result as decomposing the whole text), rank title > content, the filter „Lose“, the
// snippet around the first hit (umlauts, case), the highlighted part of a title, the row preview, the relative time, the word
// count and the question of the one deletion rule.

import { describe, expect, it } from 'vitest';

import { copyTitle, deleteDocumentPrompt } from '../../src/core/domain/documents';
import {
  effectiveQuery,
  findFolded,
  foldText,
  highlightParts,
  libraryList,
  pickerItems,
  passesFilter,
  relativeTimeLabel,
  rowPreview,
  rowSnippet,
  searchDocuments,
  SNIPPET_LEAD,
  snippetAround,
  wordCount,
} from '../../src/core/domain/documentSearch';
import type { DocumentMeta } from '../../src/core/domain/types';

/** The folding rule as 15b built it: the whole text decomposed at once (the reference). */
const foldReference = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const meta = (id: string, over: Partial<DocumentMeta> = {}): DocumentMeta => ({
  id,
  title: over.title ?? id,
  ownTitle: over.ownTitle ?? over.title ?? id,
  kind: over.kind ?? 'document',
  createdAt: 0,
  updatedAt: over.updatedAt ?? 0,
  size: 0,
  preview: over.preview ?? '',
  ...over,
});

describe('foldText (r12c/p16a: one character at a time from U+00C0 on)', () => {
  it('gives the same result as decomposing the whole text', () => {
    const samples = [
      'Übung CAFÉ Straße',
      'Ärger über Öl – „Zitat“ … ÆØÅ æøå ÿ Ÿ',
      'İstanbul ǅ ǆ ﬁ Ǆ',
      'Ελληνικά ΆΈΉ Σοφός ΣΟΦΟΣ',
      'Йод ёж Ё',
      'decomposed über é',
      '한국어 텍스트',
      'emoji 😀 and 𝐁𝐨𝐥𝐝',
      '',
    ];
    for (const s of samples) expect(foldText(s), s).toBe(foldReference(s));
  });

  it('keeps the length for precomposed Latin letters', () => {
    expect(foldText('ÄÖÜ äöü ẞ').length).toBe('ÄÖÜ äöü ẞ'.length);
    expect(foldText('Größe prüfen')).toBe('große prufen');
  });
});

describe('search rank and query (Anf. 2)', () => {
  it('title hits come before content hits, each newest first', () => {
    const metas = [meta('a', { title: 'Brot backen', updatedAt: 1 }), meta('b', { title: 'Einkauf', updatedAt: 3 }), meta('c', { title: 'Brotzeit', updatedAt: 2 })];
    const texts = new Map([
      ['b', foldText('Milch, Brot, Butter')],
      ['a', foldText('Mehl')],
    ]);
    expect(searchDocuments('brot', metas, texts)).toEqual(['c', 'a', 'b']);
  });

  it('effectiveQuery: from two characters on, trimmed', () => {
    expect(effectiveQuery('a')).toBeUndefined();
    expect(effectiveQuery('  a ')).toBeUndefined();
    expect(effectiveQuery(' ab ')).toBe('ab');
    expect(effectiveQuery('Äb')).toBe('Äb');
  });
});

describe('filter chips and list (Anf. 2)', () => {
  const index = new Map(
    [
      meta('doc-linked', { updatedAt: 5 }),
      meta('doc-free', { updatedAt: 4 }),
      meta('note-free', { kind: 'note', updatedAt: 3 }),
      meta('note-linked', { kind: 'note', updatedAt: 2 }),
      meta('note-card', { kind: 'note', updatedAt: 1 }),
    ].map((m) => [m.id, m]),
  );
  const linked = new Set(['doc-linked', 'note-linked']);
  const onCards = new Set(['note-card', 'doc-linked']);

  it('Alle, An Aufgaben, Notizen, Ohne Aufgabe – newest first', () => {
    expect(libraryList(index, { filter: 'all', linked })).toEqual(['doc-linked', 'doc-free', 'note-free', 'note-linked', 'note-card']);
    expect(libraryList(index, { filter: 'tasks', linked })).toEqual(['doc-linked', 'note-linked']);
    expect(libraryList(index, { filter: 'notes', linked })).toEqual(['note-free', 'note-linked', 'note-card']);
    expect(libraryList(index, { filter: 'unlinked', linked })).toEqual(['doc-free', 'note-free', 'note-card']);
  });

  it('Lose: notes and documents on no item and on no card', () => {
    expect(libraryList(index, { filter: 'loose', linked, onCards })).toEqual(['doc-free', 'note-free']);
    // before the pinboard (17a) no document lies on a card
    expect(libraryList(index, { filter: 'loose', linked })).toEqual(['doc-free', 'note-free', 'note-card']);
    expect(passesFilter({ id: 'x', kind: 'note' }, 'loose', new Set(), new Set(['x']))).toBe(false);
  });

  it('a search keeps its rank order through the filter', () => {
    expect(libraryList(index, { filter: 'notes', linked, searchIds: ['doc-free', 'note-card', 'note-free', 'gone'] })).toEqual(['note-card', 'note-free']);
  });
});

describe('snippetAround and highlights (Anf. 2)', () => {
  const text =
    'Was am Montag feststeht, hält. Was am Freitag noch offen ist, wandert – oder fällt weg. Die Übungen am Mittwoch sind kurz, aber regelmäßig; sie bauen über Wochen eine Gewohnheit auf.';

  it('finds a word in the middle regardless of case and umlauts and keeps the original text', () => {
    const s = snippetAround(text, 'UBUNGEN')!;
    expect(s.match).toBe('Übungen');
    expect(s.before.startsWith('…')).toBe(true);
    expect(s.after.endsWith('…')).toBe(true);
    // ± 60 characters at word boundaries: no word is cut
    expect(s.before.length - 1).toBeLessThanOrEqual(60);
    expect(s.after.length - 1).toBeLessThanOrEqual(60);
    expect(text).toContain(s.before.slice(1).trimStart());
    expect(text).toContain(s.after.slice(0, -1));
    const firstWord = s.before.slice(1).split(' ')[0];
    expect(text.split(/\s+/)).toContain(firstWord);
    const lastWord = s.after.slice(0, -1).trim().split(' ').pop()!;
    expect(text.split(/\s+/)).toContain(lastWord);
  });

  it('a query with umlauts finds the word without them and the other way round', () => {
    expect(snippetAround('Groesse und Größe', 'GRÖẞE')?.match).toBe('Größe');
    expect(snippetAround('Die Größe prüfen', 'grosse')).toBeUndefined(); // ß is not ss
    expect(snippetAround('Café am Eck', 'cafe')?.match).toBe('Café');
    expect(snippetAround('Cafe am Eck', 'café')?.match).toBe('Cafe');
  });

  it('a hit at the start or end has no „…“ there; line breaks become spaces', () => {
    expect(snippetAround('Erste Zeile\nzweite Zeile', 'erste')).toEqual({ before: '', match: 'Erste', after: ' Zeile zweite Zeile' });
    expect(snippetAround('Am Ende steht das Ziel', 'ziel')).toEqual({ before: 'Am Ende steht das ', match: 'Ziel', after: '' });
    expect(snippetAround('kein Treffer hier', 'zebra')).toBeUndefined();
  });

  it('decomposed text: the hit maps back to the original letters', () => {
    const decomposed = 'über Übung'; // „Übung“ as U + combining diaeresis
    const range = findFolded(decomposed, 'ubung')!;
    expect(decomposed.slice(range[0], range[1])).toBe('Übung');
  });

  it('a shorter lead: at most `lead` characters before the hit, still cut at word boundaries', () => {
    const s = snippetAround(text, 'freitag', 60, 16)!;
    expect(s.match).toBe('Freitag');
    expect(s.before.startsWith('…')).toBe(true);
    expect(s.before.length - 1).toBeLessThanOrEqual(16);
    expect(text).toContain(s.before.slice(1).trimStart());
    expect(text.split(/\s+/)).toContain(s.before.slice(1).trim().split(' ')[0]);
    // the context after the hit keeps its radius
    expect(s.after).toBe(snippetAround(text, 'freitag')!.after);
  });

  it('rowSnippet (P16A-B1): the hit within the first SNIPPET_LEAD + 1 characters, the title not repeated', () => {
    const plain = `Gedanken zur Wochenplanung\n${text}`;
    const derived = { title: 'Gedanken zur Wochenplanung', ownTitle: '' };
    for (const q of ['freitag', 'ÜBUNGEN', 'gewohnheit', 'montag']) {
      const s = rowSnippet(derived, plain, q)!;
      expect(s.before.length, q).toBeLessThanOrEqual(SNIPPET_LEAD + 1);
      expect(s.before + s.match + s.after, q).not.toContain('Wochenplanung');
    }
    // right after the title: no „…“ in front – the row's title line stands above
    expect(rowSnippet(derived, plain, 'montag')).toEqual(expect.objectContaining({ before: 'Was am ', match: 'Montag' }));
    // an own title repeated as the text's heading
    expect(rowSnippet({ title: 'Jahresziele', ownTitle: 'Jahresziele' }, '\nJahresziele\nZehn Kilometer laufen', 'zehn')).toEqual({ before: '', match: 'Zehn', after: ' Kilometer laufen' });
    // a hit across the title and the text: from the whole text
    expect(rowSnippet({ title: 'Plan', ownTitle: 'Plan' }, 'Plan A und B', 'plan a')).toEqual({ before: '', match: 'Plan A', after: ' und B' });
    // a title that only starts the first word is no title prefix: „Rezept“ in „Rezepte …“
    expect(rowSnippet({ title: 'Rezept', ownTitle: 'Rezept' }, 'Rezepte Linsencurry', 'linsen')).toEqual({ before: 'Rezepte ', match: 'Linsen', after: 'curry' });
    // a long first line cut in the title („…“): the excerpt goes on where the title stopped
    const long = 'x'.repeat(78);
    expect(rowSnippet({ title: `${long}…`, ownTitle: '' }, `${long}yy weiter im Text`, 'weiter')?.before).toBe('yy ');
    expect(rowSnippet(derived, plain, 'zebra')).toBeUndefined();
  });

  it('highlightParts: the title split around the first hit', () => {
    expect(highlightParts('Packliste Wandern', 'WAND')).toEqual({ before: 'Packliste ', match: 'Wand', after: 'ern' });
    expect(highlightParts('Jahresziele', 'xyz')).toBeUndefined();
  });
});

describe('row preview, relative time, words', () => {
  it('rowPreview: the stored rows without the title on one line (r12fs/fs10: rows „ · “, cells „, “)', () => {
    expect(rowPreview({ title: 'Jahresziele', ownTitle: 'Jahresziele', preview: '# Jahresziele\n☐ Zehn Kilometer\n☑ Steuer bis Juli' })).toBe('Zehn Kilometer · Steuer bis Juli');
    expect(rowPreview({ title: 'Rezept', ownTitle: 'Rezept', preview: '# Rezepte\n# Linsencurry' })).toBe('Rezepte · Linsencurry');
    expect(rowPreview({ title: 'Leseliste', ownTitle: 'Leseliste', preview: 'Titel\tStand\nStoner\toffen' })).toBe('Titel, Stand · Stoner, offen');
    expect(rowPreview({ title: 'Gedanken zur Wochenplanung', ownTitle: '', preview: 'Gedanken zur Wochenplanung\nWas am Montag feststeht' })).toBe('Was am Montag feststeht');
    expect(rowPreview({ title: 'Ohne Titel', ownTitle: '', preview: '' })).toBe('');
    const long = 'x'.repeat(79);
    expect(rowPreview({ title: `${long}…`, ownTitle: '', preview: `${long}yy weiter\nzwei` })).toBe('yy weiter · zwei');
    // an index row of the old format (one line, before the rebuild) still reads
    expect(rowPreview({ title: 'Notiz', ownTitle: 'Notiz', preview: 'Milch Brot' })).toBe('Milch Brot');
  });

  it('relativeTimeLabel: minutes, hours of the same day, yesterday, weekday, date', () => {
    const now = { date: '2026-10-22', minutes: 15 * 60 }; // Thursday
    const min = 60_000;
    expect(relativeTimeLabel(20_000, now, now)).toBe('gerade eben');
    expect(relativeTimeLabel(-5 * min, now, now)).toBe('gerade eben');
    expect(relativeTimeLabel(12 * min, now, now)).toBe('vor 12 min');
    expect(relativeTimeLabel(125 * min, { date: '2026-10-22', minutes: 13 * 60 }, now)).toBe('vor 2 h');
    expect(relativeTimeLabel(20 * 60 * min, { date: '2026-10-21', minutes: 19 * 60 }, now)).toBe('gestern');
    expect(relativeTimeLabel(3 * 1440 * min, { date: '2026-10-19', minutes: 0 }, now)).toBe('Mo');
    expect(relativeTimeLabel(16 * 1440 * min, { date: '2026-10-06', minutes: 0 }, now)).toBe('6. Okt');
    expect(relativeTimeLabel(400 * 1440 * min, { date: '2025-09-17', minutes: 0 }, now)).toBe('17. Sep 2025');
  });

  it('wordCount: words with letters or digits', () => {
    expect(wordCount('')).toBe(0);
    expect(wordCount('Ein  Satz mit\nfünf Wörtern')).toBe(5);
    expect(wordCount('- [ ] 3 Äpfel – kaufen')).toBe(3);
  });
});

describe('the one deletion rule (Anf. 3)', () => {
  it('asks only for a document on items or pinboards and names the numbers', () => {
    expect(deleteDocumentPrompt(0, 0)).toBeUndefined();
    expect(deleteDocumentPrompt(0)).toBeUndefined();
    expect(deleteDocumentPrompt(2, 1)).toBe('Hängt an 2 Aufgaben und liegt auf 1 Pinnwand – trotzdem löschen?');
    expect(deleteDocumentPrompt(1)).toBe('Hängt an 1 Aufgabe – trotzdem löschen?');
    expect(deleteDocumentPrompt(0, 3)).toBe('Liegt auf 3 Pinnwänden – trotzdem löschen?');
  });

  it('copyTitle: „(Kopie)“ within the title limit', () => {
    expect(copyTitle('Leseliste', 120)).toBe('Leseliste (Kopie)');
    const long = 'a'.repeat(200);
    const t = copyTitle(long, 120);
    expect(Array.from(t).length).toBeLessThanOrEqual(120);
    expect(t.endsWith('… (Kopie)')).toBe(true);
  });
});

describe('picker order (Anf. 4: the next four weeks first, then all)', () => {
  it('near weeks in order, then the rest by distance; a query narrows both', () => {
    const items = [
      { id: 'past1', title: 'Alt', week: '2026-W40', sortKey: 'a' },
      { id: 'now2', title: 'Heute B', week: '2026-W43', sortKey: 'b' },
      { id: 'now1', title: 'Heute A', week: '2026-W43', sortKey: 'a' },
      { id: 'w46', title: 'In drei Wochen', week: '2026-W46', sortKey: 'a' },
      { id: 'w47', title: 'In vier Wochen', week: '2026-W47', sortKey: 'a' },
      { id: 'past2', title: 'Vorwoche', week: '2026-W42', sortKey: 'a' },
    ];
    expect(pickerItems(items, '2026-W43', '')).toEqual({ near: ['now1', 'now2', 'w46'], rest: ['past2', 'past1', 'w47'] });
    expect(pickerItems(items, '2026-W43', 'HEUTE')).toEqual({ near: ['now1', 'now2'], rest: [] });
    expect(pickerItems(items, '2026-W43', 'woche')).toEqual({ near: ['w46'], rest: ['past2', 'w47'] });
  });
});
