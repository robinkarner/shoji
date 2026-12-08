// r13-u11 (Auftrag runde13-oberflaeche Paket U11): labels per column in the core – which label an item shows („gilt in dieser
// Spalte“, requirement 4: stays stored in another column and shows again back home), the column's list, a new label (12 at
// most, the next free symbol), moving, removing (every holder loses it) and the height of a card with a label (the meta line,
// one source for the board's layout and the card) as well as the room of the symbol in a compact calendar block.

import { describe, expect, it } from 'vitest';

import {
  boundLabelOf,
  cardsLabel,
  columnLabels,
  labelAppliesIn,
  labelChoicePatch,
  labelExistsText,
  labelHolders,
  labelInColumnToast,
  labelName,
  labelPlacesKey,
  labelRemovalPatches,
  labelRemoveQuestion,
  labelRemovedToast,
  labelsCreatedToast,
  labelsFullText,
  LABELS_PER_COLUMN_MAX,
  movedLabels,
  newLabel,
  newLabels,
  nextLabelIcon,
  ownLabelIconsKey,
  ownLabels,
  PRIORITY_ICON,
  PRIORITY_LEVELS,
  priorityBlocked,
  priorityLevels,
  priorityNamesText,
  priorityPreset,
  prioritySuggested,
  shownLabelOf,
} from '../../src/core/domain/labels';
import { type Item, LABEL_ICONS, type Label } from '../../src/core/domain/types';
import { validateLabel } from '../../src/core/domain/validate';
import { computeBoardLayout } from '../../src/core/layout/boardLayout';
import { type CompactBlockMetrics, compactTextWidth, labelSignFits } from '../../src/core/layout/compactBlock';
import { cardHeight, cardHeightOtherMeta, DENSITY, type Density } from '../../src/core/layout/density';
import { compartmentDays, landHeight, type LandMeta } from '../../src/core/layout/landHeight';

const T = 1_000;

function label(id: string, columnId: string | undefined, order: number, extra: Partial<Label> = {}): Label {
  return { id, name: id.toUpperCase(), icon: 'star', ...(columnId ? { columnId } : {}), order, createdAt: T, updatedAt: T, ...extra };
}

function item(id: string, columnId: string, labelId?: string): Item {
  return { id, title: id, columnId, week: '2026-W44', sortKey: 'a0', ...(labelId ? { labelId } : {}), createdAt: T, updatedAt: T };
}

const uni = label('pruefung', 'uni', 0);
const abgabe = label('abgabe', 'uni', 1, { icon: 'flag' });
const training = label('training', 'sport', 0, { icon: 'dumbbell' });
const everywhere = label('ueberall', undefined, 0);
const map = new Map([uni, abgabe, training, everywhere].map((l) => [l.id, l] as const));

describe('labels: which label an item shows (U11 requirements 3 and 4, grobes Kriterium c)', () => {
  it('applies in its own column', () => {
    expect(shownLabelOf(map, item('a', 'uni', 'pruefung'))).toBe(uni);
    expect(labelAppliesIn(uni, 'uni')).toBe(true);
  });

  it('never in a foreign column: the item keeps it stored, shows none, and shows it again back in its column', () => {
    const moved = item('a', 'sport', 'pruefung');
    expect(shownLabelOf(map, moved)).toBeUndefined();
    expect(moved.labelId).toBe('pruefung');
    expect(shownLabelOf(map, { ...moved, columnId: 'uni' })).toBe(uni);
  });

  it('an unknown label or none shows nothing', () => {
    expect(shownLabelOf(map, item('a', 'uni', 'weg'))).toBeUndefined();
    expect(shownLabelOf(map, item('a', 'uni'))).toBeUndefined();
  });

  it('a label without a column applies everywhere (stored form for a later „überall gleich“)', () => {
    expect(shownLabelOf(map, item('a', 'sport', 'ueberall'))).toBe(everywhere);
  });

  it('the column lists its own (and the ones for every column) by order, then id; the editor only its own', () => {
    expect(columnLabels(map.values(), 'uni').map((l) => l.id)).toEqual(['pruefung', 'ueberall', 'abgabe']);
    expect(ownLabels(map.values(), 'uni').map((l) => l.id)).toEqual(['pruefung', 'abgabe']);
    expect(columnLabels(map.values(), 'privat').map((l) => l.id)).toEqual(['ueberall']);
  });
});

describe('labels: create, rename, move, remove (U11 requirement 1)', () => {
  it('a name is 1 to 24 characters, whitespace folded', () => {
    expect(labelName('  Prüfung   schriftlich ')).toBe('Prüfung schriftlich');
    expect(labelName('   ')).toBe('');
    expect(Array.from(labelName('x'.repeat(40))).length).toBe(24);
  });

  it('a new label comes at the end with the first symbol the column does not use yet, and is valid', () => {
    const l = newLabel({ id: 'n', columnId: 'uni', name: 'Referat' }, [uni, abgabe], T);
    expect(l).toMatchObject({ id: 'n', columnId: 'uni', name: 'Referat', order: 2, icon: 'heart' });
    expect(validateLabel(l!)).toEqual([]);
    expect(nextLabelIcon([])).toBe(LABEL_ICONS[0]);
  });

  it('at most 12 per column; an empty name makes none', () => {
    const full = Array.from({ length: LABELS_PER_COLUMN_MAX }, (_, i) => label(`l${i}`, 'uni', i, { icon: LABEL_ICONS[i] }));
    expect(newLabel({ id: 'n', columnId: 'uni', name: 'Noch eins' }, full, T)).toBeUndefined();
    expect(newLabel({ id: 'n', columnId: 'uni', name: ' ' }, [], T)).toBeUndefined();
    expect(LABELS_PER_COLUMN_MAX).toBe(12);
  });

  it('moving one place renumbers the list 0..n-1 and returns only the changed labels; at the edge nothing', () => {
    const a = label('a', 'uni', 0);
    const b = label('b', 'uni', 5);
    const c = label('c', 'uni', 9);
    const moved = movedLabels([a, b, c], 'c', -1, 2_000);
    expect(moved.map((l) => [l.id, l.order])).toEqual([
      ['c', 1],
      ['b', 2],
    ]);
    expect(moved.every((l) => l.updatedAt === 2_000)).toBe(true);
    expect(movedLabels([a, b, c], 'a', -1, 2_000)).toEqual([]);
    expect(movedLabels([a, b, c], 'x', 1, 2_000)).toEqual([]);
  });

  it('removing takes the label from every item that carries it (also one in another column), in one list of patches', () => {
    const items = [item('x', 'uni', 'pruefung'), item('y', 'sport', 'pruefung'), item('z', 'uni', 'abgabe')];
    const holders = labelHolders(items, 'pruefung');
    expect(holders.map((i) => i.id)).toEqual(['x', 'y']);
    expect(labelRemovalPatches(holders, 'pruefung')).toEqual([
      { itemId: 'x', before: { labelId: 'pruefung' }, after: { labelId: undefined } },
      { itemId: 'y', before: { labelId: 'pruefung' }, after: { labelId: undefined } },
    ]);
  });

  it('the question and the toast name the number of cards', () => {
    // r14-bg (E31, N237; L-78: before „3 Kasterl“, „1 Kasterl“): the item is the „Element“, one and many told apart
    expect(labelRemoveQuestion('Prüfung', 3)).toBe('Kategorie „Prüfung“ löschen? 3 Elemente verlieren sie.');
    expect(labelRemoveQuestion('Prüfung', 1)).toBe('Kategorie „Prüfung“ löschen? 1 Element verliert sie.');
    expect(labelRemovedToast('Prüfung', 3)).toBe('Kategorie „Prüfung“ gelöscht · 3 Elemente ohne Kategorie');
    expect(labelRemovedToast('Prüfung', 1)).toBe('Kategorie „Prüfung“ gelöscht · 1 Element ohne Kategorie');
    expect(labelRemovedToast('Prüfung', 0)).toBe('Kategorie „Prüfung“ gelöscht');
  });

  it('r14-bg: cardsLabel says „1 Element“ and „n Elemente“', () => {
    expect(cardsLabel(1)).toBe('1 Element');
    expect(cardsLabel(2)).toBe('2 Elemente');
    expect(cardsLabel(12)).toBe('12 Elemente');
  });

  it('choosing: a patch only when it changes something; null takes it away', () => {
    expect(labelChoicePatch(item('a', 'uni'), 'pruefung')).toEqual({ itemId: 'a', before: { labelId: undefined }, after: { labelId: 'pruefung' } });
    expect(labelChoicePatch(item('a', 'uni', 'pruefung'), 'pruefung')).toBeUndefined();
    expect(labelChoicePatch(item('a', 'uni', 'pruefung'), null)).toEqual({ itemId: 'a', before: { labelId: 'pruefung' }, after: { labelId: undefined } });
  });
});

describe('labels: the height of a card with a label (U11 requirement 3, grobes Kriterium b)', () => {
  it('the label gives an undated card its meta line – the board layout counts it from the same rule (shownLabelOf)', () => {
    const plain = item('p', 'uni');
    const labelled = item('l', 'uni', 'pruefung');
    const foreign = item('f', 'sport', 'pruefung');
    const measure = (it: Item) => ({ id: it.id, titleLines: 1, hasMeta: !!it.date || shownLabelOf(map, it) !== undefined });
    const layout = computeBoardLayout({
      viewportWidth: 1440,
      viewportHeight: 900,
      inspectorWidth: 0,
      density: 'comfortable',
      settings: { stdColumnWidth: 480, maxSubColumns: 2 },
      columns: [{ id: 'uni' }, { id: 'sport' }],
      weeks: [{ week: '2026-W44', cells: { uni: [measure(plain), measure(labelled)], sport: [measure(foreign)] } }],
    });
    const slot = (id: string) => layout.rows[0].cells.flatMap((c) => c.slots).find((s) => s.itemId === id)!;
    // the card's height with its meta line (the card's least height holds part of it for a one-line card)
    expect(slot('l').height).toBe(cardHeight(1, true, 'comfortable'));
    expect(slot('p').height).toBe(cardHeight(1, false, 'comfortable'));
    expect(slot('l').height).toBeGreaterThan(slot('p').height);
    // a label of another column adds no line (it shows nowhere there)
    expect(slot('f').height).toBe(slot('p').height);
  });

  it('a dated card has its meta line anyway: the label changes no height there', () => {
    expect(cardHeight(2, true, 'compact')).toBe(cardHeight(2, true, 'compact'));
    expect(cardHeight(2, true, 'compact') - cardHeight(2, false, 'compact')).toBe(DENSITY.compact.metaMarginTop + DENSITY.compact.metaLineHeight);
  });

  it('a compact calendar block keeps room for the symbol where it fits (not in a narrow block)', () => {
    const m: CompactBlockMetrics = {
      borderLeft: 3,
      borderRight: 1,
      padX: 6,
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
    const wide = { width: 200, clip: false };
    expect(compactTextWidth(wide, m) - compactTextWidth({ ...wide, label: true }, m)).toBe(16);
    const narrow = { width: 70, clip: false };
    expect(labelSignFits(70, m)).toBe(false);
    expect(compactTextWidth({ ...narrow, label: true }, m)).toBe(compactTextWidth(narrow, m));
  });
});

describe('labels: the landing height in another column (R13-U11-B1: the gap is the card after the drop)', () => {
  it('a card toggles exactly its meta line: from either height the other one, for 1 to 4 title lines, both densities, routine rows', () => {
    for (const d of ['compact', 'comfortable'] as Density[]) {
      for (let lines = 1; lines <= 4; lines++) {
        for (const extra of [0, 26]) {
          expect(cardHeightOtherMeta(cardHeight(lines, true, d, extra), true, d, extra), `${d} ${lines} lines +${extra}`).toBe(cardHeight(lines, false, d, extra));
          expect(cardHeightOtherMeta(cardHeight(lines, false, d, extra), false, d, extra), `${d} ${lines} lines +${extra}`).toBe(cardHeight(lines, true, d, extra));
        }
      }
    }
    // the case of the finding: a compact one-line card with its label is 48 px, without it 32 (its least height)
    expect(cardHeightOtherMeta(48, true, 'compact')).toBe(32);
    expect(cardHeightOtherMeta(32, false, 'compact')).toBe(48);
  });

  it('the bound label: one with a column; none, an unknown one or one for every column is not bound (it shows alike everywhere)', () => {
    expect(boundLabelOf(map, item('a', 'sport', 'pruefung'))).toBe(uni);
    expect(boundLabelOf(map, item('a', 'uni'))).toBeUndefined();
    expect(boundLabelOf(map, item('a', 'uni', 'weg'))).toBeUndefined();
    expect(boundLabelOf(map, item('a', 'uni', 'ueberall'))).toBeUndefined();
  });

  it('dragged into a column where its label does not show it lands with the other height; within its column, between foreign ones or back home with its own', () => {
    // an undated card whose line is its label alone (no compartments anywhere: days undefined)
    const uniLabel: LandMeta = { fixed: false, day: 0, labelColumn: 'uni' };
    // its label's column 'uni': out of it the line goes, back into it the line comes (the other height either way)
    expect(landHeight(48, 32, true, uniLabel, 'sport', undefined, 0)).toBe(32);
    expect(landHeight(32, 48, false, uniLabel, 'uni', undefined, 0)).toBe(48);
    // no change of whether it shows: its own height
    expect(landHeight(48, 32, true, uniLabel, 'uni', undefined, 0)).toBe(48);
    expect(landHeight(32, 48, false, uniLabel, 'privat', undefined, 0)).toBe(32);
    // no bound label: never another height
    expect(landHeight(48, 32, true, { fixed: true, day: 0, labelColumn: '' }, 'sport', undefined, 0)).toBe(48);
    // something else keeps the line (a date): the label's column changes nothing
    expect(landHeight(48, 32, true, { fixed: false, day: 3, labelColumn: 'uni' }, 'sport', undefined, 0)).toBe(48);
  });

  it('R13-U11-B5: a compartment of a day dates an undated card (the line comes), „Allgemein“ takes the date where a compartment has its day', () => {
    const columns = [
      { id: 'sport', slots: [{ id: 'mo', label: 'Mo', weekday: 1 as const }, { id: 'di', label: 'Di', weekday: 2 as const }], slotMode: 'weekdays' as const },
      { id: 'eigene', slots: [{ id: 'a', label: 'A' }] },
      { id: 'projekt', slots: [{ id: 'p', label: 'Plan' }, { id: 'd', label: 'Done' }], slotMode: 'stages' as const },
      { id: 'plain' },
    ];
    const days = compartmentDays(columns);
    expect(days).toEqual({ sport: [1, 2], eigene: [0] });
    const h = cardHeight(1, false, 'compact');
    const withLine = cardHeightOtherMeta(h, false, 'compact');
    expect(withLine).toBeGreaterThan(h);
    // an undated card with a label of another column (no line at the lift) into „Mo“: the date gives the line – with and without label
    const undated: LandMeta = { fixed: false, day: 0, labelColumn: 'uni' };
    expect(landHeight(h, withLine, false, undated, 'sport', days.sport, 0)).toBe(withLine);
    expect(landHeight(h, withLine, false, { ...undated, labelColumn: '' }, 'sport', days.sport, 1)).toBe(withLine);
    // into „Allgemein“ of that column, an „Eigene“ compartment, a project's stage or a plain column: still no date
    expect(landHeight(h, withLine, false, undated, 'sport', days.sport, 2)).toBe(h);
    expect(landHeight(h, withLine, false, undated, 'eigene', days.eigene, 0)).toBe(h);
    expect(landHeight(h, withLine, false, undated, 'projekt', days.projekt, 0)).toBe(h);
    expect(landHeight(h, withLine, false, undated, 'plain', days.plain, 0)).toBe(h);
    // a Tuesday card whose line is its date alone: „Allgemein“ of a column with a „Di“ compartment takes the date and the line
    const tuesday: LandMeta = { fixed: false, day: 2, labelColumn: '' };
    expect(landHeight(withLine, h, true, tuesday, 'sport', days.sport, 2)).toBe(h);
    // … a Wednesday card keeps its date there (no „Mi“ compartment), and every other target keeps it
    expect(landHeight(withLine, h, true, { ...tuesday, day: 3 }, 'sport', days.sport, 2)).toBe(withLine);
    expect(landHeight(withLine, h, true, tuesday, 'sport', days.sport, 0)).toBe(withLine);
    expect(landHeight(withLine, h, true, tuesday, 'plain', days.plain, 0)).toBe(withLine);
    // documents keep the line wherever it lands
    expect(landHeight(withLine, h, true, { ...tuesday, fixed: true }, 'sport', days.sport, 2)).toBe(withLine);
  });
});

describe('labelPlacesKey: what the board layout reads of the labels (r13-g20)', () => {
  const key = (labels: Label[]) => labelPlacesKey(labels);
  const base = [uni, abgabe, training, everywhere];

  it('a new shade, name or symbol keeps the key; the order of the map does not matter', () => {
    const changed = [{ ...uni, shade: 3, updatedAt: T + 1 }, { ...abgabe, name: 'Prüfungsabgabe', icon: 'zap' as const }, training, everywhere];
    expect(key(changed)).toBe(key(base));
    expect(key([...base].reverse())).toBe(key(base));
  });

  it('a label added, removed or moved to another column (or to every column) changes the key', () => {
    const k = key(base);
    expect(key([...base, label('neu', 'uni', 2)])).not.toBe(k);
    expect(key([uni, abgabe, training])).not.toBe(k);
    expect(key([{ ...uni, columnId: 'sport' }, abgabe, training, everywhere])).not.toBe(k);
    const unbound: Label = { ...uni };
    delete unbound.columnId;
    expect(key([unbound, abgabe, training, everywhere])).not.toBe(k);
  });

  it('equal keys mean shownLabelOf decides alike for every item', () => {
    const changed = new Map([{ ...uni, shade: 9 }, abgabe, training, everywhere].map((l) => [l.id, l] as const));
    const items = [item('a', 'uni', 'pruefung'), item('b', 'sport', 'pruefung'), item('c', 'sport', 'ueberall'), item('d', 'uni')];
    expect(items.map((i) => shownLabelOf(changed, i)?.id)).toEqual(items.map((i) => shownLabelOf(map, i)?.id));
  });
});

// r13-fk1 (FK1-E3, FK1-E4; Robin N159 V520 „als automatisierte kategorie vorschlag, prioritäten standardmäßig 3 level.“): the
// suggestion „Prioritäten“ – names, symbol and shades per number of levels, when it shows, when „Übernehmen“ is shut, and the
// labels it makes (one action: newLabels).
describe('the suggestion „Prioritäten“ (r13-fk1)', () => {
  it('2 to 5 levels, 3 by default: the names top first, one symbol, shades evenly from 9 to 2 (rounded)', () => {
    expect(PRIORITY_LEVELS).toEqual({ min: 2, max: 5, standard: 3 });
    expect(priorityPreset(3)).toEqual([
      { name: 'Hoch', icon: 'flag', shade: 9 },
      { name: 'Mittel', icon: 'flag', shade: 6 },
      { name: 'Niedrig', icon: 'flag', shade: 2 },
    ]);
    expect(priorityPreset(2).map((p) => [p.name, p.shade])).toEqual([['Hoch', 9], ['Niedrig', 2]]);
    expect(priorityPreset(4).map((p) => [p.name, p.shade])).toEqual([['Dringend', 9], ['Hoch', 7], ['Mittel', 4], ['Niedrig', 2]]);
    expect(priorityPreset(5).map((p) => [p.name, p.shade])).toEqual([['Dringend', 9], ['Hoch', 7], ['Mittel', 6], ['Niedrig', 4], ['Irgendwann', 2]]);
    expect(PRIORITY_ICON).toBe('flag');
    expect(priorityNamesText(3)).toBe('Hoch, Mittel, Niedrig');
  });

  it('every number of levels: shades within 1–10 and strictly falling, as many labels as levels', () => {
    for (let n = PRIORITY_LEVELS.min; n <= PRIORITY_LEVELS.max; n++) {
      const shades = priorityPreset(n).map((p) => p.shade);
      expect(shades).toHaveLength(n);
      for (const s of shades) expect(s >= 1 && s <= 10 && Number.isInteger(s)).toBe(true);
      for (let i = 1; i < shades.length; i++) expect(shades[i]).toBeLessThan(shades[i - 1]);
    }
  });

  it('ownLabelIconsKey: the symbols of the column’s own labels in their order (the row’s half reads only these)', () => {
    expect(ownLabelIconsKey([training, abgabe, uni], 'uni')).toBe('star|flag');
    expect(ownLabelIconsKey([training], 'uni')).toBe('');
    expect(ownLabelIconsKey([{ ...uni, shade: 9, name: 'Anders' }, abgabe], 'uni')).toBe(ownLabelIconsKey([uni, abgabe], 'uni'));
  });

  it('levels outside 2–5 are held at the ends; no number gives the standard', () => {
    expect(priorityLevels(1)).toBe(2);
    expect(priorityLevels(9)).toBe(5);
    expect(priorityLevels(3.4)).toBe(3);
    expect(priorityLevels(Number.NaN)).toBe(3);
    expect(priorityPreset(0)).toHaveLength(2);
  });

  it('shows unless a label of the column bears one of its names (any level count, case and spaces aside)', () => {
    expect(prioritySuggested([])).toBe(true);
    expect(prioritySuggested([{ name: 'Prüfung' }, { name: 'Abgabe' }])).toBe(true);
    expect(prioritySuggested([{ name: 'Hoch' }])).toBe(false);
    expect(prioritySuggested([{ name: '  niedrig ' }])).toBe(false);
    expect(prioritySuggested([{ name: 'Irgendwann' }])).toBe(false);
    expect(prioritySuggested([{ name: 'Hochsprung' }])).toBe(true);
    // 10 labels: 2 levels still fit; 11 or 12: none – no suggestion
    const named = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `K${i}` }));
    expect(prioritySuggested(named(10))).toBe(true);
    expect(prioritySuggested(named(11))).toBe(false);
    expect(prioritySuggested(named(12))).toBe(false);
  });

  it('„Übernehmen“ is shut with a reason when the free places do not reach (12 per column)', () => {
    expect(priorityBlocked(0, 3)).toBeNull();
    expect(priorityBlocked(9, 3)).toBeNull();
    expect(priorityBlocked(10, 3)).toBe('Nur noch 2 frei · Höchstens 12 Kategorien je Spalte');
    expect(priorityBlocked(10, 2)).toBeNull();
    expect(priorityBlocked(12, 2)).toBe('Höchstens 12 Kategorien je Spalte');
    expect(labelsFullText()).toBe(`Höchstens ${LABELS_PER_COLUMN_MAX} Kategorien je Spalte`);
    expect(labelsCreatedToast(3)).toBe('3 Kategorien angelegt');
    expect(labelsCreatedToast(1)).toBe('Kategorie angelegt');
  });

  it('r14-kg2 (ME16): the toasts of a category made in the calendar’s tray', () => {
    expect(labelInColumnToast('Reise', 'Projekte')).toBe('Kategorie „Reise“ in „Projekte“ angelegt');
    expect(labelExistsText('Reise')).toBe('Kategorie „Reise“ gibt es schon');
  });

  it('newLabels: behind the column’s labels in this order, with the given symbol and shade; all or none', () => {
    const own = [label('a', 'uni', 0), label('b', 'uni', 4)];
    const made = newLabels(priorityPreset(3).map((p, i) => ({ id: `p${i}`, ...p })), 'uni', own, T)!;
    expect(made.map((l) => [l.id, l.name, l.icon, l.order, l.shade, l.columnId])).toEqual([
      ['p0', 'Hoch', 'flag', 5, 9, 'uni'],
      ['p1', 'Mittel', 'flag', 6, 6, 'uni'],
      ['p2', 'Niedrig', 'flag', 7, 2, 'uni'],
    ]);
    for (const l of made) expect(validateLabel(l)).toEqual([]);
    const ten = Array.from({ length: 10 }, (_, i) => label(`l${i}`, 'uni', i));
    expect(newLabels(priorityPreset(3).map((p, i) => ({ id: `p${i}`, ...p })), 'uni', ten, T)).toBeUndefined();
    expect(newLabels(priorityPreset(2).map((p, i) => ({ id: `p${i}`, ...p })), 'uni', ten, T)).toHaveLength(2);
    expect(newLabels([], 'uni', own, T)).toBeUndefined();
    // a shade outside 1–10 is not taken: the default of the turn instead
    expect(newLabel({ id: 'x', columnId: 'uni', name: 'X', shade: 11 }, [], T)?.shade).toBe(5);
  });
});
