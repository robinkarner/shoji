// Datensicherheit im Store (Plan §3.1 Undo, §5.2 „nie eine stille Reparatur“, §15 Datenverlust/R22, Entscheidung 32):
// Anlegen mit Undo, No-op-Patches ohne Eintrag, Validierung vor dem Schreiben, gerätelokale Einstellungen bei Export/Import,
// Schutz vor vertauschten Dokumenten (auch für gelöschte Elemente), Spalten-Undo samt Ausblenden/Einklappen, Rückgängig-Toast
// nur für den obersten Eintrag, „heute“ über Mitternacht.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addWeeks, isoWeekOf } from '../../src/core/domain/isoWeek';
import { beforeOf, unplace } from '../../src/core/domain/moveRules';
import type { Item } from '../../src/core/domain/types';
import { boardFirstWeek } from '../../src/core/layout/weekWindow';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { Repository } from '../../src/core/store/repository';
import {
  DEVICE_LOCAL_SETTINGS,
  getRepository,
  InvalidItemError,
  selectHiddenColumns,
  setRepositoryForTests,
  startDayClock,
  tabWriteNote,
  useAppStore,
} from '../../src/ui/state/appStore';

// vi.mock wird von Vitest vor die Importe gehoben
vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

let n = 0;
// Fester Stichtag (Plan §4.3 Regel 4–5); der Store liest „heute“ aus der Systemzeit, die jeder Test hier stellt
const TODAY = '2026-10-09';
const week = isoWeekOf(TODAY); // 2026-W41
const state = () => useAppStore.getState();

async function freshStore(): Promise<Repository> {
  // as the app's repository (getRepository): every write reported to the store – the links this tab wrote are its own, an undo of
  // „angelegt“ takes them along (R14-WN1-B2, Schluss-Nachbesserung Los 1.1-WN)
  const repo = createRepository(createDb(`safety-${n++}`), { onWrite: tabWriteNote });
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await useAppStore.getState().init();
  return repo;
}

/** Neustart gegen dieselbe Datenbank: Undo-Log kommt aus dem Repository (serialisiert), Redo ist weg. */
async function restart(repo: Repository) {
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, toast: undefined });
  await state().init();
}

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0));
});
afterEach(() => {
  vi.useRealTimers();
});

const undoLabels = async () => (await getRepository().undo.all()).map((e) => e.label);

describe('appStore: Anlegen mit Undo (anlegen-ohne-undo)', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('createItem legt einen Undo-Eintrag an und meldet sich mit Rückgängig-Toast', async () => {
    const col = state().columns[0];
    const item = await state().createItem({ title: 'Neues Element', columnId: col.id, week });
    expect(state().toast).toMatchObject({ text: 'Aufgabe angelegt', canUndo: true });
    expect(state().canUndo).toBe(true);
    expect(await undoLabels()).toEqual(['Aufgabe angelegt']);
    state().select(item.id);
    await state().undo();
    expect(state().items[item.id]).toBeUndefined();
    expect(state().selectedItemId).toBeUndefined(); // Inspector des verschwundenen Elements schließt
    expect(await getRepository().countItems()).toBe(0);
    expect(state().toast?.text).toBe('Rückgängig: Aufgabe angelegt');
    await state().redo();
    expect(state().items[item.id]).toEqual(item);
    expect((await getRepository().allItems()).map((i) => i.id)).toEqual([item.id]);
  });

  it('Undo des Anlegens funktioniert auch nach einem Neustart (Existenz-Patch übersteht das Undo-Log)', async () => {
    const repo = getRepository();
    const col = state().columns[0];
    const item = await state().createItem({ title: 'Über Nacht', columnId: col.id, week, date: TODAY });
    await restart(repo);
    expect(state().items[item.id]?.title).toBe('Über Nacht');
    expect(state().canUndo).toBe(true);
    await state().undo();
    expect(state().items[item.id]).toBeUndefined();
    expect(await repo.countItems()).toBe(0);
    await state().redo();
    expect(state().items[item.id]).toEqual(item);
  });

  it('Undo und Redo des Anlegens behalten ein inzwischen angehängtes Dokument', async () => {
    const col = state().columns[0];
    const item = await state().createItem({ title: 'Mit Notizen', columnId: col.id, week });
    await state().createDocument({ id: 'doc-neu', kind: 'document', title: 'Notizen', markdown: '- [ ] a', linkTo: item.id, quiet: true });
    await state().undo();
    const repo = getRepository();
    expect(await repo.documents.get('doc-neu')).toBeDefined(); // Dokument bleibt in der Bibliothek
    expect(await repo.documents.linksFor([item.id])).toEqual([]);
    await state().redo();
    expect((await repo.documents.forItem(item.id)).map((d) => d.id)).toEqual(['doc-neu']);
  });

  it('Anlegen, ändern, zweimal Undo, zweimal Redo: Stapel bleibt in Ordnung', async () => {
    const col = state().columns[0];
    const item = await state().createItem({ title: 'Alt', columnId: col.id, week });
    await state().applyAction('Titel geändert', [{ itemId: item.id, before: { title: 'Alt' }, after: { title: 'Neu' } }]);
    await state().undo();
    await state().undo();
    expect(state().items[item.id]).toBeUndefined();
    await state().redo();
    await state().redo();
    expect(state().items[item.id]?.title).toBe('Neu');
    expect(await undoLabels()).toEqual(['Aufgabe angelegt', 'Titel geändert']);
  });

  it('ungültiges Anlegen schreibt nichts: InvalidItemError, Toast mit Grund, kein Undo-Eintrag', async () => {
    const col = state().columns[0];
    await expect(state().createItem({ title: '   ', columnId: col.id, week })).rejects.toBeInstanceOf(InvalidItemError);
    expect(state().toast?.text).toBe('Nicht angelegt: Titel muss 1–120 Zeichen haben');
    await expect(state().createItem({ title: 'Ohne Spalte', columnId: 'gibt-es-nicht', week })).rejects.toThrow('Spalte existiert nicht');
    await expect(state().createItem({ title: 'Falscher Tag', columnId: col.id, week, date: '2020-01-01' })).rejects.toThrow('Datum liegt nicht in der Woche');
    await expect(state().createItem({ title: 'Kurz', columnId: col.id, week, date: TODAY, start: '10:00', end: '10:05' })).rejects.toThrow(/15 min/);
    expect(Object.keys(state().items)).toHaveLength(0);
    expect(await getRepository().countItems()).toBe(0);
    expect(await undoLabels()).toEqual([]);
  });
});

describe('appStore: No-op-Patches (kalender-leerdrop-undo)', () => {
  let item: Item;
  beforeEach(async () => {
    await freshStore();
    item = await state().createItem({ title: 'Ablage', columnId: state().columns[0].id, week });
    state().dismissToast();
  });

  it('Loslassen an der Ausgangsstelle (unplace auf Stufe 0) erzeugt keinen Patch, keinen Undo-Eintrag, keinen Toast', async () => {
    const after = unplace(item);
    expect(await state().applyAction('In die Ablage', [{ itemId: item.id, before: beforeOf(item, after), after }])).toBe(false);
    expect(state().toast).toBeUndefined();
    expect(await undoLabels()).toEqual(['Aufgabe angelegt']);
    expect(state().items[item.id].updatedAt).toBe(item.updatedAt); // nichts geschrieben
  });

  it('before = after zählt ebenfalls als No-op, auch wenn after vom Ist-Zustand abweicht', async () => {
    const ok = await state().applyAction('Nichts', [{ itemId: item.id, before: { title: 'X' }, after: { title: 'X' } }]);
    expect(ok).toBe(false);
    expect(state().items[item.id].title).toBe('Ablage');
    expect(await undoLabels()).toEqual(['Aufgabe angelegt']);
  });

  it('gemischte Aktion: nur die wirksamen Patches landen im Undo-Eintrag; Patches auf verschwundene Elemente fallen weg', async () => {
    const other = await state().createItem({ title: 'Zwei', columnId: state().columns[0].id, week });
    const ok = await state().applyAction('Erledigt', [
      { itemId: item.id, before: { title: 'Ablage' }, after: { title: 'Ablage' } },
      { itemId: other.id, before: { doneAt: undefined }, after: { doneAt: 5 } },
      { itemId: 'weg', before: { title: 'a' }, after: { title: 'b' } },
    ]);
    expect(ok).toBe(true);
    const entries = await getRepository().undo.all();
    expect(entries[entries.length - 1].patches.map((p) => p.itemId)).toEqual([other.id]);
  });

  it('Undo stellt den tatsächlichen Vorher-Zustand her, auch wenn der Aufrufer einen falschen mitgibt', async () => {
    await state().applyAction('Titel geändert', [{ itemId: item.id, before: { title: 'falsch' }, after: { title: 'Neu' } }]);
    await state().undo();
    expect(state().items[item.id].title).toBe('Ablage');
  });
});

describe('appStore: Validierung vor dem Schreiben (validierung-nur-beim-import)', () => {
  let item: Item;
  beforeEach(async () => {
    await freshStore();
    item = await state().createItem({ title: 'Termin', columnId: state().columns[0].id, week, date: TODAY, start: '23:00', end: '23:30' });
    state().dismissToast();
  });

  it('Ende vor Start bzw. unter 15 min wird nicht geschrieben; Toast nennt den Grund', async () => {
    const ok = await state().applyAction('Dauer geändert', [{ itemId: item.id, before: { end: '23:30' }, after: { end: '23:05' } }]);
    expect(ok).toBe(false);
    expect(state().toast).toMatchObject({ text: 'Nicht gespeichert: Ende muss mindestens 15 min nach Start liegen', canUndo: false });
    expect(state().items[item.id].end).toBe('23:30');
    expect((await getRepository().allItems())[0].end).toBe('23:30');
    expect(await undoLabels()).toEqual(['Aufgabe angelegt']);
  });

  it('Datum außerhalb der Woche, Zeitbereich und Uhrzeit zugleich, unbekannte Spalte: jeweils abgelehnt', async () => {
    const reject = async (after: Partial<Item>) => {
      expect(await state().applyAction('x', [{ itemId: item.id, before: beforeOf(item, after), after }], false)).toBe(false);
    };
    await reject({ date: '2020-01-06' });
    await reject({ timeRangeId: state().timeRanges[0].id });
    await reject({ columnId: 'gibt-es-nicht' });
    await reject({ title: '' });
    expect(state().items[item.id]).toEqual(item);
    expect(await undoLabels()).toEqual(['Aufgabe angelegt']);
  });

  it('ein Patch, der eine sortKey-Dublette erzeugt, wird abgelehnt', async () => {
    const other = await state().createItem({ title: 'Nachbar', columnId: item.columnId, week });
    const ok = await state().applyAction('Umsortiert', [{ itemId: other.id, before: { sortKey: other.sortKey }, after: { sortKey: item.sortKey } }]);
    expect(ok).toBe(false);
    expect(state().toast?.text).toBe('Nicht gespeichert: Sortierschlüssel ist in der Zelle bereits vergeben');
  });

  it('Altlasten blockieren keine andere Änderung: Element mit Dubletten-Schlüssel lässt sich umbenennen', async () => {
    const repo = getRepository();
    const twin: Item = { ...item, id: 'zwilling', title: 'Zwilling', date: undefined, start: undefined, end: undefined };
    await repo.putItems([twin]); // gleicher sortKey in derselben Zelle (Altbestand)
    await restart(repo);
    expect(await state().applyAction('Titel geändert', [{ itemId: 'zwilling', before: { title: 'Zwilling' }, after: { title: 'Zwilling 2' } }])).toBe(true);
    expect(state().items.zwilling.title).toBe('Zwilling 2');
  });
});

describe('appStore: gerätelokale Einstellungen (export-geraetelokale-settings)', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('Export lässt gerätelokale Einstellungen weg und trägt die Planungs-Einstellungen', async () => {
    const [c1] = state().columns;
    await state().updateSettings({ theme: 'deep', hiddenColumnIds: [c1.id], hourHeightPx: 96, hud: true, snapMinutes: 30, defaultDurationMin: 90 });
    const settings = JSON.parse(await state().exportJson()).settings as Record<string, unknown>;
    for (const key of DEVICE_LOCAL_SETTINGS) expect(settings).not.toHaveProperty(key);
    // r14-nf (N305; L-78): the default edge is the right one again – an untouched setting exports it
    expect(settings).toMatchObject({ snapMinutes: 30, defaultDurationMin: 90, timeRangesEnabled: true, weekEdgeDirection: 'rightIsNext' });
  });

  it('Import übernimmt Planungs-Einstellungen und behält die lokalen dieses Geräts, auch aus älteren Exporten', async () => {
    const [c1, c2] = state().columns;
    await state().updateSettings({ snapMinutes: 30, theme: 'deep' });
    const bundle = JSON.parse(await state().exportJson());
    // älterer Export: trug gerätelokale Werte noch mit – auch das mit r12s/p08 entfallene Feld der eingeklappten Details-Leiste
    bundle.settings = { ...bundle.settings, theme: 'deep', hiddenColumnIds: [c1.id], hourHeightPx: 48, hud: true, inspectorCollapsed: true };
    await state().updateSettings({ snapMinutes: 5, theme: 'lite', hiddenColumnIds: [c2.id], hourHeightPx: 80, collapsedColumnIds: [c1.id] });
    await state().importJson(JSON.stringify(bundle));
    expect(state().settings).toMatchObject({ snapMinutes: 30, theme: 'lite', hiddenColumnIds: [c2.id], hourHeightPx: 80, collapsedColumnIds: [c1.id], hud: false });
    expect(state().settings).not.toHaveProperty('inspectorCollapsed');
    const stored = (await getRepository().loadMeta()).settings;
    expect(stored).toMatchObject({ snapMinutes: 30, theme: 'lite', hourHeightPx: 80 });
    expect(stored).not.toHaveProperty('inspectorCollapsed');
  });
});

describe('appStore: Dokumente (markdown-autosave-race, Store-Teil)', () => {
  // r12c/p15b: a save names its document (saveDocumentText), no longer the item – a late autosave after an item switch can only
  // reach the document its editor shows; the old check „Dokument gehört zu einem anderen Element“ has nothing left to guard.
  // What stays: a save never links, a late autosave of a deleted item still lands in its document, a deleted document is never
  // brought back by a late autosave (P15B-B2).
  beforeEach(async () => {
    await freshStore();
  });

  /** The details create a document with the first input; leaving the field (blur) ends the editing session – one entry. */
  const attach = async (itemId: string, id: string, markdown: string) => {
    await state().createDocument({ id, kind: 'document', title: id, markdown, linkTo: itemId, quiet: true });
    state().endTextSession(id, 'blur');
  };
  const revision = (id: string) => state().docIndex.get(id)?.updatedAt;

  it('ein Speichern hängt das Dokument nie an ein anderes Element', async () => {
    const col = state().columns[0];
    const a = await state().createItem({ title: 'A', columnId: col.id, week });
    const b = await state().createItem({ title: 'B', columnId: col.id, week });
    await attach(a.id, 'doc-a', 'Text von A');
    expect(await state().saveDocumentText('doc-a', 'A neu', revision('doc-a'))).toEqual({ ok: true });
    const repo = getRepository();
    expect((await repo.documents.get('doc-a'))?.markdown).toBe('A neu');
    expect(await repo.documents.linksFor([b.id])).toEqual([]);
    expect((await repo.documents.itemsFor('doc-a')).map((l) => l.itemId)).toEqual([a.id]);
  });

  it('der letzte Autosave eines gerade gelöschten Elements landet noch; Undo der Löschung hängt es wieder an', async () => {
    const a = await state().createItem({ title: 'A', columnId: state().columns[0].id, week });
    await attach(a.id, 'doc-a', 'alt');
    await state().deleteItem(a.id);
    expect(await state().saveDocumentText('doc-a', 'letzte Zeile', revision('doc-a'))).toEqual({ ok: true });
    await state().undo();
    expect((await state().documentsFor(a.id))[0]?.markdown).toBe('letzte Zeile');
  });

  it('ein gelöschtes Dokument belebt kein später Autosave wieder (P15B-B2)', async () => {
    const a = await state().createItem({ title: 'A', columnId: state().columns[0].id, week });
    await attach(a.id, 'doc-a', 'Text von A');
    const base = revision('doc-a');
    await state().deleteDocument('doc-a');
    expect(await state().saveDocumentText('doc-a', 'zu spät', base)).toEqual({ ok: false, reason: 'missing' });
    expect(await getRepository().documents.get('doc-a')).toBeUndefined();
    expect(state().docIndex.has('doc-a')).toBe(false);
    expect(await getRepository().documents.linksFor([a.id])).toEqual([]);
    // undo of the deletion brings document and link back, with the text before the deletion
    await state().undo();
    expect((await state().documentsFor(a.id))[0]?.markdown).toBe('Text von A');
  });

  it('Anlegen rückgängig gemacht: der letzte Autosave landet im eigenen Dokument, Redo hängt es wieder an', async () => {
    const col = state().columns[0];
    const a = await state().createItem({ title: 'A', columnId: col.id, week });
    await attach(a.id, 'doc-a', 'Text von A');
    const b = await state().createItem({ title: 'B', columnId: col.id, week });
    // B's details stay open: its editing session runs on (no blur), the last autosave comes after the undo
    await state().createDocument({ id: 'doc-b', kind: 'document', title: 'doc-b', markdown: 'B alt', linkTo: b.id, quiet: true });
    await state().undo(); // nimmt das Anlegen von B zurück
    expect(state().items[b.id]).toBeUndefined();
    expect(await state().saveDocumentText('doc-b', 'B zuletzt', revision('doc-b'))).toEqual({ ok: true });
    expect((await getRepository().documents.get('doc-a'))?.markdown).toBe('Text von A');
    await state().redo();
    expect((await state().documentsFor(b.id))[0]?.markdown).toBe('B zuletzt');
  });
});

describe('appStore: Spalte löschen und Undo (gerätelokale Schalter)', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('ausgeblendet und eingeklappt kommen mit der Spalte zurück; Redo räumt sie wieder ab', async () => {
    const [, c2, c3] = state().columns;
    await state().toggleHiddenColumn(c2.id);
    await state().updateSettings({ collapsedColumnIds: [c2.id, c3.id] });
    await state().deleteColumn(c2.id);
    expect(state().settings).toMatchObject({ hiddenColumnIds: [], collapsedColumnIds: [c3.id] });
    await state().undo();
    expect(selectHiddenColumns(state()).map((c) => c.id)).toEqual([c2.id]);
    expect([...state().settings.collapsedColumnIds].sort()).toEqual([c2.id, c3.id].sort());
    expect((await getRepository().loadMeta()).settings.hiddenColumnIds).toEqual([c2.id]);
    await state().redo();
    expect(state().settings).toMatchObject({ hiddenColumnIds: [], collapsedColumnIds: [c3.id] });
    await state().undo();
    expect(state().settings.hiddenColumnIds).toEqual([c2.id]);
  });

  it('auch beim Löschen mit Verschieben der Elemente; eine sichtbare Spalte bleibt nach dem Undo sichtbar', async () => {
    const [c1, c2, c3] = state().columns;
    await state().createItem({ title: 'Wandert', columnId: c2.id, week });
    await state().toggleHiddenColumn(c2.id);
    await state().deleteColumn(c2.id, c1.id);
    await state().undo();
    expect(state().settings.hiddenColumnIds).toEqual([c2.id]);
    await state().deleteColumn(c3.id);
    await state().undo();
    expect(state().settings.hiddenColumnIds).toEqual([c2.id]);
    expect(state().settings.collapsedColumnIds).toEqual([]);
  });
});

describe('appStore: Rückgängig-Toast gehört zum obersten Eintrag', () => {
  beforeEach(async () => {
    await freshStore();
  });

  // r13-g10 (R13-K5-D14): the creation's toast closes with the silent action instead of standing on without its button
  it('eine stille Aktion nach dem Anlegen schließt den Anlege-Toast; Undo trifft die stille Aktion', async () => {
    const item = await state().createItem({ title: 'Neues Element', columnId: state().columns[0].id, week });
    const created = state().toast;
    expect(created).toMatchObject({ text: 'Aufgabe angelegt', canUndo: true });
    expect(created?.undoEntryId).toBe((await getRepository().undo.all())[0].id);
    // Inspector: Titel per Enter (applyAction ohne eigenen Toast)
    await state().applyAction('Titel geändert', [{ itemId: item.id, before: { title: 'Neues Element' }, after: { title: 'Zahnarzt' } }], false);
    expect(state().toast).toBeUndefined();
    await state().undo();
    expect(state().items[item.id]?.title).toBe('Neues Element');
  });

  it('der Knopf bindet sich an den Eintrag seiner Aktion; ohne Eintrag gibt es keinen', async () => {
    state().showToast('Nichts zum Zurücknehmen', true);
    expect(state().toast).toMatchObject({ canUndo: false, undoEntryId: undefined });
    const item = await state().createItem({ title: 'A', columnId: state().columns[0].id, week });
    await state().applyAction('Erledigt', [{ itemId: item.id, before: { doneAt: undefined }, after: { doneAt: 5 } }]);
    const top = (await getRepository().undo.all()).at(-1);
    expect(state().toast).toMatchObject({ text: 'Erledigt', canUndo: true, undoEntryId: top?.id });
  });

  it('ein Toast mit eigener zweiter Aktion behält sie und verliert nur den Knopf (R13-K5-D14)', async () => {
    const item = await state().createItem({ title: 'A', columnId: state().columns[0].id, week });
    const run = vi.fn();
    state().showToast('Mit Aktion', true, { label: 'Weiter', run });
    expect(state().toast).toMatchObject({ text: 'Mit Aktion', canUndo: true });
    await state().applyAction('Titel geändert', [{ itemId: item.id, before: { title: 'A' }, after: { title: 'B' } }], false);
    expect(state().toast).toMatchObject({ text: 'Mit Aktion', canUndo: false, action: { label: 'Weiter' } });
  });

  // r13-g10 (R13-K5-D14): a standing undo toast without an action of its own closes (before: it lost only its button)
  it('Neuladen (Import) leert den Stapel: ein stehender Rückgängig-Toast schließt', async () => {
    await state().createItem({ title: 'A', columnId: state().columns[0].id, week });
    expect(state().toast?.canUndo).toBe(true);
    await state().importJson(await state().exportJson());
    expect(state().toast?.canUndo ?? false).toBe(false);
    expect(state().toast?.text === 'Aufgabe angelegt', 'the creation toast is gone').toBe(false);
    expect(state().canUndo).toBe(false);
  });
});

describe('appStore: heute über Mitternacht (heute-ohne-mitternacht)', () => {
  beforeEach(async () => {
    await freshStore();
    useAppStore.setState({ today: '2026-10-11', currentWeek: '2026-W41', loadedFrom: '2026-W33', loadedTo: addWeeks('2026-W41', 52) });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('refreshToday zieht Tag, Woche und das untere Fensterende nach; das obere bleibt', () => {
    expect(state().refreshToday(new Date(2026, 9, 11, 23, 59))).toBe(false);
    expect(state().refreshToday(new Date(2026, 9, 12, 0, 0, 30))).toBe(true);
    expect(state()).toMatchObject({ today: '2026-10-12', currentWeek: '2026-W42', loadedFrom: '2026-W33', loadedTo: addWeeks('2026-W42', 52) });
    expect(state().refreshToday(new Date(2026, 9, 12, 8, 0))).toBe(false);
  });

  it('r12fs/fs2 (V294), r14-gf15: the board starts 52 weeks back (boardFirstWeek); refreshToday keeps it, also across New Year', async () => {
    // init at the suite's clock (Fri 9 Oct 2026, KW 41): from 2025-W41 (r14-gf15; before: 2026-W01), to 52 weeks ahead
    await freshStore();
    expect(state()).toMatchObject({ currentWeek: week, loadedFrom: boardFirstWeek(week), loadedTo: addWeeks(week, 52) });
    expect(state().loadedFrom).toBe('2025-W41');
    // the day turns over into the next ISO year: no row above vanishes under the user – the rule holds at the next start
    useAppStore.setState({ today: '2026-12-31', currentWeek: '2026-W53' });
    expect(state().refreshToday(new Date(2027, 0, 4, 9, 0))).toBe(true);
    expect(state()).toMatchObject({ currentWeek: '2027-W01', loadedFrom: '2025-W41' });
  });

  it('r14-gf15 (requirement 4): reachBoardWeek widens the window to an older (or later) week and never narrows it', async () => {
    await freshStore();
    const before = { from: state().loadedFrom, to: state().loadedTo };
    state().reachBoardWeek('2026-W10');
    expect({ from: state().loadedFrom, to: state().loadedTo }).toEqual(before);
    state().reachBoardWeek('2024-W20');
    expect({ from: state().loadedFrom, to: state().loadedTo }).toEqual({ from: '2024-W20', to: before.to });
    state().reachBoardWeek('2025-W30');
    expect(state().loadedFrom).toBe('2024-W20');
    state().reachBoardWeek('2028-W05');
    expect({ from: state().loadedFrom, to: state().loadedTo }).toEqual({ from: '2024-W20', to: '2028-W05' });
  });

  it('r14-hw (SA-N3): reachBoardEdge grows the window by a block at the end the rows in view near, else nothing', async () => {
    await freshStore();
    const before = { from: state().loadedFrom, to: state().loadedTo };
    // the start position: the current week on top, far from both ends
    state().reachBoardEdge(state().currentWeek, addWeeks(state().currentWeek, 5));
    expect({ from: state().loadedFrom, to: state().loadedTo }).toEqual(before);
    // near the start: 52 weeks more before it, the end stays
    state().reachBoardEdge(addWeeks(before.from, 3), addWeeks(before.from, 8));
    expect({ from: state().loadedFrom, to: state().loadedTo }).toEqual({ from: addWeeks(before.from, -52), to: before.to });
    // near the end: 52 weeks more after it
    state().reachBoardEdge(addWeeks(before.to, -6), addWeeks(before.to, -1));
    expect({ from: state().loadedFrom, to: state().loadedTo }).toEqual({ from: addWeeks(before.from, -52), to: addWeeks(before.to, 52) });
  });

  it('startDayClock tickt zur vollen Minute, dann minütlich, und bei Rückkehr in den Vordergrund', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(new Date(2026, 9, 11, 23, 59, 30));
    let resume: (() => void) | undefined;
    const stop = startDayClock((tick) => {
      resume = tick;
      return () => {
        resume = undefined;
      };
    });
    expect(state().today).toBe('2026-10-11');
    vi.advanceTimersByTime(29_000);
    expect(state().today).toBe('2026-10-11');
    vi.advanceTimersByTime(1_000); // 00:00:00
    expect(state()).toMatchObject({ today: '2026-10-12', currentWeek: '2026-W42' });
    // App lag im Hintergrund (Timer pausiert): beim Zurückkehren sofort nachziehen
    vi.setSystemTime(new Date(2026, 9, 19, 9, 15, 10));
    resume?.();
    expect(state()).toMatchObject({ today: '2026-10-19', currentWeek: '2026-W43' });
    vi.setSystemTime(new Date(2026, 9, 19, 23, 59, 59));
    vi.advanceTimersByTime(60_000);
    expect(state().today).toBe('2026-10-20');
    stop();
    expect(resume).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
});
