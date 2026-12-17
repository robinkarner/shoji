// What could not be saved, in words (r14-wn3, RV-W34-3; src/core/store/unsavedNames.ts): the lines under „Nicht gespeichert“ in
// the message after another tab lifted the database – an element by its title, named parts by their name, the rest by its kind,
// deleted records as deleted, the order by kind, each record once, at most UNSAVED_NAMES_MAX lines; since the Nachbesserung
// (R14-WN3-B2) with what changed where the held write's base tells it.

import { describe, expect, it } from 'vitest';

import type { Canvas, Column, Item, Label, Recurrence, TimeRange } from '../../src/core/domain/types';
import type { HeldRecord } from '../../src/core/store/heldWrites';
import { itemChanges, UNSAVED_NAMES_MAX, unsavedNames, type UnsavedNameSource } from '../../src/core/store/unsavedNames';

const item = (id: string, title: string) => ({ id, title }) as Item;
const source: UnsavedNameSource = {
  items: { a: item('a', 'Laufen'), b: item('b', '  '), c: item('c', 'Einkaufen') },
  columns: [{ id: 'k1', name: 'Arbeit' } as Column],
  timeRanges: [{ id: 'z1', name: 'Morgen' } as TimeRange],
  canvases: [{ id: 'p1', title: 'Allgemein' } as Canvas],
  labels: new Map([['l1', { id: 'l1', name: 'Sport' } as Label]]),
  recurrences: new Map([['r1', { id: 'r1', title: 'Yoga' } as Recurrence]]),
  documentTitle: (id) => (id === 'd1' ? 'Packliste' : undefined),
};
const rec = (entity: HeldRecord['entity'], id: string): HeldRecord => ({ entity, id });

describe('unsavedNames', () => {
  it('nichts wartet: keine Zeile', () => {
    expect(unsavedNames([], source)).toEqual([]);
  });

  it('Elemente mit Titel zuerst, dann benannte Teile, dann die übrigen nach Art', () => {
    const lines = unsavedNames([rec('settings', 'settings'), rec('canvasCard', 'x'), rec('column', 'k1'), rec('item', 'a'), rec('timeRange', 'z1'), rec('label', 'l1'), rec('recurrence', 'r1'), rec('document', 'd1')], source);
    expect(lines).toEqual(['„Laufen“', 'Spalte „Arbeit“', 'Zeitbereich „Morgen“', 'Kategorie „Sport“', 'Routine „Yoga“', 'Dokument „Packliste“', 'Einstellungen', 'eine Karte auf einer Pinnwand']);
  });

  it('ohne Titel „Ohne Titel“; im Speicher nicht mehr da: gelöscht; ein unbekanntes Dokument nach seiner Art', () => {
    expect(unsavedNames([rec('item', 'b'), rec('item', 'weg'), rec('column', 'weg'), rec('document', 'd9'), rec('canvas', 'p1')], source)).toEqual(['„Ohne Titel“', 'ein gelöschtes Element', 'eine gelöschte Spalte', 'ein Dokument', 'Pinnwand „Allgemein“']);
  });

  it('jeder Datensatz einmal, auch wenn mehrere gehaltene Schreiben ihn nennen', () => {
    expect(unsavedNames([rec('item', 'a'), rec('item', 'c'), rec('item', 'a')], source)).toEqual(['„Laufen“', '„Einkaufen“']);
  });

  it('höchstens UNSAVED_NAMES_MAX Zeilen, der Rest als „und n weitere“', () => {
    const many = Array.from({ length: UNSAVED_NAMES_MAX + 3 }, (_, i) => rec('item', `gone-${i}`));
    const lines = unsavedNames(many, source);
    expect(lines).toHaveLength(UNSAVED_NAMES_MAX);
    expect(lines[UNSAVED_NAMES_MAX - 1]).toBe('und 4 weitere');
  });
});

// r14-wn3 Nachbesserung (R14-WN3-B2): the line says what changed where the held write's base tells it
describe('unsavedNames: was sich geändert hat', () => {
  const task = { id: 'a', title: 'Fotos sortieren', columnId: 'k1', week: '2026-W50', sortKey: 'a0', createdAt: 1, updatedAt: 1 } as Item;
  const now = (patch: Partial<Item>): UnsavedNameSource => ({ ...source, items: { a: { ...task, ...patch } } });
  const bases = new Map<string, unknown>([['item:a', task]]);

  it('abgehakt: „„Fotos sortieren“: erledigt“; wieder geöffnet: „wieder offen“', () => {
    expect(unsavedNames([rec('item', 'a')], now({ doneAt: 5 }), bases)).toEqual(['„Fotos sortieren“: erledigt']);
    expect(unsavedNames([rec('item', 'a')], { ...source, items: { a: task } }, new Map([['item:a', { ...task, doneAt: 5 }]]))).toEqual(['„Fotos sortieren“: wieder offen']);
  });

  it('Titel, Notiz, verschoben, Zeit, Art und Kategorie – mehrere in einer Zeile', () => {
    expect(itemChanges(task, { ...task, title: 'Fotos ordnen' })).toEqual(['Titel']);
    expect(itemChanges(task, { ...task, note: 'Urlaub' })).toEqual(['Notiz']);
    for (const moved of [{ week: '2026-W51' }, { columnId: 'k2' }, { date: '2026-12-16' }, { sortKey: 'b0' }, { timeRangeId: 'z1' }, { slotId: 's1' }]) expect(itemChanges(task, { ...task, ...moved }), JSON.stringify(moved)).toEqual(['verschoben']);
    expect(itemChanges(task, { ...task, start: '09:00', end: '10:00' })).toEqual(['Zeit']);
    expect(itemChanges(task, { ...task, kind: 'event' })).toEqual(['als Termin']);
    expect(itemChanges({ ...task, kind: 'event' }, task)).toEqual(['als Aufgabe']);
    expect(itemChanges(task, { ...task, labelId: 'l1' })).toEqual(['Kategorie']);
    expect(unsavedNames([rec('item', 'a')], now({ title: 'Fotos ordnen', week: '2026-W51', doneAt: 5 }), bases)).toEqual(['„Fotos ordnen“: erledigt, Titel, verschoben']);
  });

  it('ohne Basis (ein neues Element) oder ohne erkennbare Änderung nur der Name', () => {
    expect(unsavedNames([rec('item', 'a')], now({ doneAt: 5 }))).toEqual(['„Fotos sortieren“']);
    expect(unsavedNames([rec('item', 'a')], now({ updatedAt: 9 }), bases)).toEqual(['„Fotos sortieren“']);
  });

  it('benannte Teile: umbenannt; ein Dokument, dessen Text nicht gespeichert ist: „Text“', () => {
    const renamedBases = new Map<string, unknown>([
      ['column:k1', { id: 'k1', name: 'Büro' }],
      ['timeRange:z1', { id: 'z1', name: 'Morgen' }],
      ['canvas:p1', { id: 'p1', title: 'Ideen' }],
    ]);
    expect(unsavedNames([rec('column', 'k1'), rec('timeRange', 'z1'), rec('canvas', 'p1')], source, renamedBases)).toEqual(['Spalte „Arbeit“: umbenannt', 'Zeitbereich „Morgen“', 'Pinnwand „Allgemein“: umbenannt']);
    expect(unsavedNames([rec('document', 'd1')], { ...source, documentTextUnsaved: (id) => id === 'd1' })).toEqual(['Dokument „Packliste“: Text']);
  });
});
