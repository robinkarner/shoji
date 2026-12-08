// Runde 11 (Board und Details): Titel-Umbruch für die Messung vor dem ersten Zeichnen (D9), Maße des schmalen Boards und
// Spalten nach Platz (D8), Details-Platzierung nach Platz (D11), Spalte ausblenden mit Undo (D10), Spaltenlimit beim Anlegen
// (D16), frisch angelegte Elemente (D6/D17) und die „Tipp daneben“-Markierung.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_COLUMNS } from '../../src/core/domain/columns';
import { isoWeekOf } from '../../src/core/domain/isoWeek';
import type { UndoEntry } from '../../src/core/domain/types';
import { computeBoardLayout } from '../../src/core/layout/boardLayout';
import {
  BOARD_METRICS,
  boardMetricsFor,
  columnsThatFit,
  COLUMN_MIN_WIDTH,
  COLUMN_MIN_WIDTH_TOUCH,
  inspectorPlacement,
  KW_COLUMN_WIDTH_NARROW,
  selectionPlacement,
} from '../../src/core/layout/breakpoints';
import { ADD_FIELD_H, ADD_FIELD_HIT, CELL_FOOTER_ADD_TOUCH, CELL_PADDING } from '../../src/core/layout/cellColumns';
import { wordPieces, wrapLineCount } from '../../src/core/layout/textWrap';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { deserializeUndoPayload, serializeUndoPayload } from '../../src/core/store/undo';
import { FRESH_ITEM_TITLE, LAST_COLUMN_HINT, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import { markDismissPress, takeDismissKind, useColumnEdit, useColumnsEditor, useTitleEdit } from '../../src/ui/state/itemUi';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

/** Festbreiten-Messung: jedes Zeichen 10 px (Leerzeichen eingeschlossen). */
const mono = (s: string) => Array.from(s).length * 10;

describe('wrapLineCount (Umbruch wie der Browser, D9)', () => {
  it('eine Zeile, wenn alles passt – auch genau bündig', () => {
    expect(wrapLineCount('Zahnarzt', 100, mono)).toBe(1);
    expect(wrapLineCount('Zahnarzt', 80, mono)).toBe(1);
  });

  it('bricht an Leerzeichen; Leerzeichen am Zeilenende hängen über', () => {
    expect(wrapLineCount('Rezept abholen', 80, mono)).toBe(2);
    // „Rezept“ (60) passt in 65, das Leerzeichen dahinter hängt über (keine Leerzeile), „ab“ steht in der nächsten Zeile
    expect(wrapLineCount('Rezept ab', 65, mono)).toBe(2);
    expect(wrapLineCount('Rezept abholen', 75, mono)).toBe(2);
    expect(wrapLineCount('Rezept abholen', 140, mono)).toBe(1);
  });

  // r14-kt (KE11, Robin N300; L-78): also after „/“ before a letter – the text shell draws a <wbr> there; a field breaks there as
  // before, as Chrome by itself does not
  it('bricht nach dem Bindestrich vor Buchstabe und Ziffer, nach dem Schrägstrich vor einem Buchstaben', () => {
    expect(wordPieces('App-Konzept')).toEqual(['App-', 'Konzept']);
    expect(wordPieces('5-10')).toEqual(['5-', '10']);
    expect(wordPieces('Interessen/Projekte')).toEqual(['Interessen/', 'Projekte']);
    expect(wordPieces('Interessen/Projekte', true)).toEqual(['Interessen/Projekte']);
    expect(wordPieces('1/2')).toEqual(['1/2']);
    expect(wordPieces('-5')).toEqual(['-5']);
    expect(wordPieces('Ende-')).toEqual(['Ende-']);
    expect(wrapLineCount('App-Konzept', 70, mono)).toBe(2);
    expect(wrapLineCount('Interessen/Projekte', 110, mono)).toBe(2);
    // im Feld ohne Umbruchstelle: das Wort rückt nicht, es bricht zwischen Zeichen (overflow-wrap: break-word)
    expect(wrapLineCount('Interessen/Projekte', 100, mono, true)).toBe(2);
  });

  it('ein Wort, das nicht in die Zeile passt, rückt erst in eine neue Zeile und bricht dann zwischen Zeichen', () => {
    // „ab“ | „Donaudampf“ | „schiff“: das lange Wort beginnt in einer neuen Zeile
    expect(wrapLineCount('ab Donaudampfschiff', 100, mono)).toBe(3);
    expect(wrapLineCount('Donaudampfschifffahrt', 100, mono)).toBe(3);
  });

  it('Zeilenvorschub erzwingt eine Zeile; ohne Breite zählt nur der Vorschub', () => {
    expect(wrapLineCount('a\nb', 100, mono)).toBe(2);
    expect(wrapLineCount('abc', 0, mono)).toBe(1);
    expect(wrapLineCount('', 100, mono)).toBe(1);
  });

  it('misst die ganze Zeile (Unterschneidung über Wortgrenzen zählt mit)', () => {
    // Messung, bei der zwei Wörter zusammen schmaler sind als einzeln
    const kerned = (s: string) => (s === 'AV AV' ? 45 : mono(s));
    expect(wrapLineCount('AV AV', 45, kerned)).toBe(1);
  });
});

describe('schmales Board und Spalten nach Platz (D8)', () => {
  it('unter 1024 px schmale KW-Spalte und Ränder; am Touch Spalten ab 208 px (r14-ks, E21; vorher 150)', () => {
    expect(boardMetricsFor(820, true)).toEqual({ kwWidth: KW_COLUMN_WIDTH_NARROW, margin: 8, minColumnWidth: COLUMN_MIN_WIDTH_TOUCH });
    expect(boardMetricsFor(1440, false)).toEqual(BOARD_METRICS);
    expect(boardMetricsFor(1366, true).minColumnWidth).toBe(COLUMN_MIN_WIDTH_TOUCH);
    expect(boardMetricsFor(900, false).minColumnWidth).toBe(COLUMN_MIN_WIDTH);
  });

  // r14-ks (E21, Robin N222 „Schlitzer“; L-78: before four at 768 and 820) – wider columns at the touch, the rest scroll sideways
  it('drei Spalten passen ins kleinste iPad hoch (768 px) und bei 820; vier nicht (seitwärts blättern)', () => {
    expect(columnsThatFit(768, boardMetricsFor(768, true))).toBe(3);
    expect(columnsThatFit(820, boardMetricsFor(820, true))).toBe(3);
    // the edit mode keeps no reserve on the right any more (r12s/p12 req. 7; the parameter went with P12-B7)
    expect(columnsThatFit(100, BOARD_METRICS)).toBe(1);
  });

  it('das Layout bleibt innerhalb der Breite (kein horizontaler Überlauf), solange die Spalten passen', () => {
    const metrics = boardMetricsFor(768, true);
    const columns = ['a', 'b', 'c'].map((id) => ({ id }));
    const l = computeBoardLayout({
      viewportWidth: 768,
      viewportHeight: 900,
      inspectorWidth: 0,
      density: 'comfortable',
      settings: { stdColumnWidth: 480, maxSubColumns: 2 },
      columns,
      weeks: [{ week: '2026-W41', cells: {} }],
      metrics,
    });
    expect(l.overflow).toBe(false);
    expect(l.cellX[0]).toBe(KW_COLUMN_WIDTH_NARROW + 8);
    expect(l.contentWidth).toBeLessThanOrEqual(768);
    expect(l.kwColumnWidth).toBe(KW_COLUMN_WIDTH_NARROW);
  });

  it('Anlege-Feld am Touch: 44-px-Trefferfläche überdeckt das Kasterl darüber nicht', () => {
    const hitTop = CELL_PADDING - (ADD_FIELD_HIT - ADD_FIELD_H) / 2 + ADD_FIELD_HIT; // Abstand der Oberkante vom Zellboden
    expect(hitTop).toBeLessThanOrEqual(CELL_PADDING + CELL_FOOTER_ADD_TOUCH);
  });
});

describe('Details-Platzierung nach Platz (D11)', () => {
  // Überholt durch r14-sl1 (E19, Robin N235 Frage 4 „eher Nein“, L-78): „1024–1327 px in-flow, wenn jede Spalte neben der Leiste
  // ihre Mindestbreite behält“ (inspectorPlacement mit Spaltenzahl) – the board's panel stands beside it from 768 px on, whatever
  // the number of columns; the calendar keeps the overlay 768–1327 (E16)
  it('r14-sl1: the board beside its panel from 768 px at every column count; the calendar over its grid 768–1327', () => {
    // r14-fo (E11): the window's height is the second argument (iPad across 820 high, desktop 900)
    expect(selectionPlacement('board', 1180, 820)).toBe('inflow');
    expect(selectionPlacement('board', 1024, 768)).toBe('inflow');
    expect(selectionPlacement('board', 1440, 900)).toBe('inflow');
    // r12s/p10 (1a, E-06 A): the iPad in portrait gets the panel – r14-sl1: beside the board, no longer over it
    expect(selectionPlacement('board', 820, 1180)).toBe('inflow');
    expect(inspectorPlacement(1180, 820)).toBe('overlay');
    expect(inspectorPlacement(900, 1180)).toBe('overlay');
  });
});

describe('Undo-Einträge für Einstellungen (D10)', () => {
  it('kind settings übersteht Schreiben und Lesen', () => {
    const entry: UndoEntry = { id: 'u1', at: 1, label: 'Spalte ausgeblendet', kind: 'settings', patches: [], settings: { before: { hiddenColumnIds: [] }, after: { hiddenColumnIds: ['c1'] } } };
    const back = deserializeUndoPayload(serializeUndoPayload(entry));
    expect(back.kind).toBe('settings');
    expect(back.settings).toEqual(entry.settings);
  });
});

describe('„Tipp daneben beendet nur“', () => {
  it('markDismissPress wird genau einmal verbraucht', () => {
    expect(takeDismissKind()).toBeUndefined();
    markDismissPress();
    expect(takeDismissKind()).toBe('other');
    expect(takeDismissKind()).toBeUndefined();
  });

  it('the mark says which edit ended; leaving a mode wins over a title in the same press (r12s/p10)', () => {
    markDismissPress('title');
    expect(takeDismissKind()).toBe('title');
    expect(takeDismissKind()).toBeUndefined();
    markDismissPress();
    expect(takeDismissKind()).toBe('other');
    markDismissPress('other');
    markDismissPress('title');
    expect(takeDismissKind()).toBe('other');
  });
});

let n = 0;
const week = isoWeekOf('2026-10-09');
const state = () => useAppStore.getState();

async function freshStore() {
  setRepositoryForTests(createRepository(createDb(`r11-${n++}`)));
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  useTitleEdit.setState({ editingId: undefined, freshId: undefined });
  useColumnEdit.setState({ editingId: undefined });
  useColumnsEditor.setState({ active: false, focusId: undefined });
  await state().init();
}

describe('Store: Spalten (D10, D16) und frische Elemente (D6/D17)', () => {
  beforeEach(async () => {
    vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0));
    await freshStore();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('Ausblenden ist rückgängig zu machen: Toast mit Rückgängig, Undo blendet ein, Redo wieder aus', async () => {
    const [a] = state().columns;
    await state().hideColumnUndoable(a.id);
    expect(state().settings.hiddenColumnIds).toEqual([a.id]);
    expect(state().toast?.text).toBe('Spalte ausgeblendet');
    expect(state().toast?.canUndo).toBe(true);
    await state().undo();
    expect(state().settings.hiddenColumnIds).toEqual([]);
    await state().redo();
    expect(state().settings.hiddenColumnIds).toEqual([a.id]);
  });

  it('Undo blendet nur die eigene Spalte ein, nicht eine seither (ohne Undo) ausgeblendete', async () => {
    const [a, b] = state().columns;
    await state().hideColumnUndoable(a.id);
    // eine zweite Spalte auf anderem Weg (Einstellungen direkt) ausgeblendet
    await state().updateSettings({ hiddenColumnIds: [a.id, b.id] });
    await state().undo();
    expect(state().settings.hiddenColumnIds).toEqual([b.id]);
  });

  it('auch toggleHiddenColumn (Taste H, Menü) blendet mit Undo aus; die letzte sichtbare Spalte bleibt', async () => {
    const cols = state().columns;
    await state().toggleHiddenColumn(cols[0].id);
    expect(state().canUndo).toBe(true);
    await state().toggleHiddenColumn(cols[0].id); // einblenden
    expect(state().settings.hiddenColumnIds).toEqual([]);
    for (const c of cols.slice(0, -1)) await state().hideColumnUndoable(c.id);
    await state().hideColumnUndoable(cols[cols.length - 1].id);
    expect(state().settings.hiddenColumnIds).toHaveLength(cols.length - 1);
    expect(state().toast?.text).toBe(LAST_COLUMN_HINT);
  });

  it('addColumn legt an und öffnet den Namen; ab acht Spalten nur der Hinweis', async () => {
    const id = state().addColumn();
    expect(id).toBeDefined();
    expect(state().columns.at(-1)?.id).toBe(id);
    expect(useColumnEdit.getState().editingId).toBe(id);
    useColumnsEditor.getState().setActive(true);
    const second = state().addColumn(0);
    expect(useColumnsEditor.getState().focusId).toBe(second);
    expect([...state().columns].sort((x, y) => x.order - y.order)[0].id).toBe(second);
    while (state().columns.length < MAX_COLUMNS) state().addColumn();
    expect(state().addColumn()).toBeUndefined();
    expect(state().toast?.text).toBe(`Höchstens ${MAX_COLUMNS} Spalten`);
    expect(state().columns).toHaveLength(MAX_COLUMNS);
  });

  it('addFreshItem opens the title; every call adds one more item and an unchanged one stays (r12s/p10, Robin N044)', async () => {
    const col = state().columns[0].id;
    const item = await state().addFreshItem(week, col, 'inline');
    expect(item?.title).toBe(FRESH_ITEM_TITLE);
    expect(useTitleEdit.getState()).toMatchObject({ editingId: item!.id, freshId: item!.id });
    const second = await state().addFreshItem(week, col, 'inline');
    const third = await state().addFreshItem(week, col, 'inline');
    // the earlier new items stay as „Neue Aufgabe“ (r13-g11; before „Neues Element“); the last one is the one being edited
    expect([item, second, third].map((it) => state().items[it!.id]?.title)).toEqual([FRESH_ITEM_TITLE, FRESH_ITEM_TITLE, FRESH_ITEM_TITLE]);
    expect(new Set([item!.id, second!.id, third!.id]).size).toBe(3);
    expect(useTitleEdit.getState()).toMatchObject({ editingId: third!.id, freshId: third!.id });
    expect('discardFreshItem' in state()).toBe(false);

    // in the details (the phone): the title opens there, fully selected
    const inPanel = await state().addFreshItem(week, col, 'details');
    expect(useTitleEdit.getState()).toMatchObject({ editingId: undefined, freshId: inPanel!.id, panelId: inPanel!.id });
    useTitleEdit.getState().endPanelEdit(inPanel!.id);
    expect(useTitleEdit.getState()).toMatchObject({ freshId: undefined, panelId: undefined });
    expect(state().items[inPanel!.id]?.title).toBe(FRESH_ITEM_TITLE);
  });

  it('deleteItem trägt die Beschriftung in Toast und Undo-Eintrag', async () => {
    const item = await state().createItem({ title: 'X', columnId: state().columns[0].id, week });
    await state().deleteItem(item.id, 'Weg damit');
    expect(state().toast?.text).toBe('Weg damit');
  });
});
