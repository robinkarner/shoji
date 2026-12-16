// r13-g31 (Auftrag runde13-gestaltung Paket G31, requirements 1 and 3): the one rule for a card's meta line (core/layout/metaLine)
// – the board's layout, the card's landing, the lift and the view read it –, the cases G21 („seit Mo“ rewords the line, never makes
// it) and G19 (a label's shade never changes a height), the short note's helpers (core/domain/shortNote: shown note, tooltip,
// when a changed item still looks the same to its card) and the room of the note's sign in a compact calendar block.

import { describe, expect, it } from 'vitest';

import { LABEL_SHADES, labelShades, shownLabelOf, shownShadeOf } from '../../src/core/domain/labels';
import { metaLabel } from '../../src/core/domain/placement';
import { todaySince } from '../../src/core/domain/slots';
import { hasShortNote, NOTE_PREVIEW_MAX, notePreview, sameCardItem, shownNote } from '../../src/core/domain/shortNote';
import type { Item, Label } from '../../src/core/domain/types';
import { type CompactBlockMetrics, compactTextWidth, labelSignFits, quietSignFits } from '../../src/core/layout/compactBlock';
import { cardHeight, cardHeightOtherMeta } from '../../src/core/layout/density';
import { landHeight, type LandMeta } from '../../src/core/layout/landHeight';
import { type CarriedMeta, hasMetaLine, keepsMetaLine, type MetaLineFacts } from '../../src/core/layout/metaLine';

const T = 1_000;
const NONE: MetaLineFacts = { dated: false, docs: false, routine: false, label: false, note: false };

function item(id: string, extra: Partial<Item> = {}): Item {
  return { id, title: id, columnId: 'uni', week: '2026-W45', sortKey: 'a0', createdAt: T, updatedAt: T, ...extra };
}

/** The facts as the board's layout reads them from an item (Board measures: date, label where it shows, note). */
function factsOf(it: Item, labels: ReadonlyMap<string, Label>, carried: Partial<CarriedMeta> = {}): MetaLineFacts {
  return { ...NONE, dated: !!it.date, label: shownLabelOf(labels, it) !== undefined, note: hasShortNote(it), ...carried };
}

describe('hasMetaLine – one rule for the meta line (G31 requirement 1)', () => {
  it('nothing to show: no line', () => {
    expect(hasMetaLine(NONE)).toBe(false);
  });

  it('each fact alone makes the line: date, documents, a routine’s signs, a shown label, a short note', () => {
    for (const k of ['dated', 'docs', 'routine', 'label', 'note'] as const) expect(hasMetaLine({ ...NONE, [k]: true }), k).toBe(true);
  });

  it('G31-E1: an undated card with a note has the line – one line (meta) higher than without, like the paperclip', () => {
    const plain = item('a');
    const noted = item('a', { note: 'Unterlagen mitnehmen' });
    expect(hasMetaLine(factsOf(plain, new Map()))).toBe(false);
    expect(hasMetaLine(factsOf(noted, new Map()))).toBe(true);
    expect(cardHeight(1, hasMetaLine(factsOf(noted, new Map())), 'compact') - cardHeight(1, hasMetaLine(factsOf(plain, new Map())), 'compact')).toBe(16);
    // the same card with documents instead: the same height (one line for the note's sign and the paperclip)
    expect(cardHeight(1, hasMetaLine({ ...NONE, docs: true }), 'compact')).toBe(cardHeight(1, hasMetaLine(factsOf(noted, new Map())), 'compact'));
  });

  it('G31-E1: a dated card with a note keeps its height (the sign joins the line it has)', () => {
    const dated = item('a', { date: '2026-11-04' });
    const both = item('a', { date: '2026-11-04', note: 'x' });
    expect(cardHeight(2, hasMetaLine(factsOf(both, new Map())), 'comfortable')).toBe(cardHeight(2, hasMetaLine(factsOf(dated, new Map())), 'comfortable'));
  });

  it('G21 („seit Mo“): rewording the date of an open task from an earlier day never makes or removes the line – its date does', () => {
    // an open task of Monday seen in „Heute“ on Wednesday shows „seit Mo“ (G21-E2) instead of „Mo“ (r13-g21: todaySince instead of
    // the placeholder of R13-G31-B2); the facts carry no text
    const monday = item('a', { date: '2026-11-02' });
    expect(metaLabel(monday, [])).toBe('Mo');
    const since = todaySince(monday, '2026-11-04');
    expect(since).toBe(1);
    expect(metaLabel(monday, [], false, since)).toBe('seit Mo');
    // a done one or an appointment of Monday keeps „Mo“ (it stands in „Allgemein“)
    expect(todaySince({ ...monday, doneAt: T }, '2026-11-04')).toBeUndefined();
    expect(todaySince({ ...monday, kind: 'event' }, '2026-11-04')).toBeUndefined();
    const facts = factsOf(monday, new Map());
    expect(facts.dated).toBe(true);
    expect(hasMetaLine(facts)).toBe(true);
    // the same card in „Allgemein“ or another column (its day „Mo“) and in „Heute“ („seit Mo“): one height
    expect(cardHeight(1, hasMetaLine(facts), 'compact')).toBe(cardHeight(1, hasMetaLine({ ...NONE, dated: true }), 'compact'));
    // an undated card never gets „seit …“ (todaySince needs a date): no line from it
    expect(hasMetaLine(factsOf(item('b'), new Map()))).toBe(false);
  });

  it('G19 (the shade of a label): a label shows or not – its tone never changes the line or the height', () => {
    // r13-g19 (R13-G31-B2): the real field Label.shade (G17), absent = the default of G19 – every shade, one height
    const plain: Label = { id: 'l', name: 'Prüfung', icon: 'star', columnId: 'uni', order: 0, createdAt: T, updatedAt: T };
    const it = item('a', { labelId: 'l' });
    const a = factsOf(it, new Map([['l', plain]]));
    for (const shade of LABEL_SHADES) {
      const shaded: Label = { ...plain, shade };
      const labels = new Map([['l', shaded]]);
      expect(shownShadeOf(labels, it, labelShades(labels.values())), `shade ${shade}`).toBe(shade);
      const b = factsOf(it, labels);
      expect(b).toEqual(a);
      expect(cardHeight(1, hasMetaLine(b), 'compact')).toBe(cardHeight(1, hasMetaLine(a), 'compact'));
    }
  });

  it('keepsMetaLine: documents, a routine’s signs and a note travel with the card; date and label are the landing’s to decide', () => {
    expect(keepsMetaLine({ docs: false, routine: false, note: false })).toBe(false);
    expect(keepsMetaLine({ docs: true, routine: false, note: false })).toBe(true);
    expect(keepsMetaLine({ docs: false, routine: true, note: false })).toBe(true);
    expect(keepsMetaLine({ docs: false, routine: false, note: true })).toBe(true);
  });

  it('the landing (R13-U11-B1 with a note): a card whose label is bound to its column keeps the line in another column with a note, loses it without', () => {
    const h = cardHeight(1, true, 'compact');
    const other = cardHeightOtherMeta(h, true, 'compact');
    const labelOnly: LandMeta = { fixed: keepsMetaLine({ docs: false, routine: false, note: false }), day: 0, labelColumn: 'uni' };
    const labelAndNote: LandMeta = { ...labelOnly, fixed: keepsMetaLine({ docs: false, routine: false, note: true }) };
    expect(landHeight(h, other, true, labelOnly, 'sport', undefined, 0)).toBe(other);
    expect(landHeight(h, other, true, labelAndNote, 'sport', undefined, 0)).toBe(h);
  });
});

describe('shortNote – the note a card shows (G31-E1, E2, E4)', () => {
  it('shown note: the item’s own; white space alone is no note', () => {
    expect(shownNote(item('a'))).toBe('');
    expect(shownNote(item('a', { note: 'Hallo' }))).toBe('Hallo');
    expect(hasShortNote(item('a'))).toBe(false);
    expect(hasShortNote(item('a', { note: '' }))).toBe(false);
    expect(hasShortNote(item('a', { note: '  \n ' }))).toBe(false);
    expect(hasShortNote(item('a', { note: 'x' }))).toBe(true);
  });

  it('the tooltip: the note whole up to 200 characters, longer ones cut with „…“ (code points: an emoji is one)', () => {
    expect(NOTE_PREVIEW_MAX).toBe(200);
    expect(notePreview('  kurz  ')).toBe('kurz');
    const exact = 'a'.repeat(200);
    expect(notePreview(exact)).toBe(exact);
    expect(notePreview(`${exact}b`)).toBe(`${exact}…`);
    const emoji = '😀'.repeat(201);
    expect(Array.from(notePreview(emoji))).toHaveLength(201);
    expect(notePreview(emoji).endsWith('😀…')).toBe(true);
    // no blank before the „…“
    expect(notePreview(`${'a'.repeat(199)} b`)).toBe(`${'a'.repeat(199)}…`);
  });

  it('sameCardItem: only the note’s text (and the stamp) changed while the note stays – the card does not render (G31-E4)', () => {
    const a = item('a', { note: 'Ein' });
    expect(sameCardItem(a, a)).toBe(true);
    expect(sameCardItem(a, { ...a, note: 'Einkaufen', updatedAt: T + 5 })).toBe(true);
    expect(sameCardItem(item('b'), { ...item('b'), note: '   ', updatedAt: T + 5 })).toBe(true);
    expect(sameCardItem(item('b'), { ...item('b'), updatedAt: T + 5 })).toBe(true);
  });

  it('sameCardItem: the note comes or goes, or anything else changes – the card renders (counter cases)', () => {
    const a = item('a');
    expect(sameCardItem(a, { ...a, note: 'neu' })).toBe(false);
    expect(sameCardItem({ ...a, note: 'weg' }, { ...a, note: undefined })).toBe(false);
    expect(sameCardItem(a, { ...a, title: 'anders' })).toBe(false);
    expect(sameCardItem(a, { ...a, doneAt: T })).toBe(false);
    expect(sameCardItem({ ...a, date: '2026-11-04' }, a)).toBe(false);
    expect(sameCardItem(a, { ...a, labelId: 'l', note: 'x' })).toBe(false);
  });
});

describe('the note’s sign in a compact calendar block (G31-E3: the label’s place rule)', () => {
  const m: CompactBlockMetrics = {
    borderLeft: 3,
    borderRight: 1,
    padX: 8,
    padXNarrow: 3,
    narrowBelow: 84,
    checkboxReserve: 22,
    checkboxMinWidth: 60,
    clipReserve: 16,
    oneLineH: 26,
    titleLine: 16,
    timeLine: 16,
    maxLines: 6,
    minWrapWidth: 60,
  };

  it('a wide block reserves the sign’s room (16 px) – beside the label’s and the paperclip’s, each its own', () => {
    const wide = { width: 200, clip: false };
    expect(compactTextWidth(wide, m) - compactTextWidth({ ...wide, note: true }, m)).toBe(16);
    expect(compactTextWidth(wide, m) - compactTextWidth({ ...wide, note: true, label: true }, m)).toBe(32);
    expect(compactTextWidth(wide, m) - compactTextWidth({ ...wide, note: true, label: true, clip: true, repeat: true }, m)).toBe(64);
  });

  it('a narrow block (under 84 px, side by side) shows no sign and reserves nothing – the same rule as the label’s', () => {
    const narrow = { width: 70, clip: false };
    expect(quietSignFits(70, m)).toBe(false);
    expect(quietSignFits(84, m)).toBe(true);
    expect(labelSignFits(70, m)).toBe(quietSignFits(70, m));
    expect(compactTextWidth({ ...narrow, note: true }, m)).toBe(compactTextWidth(narrow, m));
    // at the threshold the sign stands and takes its room
    expect(compactTextWidth({ width: 84, clip: false }, m) - compactTextWidth({ width: 84, clip: false, note: true }, m)).toBe(16);
  });
});
