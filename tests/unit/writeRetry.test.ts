// Write errors of the database (r14-gf14, Auftrag runde14-1.0.1 Paket GF14 requirement 4, Systemanalyse Z-7): an action whose write
// is refused is tried once more; refused twice, its change stays on screen, the sticky hint „Nicht gespeichert“ with „Erneut
// versuchen“ stands and nothing lands in the undo log; „Erneut versuchen“ writes it, rebased on memory (a later value of the same
// field is never overwritten by the older one); the next write that goes through takes the waiting ones along. Before, the error
// went to callers that dropped it (`void applyAction(…)`), the change was gone after a restart without a word.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_CANVAS_ID } from '../../src/core/canvas/cardRules';
import { addWeeks, isoWeekOf } from '../../src/core/domain/isoWeek';
import { weekItemId } from '../../src/core/recurrence/ids';
import { templatePattern } from '../../src/core/recurrence/templates';
import type { Item } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { Repository } from '../../src/core/store/repository';
import { SAVED_AGAIN_TEXT, setRepositoryForTests, UNSAVED_RETRY, UNSAVED_TEXT, unsavedWriteCount, useAppStore, writesSettled } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

const TODAY = '2026-10-09';
const week = isoWeekOf(TODAY);
const state = () => useAppStore.getState();
let n = 0;

/** The writes the database refuses next, one entry per write (true = refused); empty = every write goes through. */
let refusals: boolean[] = [];
/** r14-sp: while set, the database refuses every write of its data (not the undo log); `tried` names each refused write. */
let refuseAll = false;
let tried: string[] = [];

/**
 * The repository with a database that refuses the writes `refusals` names (patches and undo entry in one transaction) – since
 * r14-sp every data write of the interface, so each way outside stageAction meets it (refuseAll).
 */
function refusing(repo: Repository): Repository {
  const refuse = (what: string) => {
    if (refuseAll) {
      tried.push(what);
      throw new Error('QuotaExceededError: Speicher voll');
    }
    if (refusals.shift()) throw new Error('QuotaExceededError: Speicher voll');
  };
  const guarded = <A extends unknown[]>(what: string, write: (...a: A) => Promise<void>) => async (...a: A) => {
    refuse(what);
    await write(...a);
  };
  return {
    ...repo,
    applyPatches: guarded('applyPatches', (p, u) => repo.applyPatches(p, u)),
    applyChangeSet: guarded('applyChangeSet', (cs, u) => repo.applyChangeSet(cs, u)),
    putItems: guarded('putItems', (i) => repo.putItems(i)),
    deleteItems: guarded('deleteItems', (i) => repo.deleteItems(i)),
    putColumns: guarded('putColumns', (c) => repo.putColumns(c)),
    deleteColumn: guarded('deleteColumn', (c) => repo.deleteColumn(c)),
    putTimeRanges: guarded('putTimeRanges', (t) => repo.putTimeRanges(t)),
    deleteTimeRange: guarded('deleteTimeRange', (t) => repo.deleteTimeRange(t)),
    putSettings: guarded('putSettings', (s) => repo.putSettings(s)),
    documents: {
      ...repo.documents,
      put: guarded('documents.put', (d) => repo.documents.put(d)),
      link: guarded('documents.link', (l) => repo.documents.link(l)),
      unlink: guarded('documents.unlink', (i, d) => repo.documents.unlink(i, d)),
      delete: guarded('documents.delete', (d) => repo.documents.delete(d)),
    },
  };
}

let db: Repository;
let item: Item;

beforeEach(async () => {
  vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  refusals = [];
  refuseAll = false;
  tried = [];
  db = createRepository(createDb(`write-retry-${n++}`));
  setRepositoryForTests(refusing(db));
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await state().init();
  item = await state().createItem({ title: 'Laufen', columnId: state().columns[0].id, week });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const titleInDb = async () => (await db.allItems()).find((i) => i.id === item.id)?.title;
const undoLabels = async () => (await db.undo.all()).map((e) => e.label);
const retitle = (title: string) => state().applyAction('Titel geändert', [{ itemId: item.id, before: { title: state().items[item.id].title }, after: { title } }]);

describe('write errors: once more, then the hint', () => {
  it('a write refused once goes through the second time – no hint', async () => {
    refusals = [true];
    expect(await retitle('Laufen 5 km')).toBe(true);
    expect(await titleInDb()).toBe('Laufen 5 km');
    expect(state().toast).toMatchObject({ text: 'Titel geändert', canUndo: true });
    expect(await undoLabels()).toEqual(['Aufgabe angelegt', 'Titel geändert']);
    expect(unsavedWriteCount()).toBe(0);
  });

  it('refused twice: the change stays on screen, the sticky hint stands, nothing in the undo log', async () => {
    refusals = [true, true];
    expect(await retitle('Laufen 5 km')).toBe(false);
    expect(state().items[item.id].title).toBe('Laufen 5 km');
    expect(await titleInDb()).toBe('Laufen');
    expect(state().toast).toMatchObject({ text: UNSAVED_TEXT, canUndo: false, sticky: true, action: { label: UNSAVED_RETRY } });
    expect(await undoLabels()).toEqual(['Aufgabe angelegt']);
    expect(unsavedWriteCount()).toBe(1);
  });

  it('„Erneut versuchen“ writes it and says „Gespeichert“; the change survives a restart', async () => {
    refusals = [true, true];
    await retitle('Laufen 5 km');
    state().toast?.action?.run();
    await writesSettled();
    expect(await titleInDb()).toBe('Laufen 5 km');
    expect(state().toast).toMatchObject({ text: SAVED_AGAIN_TEXT });
    expect(state().toast?.sticky).toBeUndefined();
    expect(unsavedWriteCount()).toBe(0);
    setRepositoryForTests(db);
    useAppStore.setState({ ready: false, toast: undefined });
    await state().init();
    expect(state().items[item.id].title).toBe('Laufen 5 km');
  });

  it('refused again on „Erneut versuchen“: the hint stands again, the write waits on', async () => {
    refusals = [true, true];
    await retitle('Laufen 5 km');
    refusals = [true];
    state().toast?.action?.run();
    await writesSettled();
    expect(await titleInDb()).toBe('Laufen');
    expect(state().toast).toMatchObject({ text: UNSAVED_TEXT, sticky: true });
    expect(unsavedWriteCount()).toBe(1);
  });

  it('the next write that goes through takes the waiting one along, with its own toast', async () => {
    refusals = [true, true];
    await retitle('Laufen 5 km');
    await state().applyAction('Notiz geändert', [{ itemId: item.id, before: { note: undefined }, after: { note: 'Park' } }]);
    const row = (await db.allItems()).find((i) => i.id === item.id);
    expect(row).toMatchObject({ title: 'Laufen 5 km', note: 'Park' });
    expect(unsavedWriteCount()).toBe(0);
    expect(state().toast).toMatchObject({ text: 'Notiz geändert' });
  });

  it('a retry writes what the screen shows now – never an older value over a later one (rebased)', async () => {
    // „A“ refused twice; „B“ itself goes through, taking „A“ along is refused – then the retry
    refusals = [true, true];
    await retitle('A');
    refusals = [false, true];
    expect(await retitle('B')).toBe(true);
    expect(await titleInDb()).toBe('B');
    expect(state().toast).toMatchObject({ text: UNSAVED_TEXT, sticky: true });
    state().toast?.action?.run();
    await writesSettled();
    expect(await titleInDb()).toBe('B');
    expect(unsavedWriteCount()).toBe(0);
    expect(await undoLabels()).toEqual(['Aufgabe angelegt', 'Titel geändert']);
  });

  // R14-GF14-B3: a later toast from a way outside stageAction (a renamed column, a sync message) hid the hint for good
  it('another toast stands for its time, then the hint comes back while a write waits', async () => {
    refusals = [true, true];
    await retitle('Laufen 5 km');
    state().showToast('Spalte umbenannt', true);
    expect(state().toast).toMatchObject({ text: 'Spalte umbenannt' });
    // its 5 s are over (ToastHost) or its action was pressed: the hint stands again
    state().dismissToast();
    expect(state().toast).toMatchObject({ text: UNSAVED_TEXT, sticky: true, action: { label: UNSAVED_RETRY } });
    // the hint itself goes by its action only; once nothing waits, a toast goes as before
    state().toast?.action?.run();
    await writesSettled();
    expect(state().toast).toMatchObject({ text: SAVED_AGAIN_TEXT });
    state().dismissToast();
    expect(state().toast).toBeUndefined();
  });

  it('a quiet action that takes the waiting write along answers the hint with „Gespeichert“', async () => {
    refusals = [true, true];
    await retitle('Laufen 5 km');
    expect(state().toast).toMatchObject({ text: UNSAVED_TEXT, sticky: true });
    await state().applyAction('Notiz geändert', [{ itemId: item.id, before: { note: undefined }, after: { note: 'Park' } }], false);
    expect((await db.allItems()).find((i) => i.id === item.id)).toMatchObject({ title: 'Laufen 5 km', note: 'Park' });
    expect(unsavedWriteCount()).toBe(0);
    expect(state().toast).toMatchObject({ text: SAVED_AGAIN_TEXT });
    expect(state().toast?.sticky).toBeUndefined();
  });
});

// r14-sp (Auftrag runde14-1.0.2-teil-a Paket SP requirements 2 and 4 (a); R14-L3): every way outside stageAction gets the same net –
// once more; refused twice, the change stays on screen, the hint stands, the database keeps its state; „Erneut versuchen“ brings
// the database to what the screen shows. Before, these ways threw at their callers (`void putColumn(…)`) and the screen and the
// database parted without a word until the next start.

const byId = <T extends { id: string }>(rows: Iterable<T>) => [...rows].sort((a, b) => a.id.localeCompare(b.id));
const linkKeys = (links: Iterable<{ itemId: string; documentId: string; sort: number }>) => [...links].map((l) => `${l.itemId}|${l.documentId}|${l.sort}`).sort();

/** What the screen shows: every table the store keeps in memory. */
function shown() {
  const s = state();
  return {
    items: byId(Object.values(s.items)),
    columns: byId(s.columns),
    timeRanges: byId(s.timeRanges),
    settings: s.settings,
    labels: byId(s.labels.values()),
    canvases: byId(s.canvases),
    cards: byId([...s.canvasCards.values()].flatMap((m) => [...m.values()])),
    recurrences: byId(s.recurrences.values()),
    days: byId(s.recurrenceDays.values()),
    links: linkKeys([...s.docLinks.values()].flat()),
    documents: [...s.docIndex.values()].map((d) => `${d.id}@${d.updatedAt}`).sort(),
    assets: byId(s.assets.values()),
  };
}

/** What the database holds, in the same shape. */
async function stored(): Promise<ReturnType<typeof shown>> {
  const meta = await db.loadMeta();
  return {
    items: byId(await db.allItems()),
    columns: byId(meta.columns),
    timeRanges: byId(meta.timeRanges),
    settings: meta.settings,
    labels: byId(await db.labels.list()),
    canvases: byId(await db.canvas.list()),
    cards: byId(await db.canvas.cards()),
    recurrences: byId(await db.recurrences.list()),
    days: byId(await db.recurrences.days()),
    links: linkKeys(await db.documents.linksAll()),
    documents: (await db.documents.list()).map((d) => `${d.id}@${d.updatedAt}`).sort(),
    assets: byId(await db.assets.list()),
  };
}

interface Way {
  way: string;
  prepare?: () => Promise<unknown>;
  act: () => Promise<unknown>;
}

const col = (i: number) => state().columns[i].id;
/** The card a way placed in `prepare` (pinboard ways). */
let card = '';
/** R14-SP-B3: a media record without its bytes (the bytes live in their own store), as a sync brings one. */
const ASSET_ID = `sha256-${'a'.repeat(64)}`;
const picture = () => ({ id: ASSET_ID, kind: 'image' as const, mime: 'image/jpeg', bytes: 2048, width: 640, height: 480, origin: { source: 'paste' as const, name: 'Tafel.jpg' }, createdAt: Date.now(), updatedAt: Date.now() });
/** A routine of the item (the ways of a series). */
const routine = () => state().createRecurrence(item.id, templatePattern('daily', TODAY));

/** The ways of the register in the evidence (docs/nachweise/runde14/r14-sp/README.md), each with a failing database. */
const WAYS: Way[] = [
  { way: 'Anlegen (createItem)', act: () => state().createItem({ title: 'Neu', columnId: col(1), week }) },
  { way: 'Löschen (deleteItem)', act: () => state().deleteItem(item.id) },
  {
    way: 'Löschen samt Pinnwand-Karte (deleteItem)',
    prepare: () => state().placeItemOnCanvas(DEFAULT_CANVAS_ID, item.id, 100, 100),
    act: () => state().deleteItem(item.id),
  },
  { way: 'Rückgängig eines Anlegens (Hook deleteItems)', act: () => state().undo() },
  { way: 'Rückgängig einer Löschung (Hook restoreItems)', prepare: () => state().deleteItem(item.id), act: () => state().undo() },
  { way: 'Kopieren (copyItem)', act: () => state().copyItem(item.id, 'cell') },
  { way: 'Spalte anlegen (putColumn)', act: () => state().putColumn({ id: 'spalte-neu', name: 'Neue Spalte', colorKey: 'blue', order: state().columns.length, createdAt: Date.now(), updatedAt: Date.now() }) },
  { way: 'Spalte umbenennen (putColumn)', act: () => state().putColumn({ ...state().columns[0], name: 'Laufen & Co', updatedAt: Date.now() }) },
  { way: 'Spalte löschen (deleteColumn)', act: () => state().deleteColumn(col(1)) },
  { way: 'Spalte löschen, Elemente verschoben (deleteColumn)', act: () => state().deleteColumn(col(0), col(1)) },
  { way: 'Spaltenfarbe (setColumnColor)', act: () => state().setColumnColor(col(0), 'red') },
  { way: 'Spalte verschieben (moveColumn)', act: () => state().moveColumn(col(0), 2) },
  { way: 'Rückgängig der Spaltenfarbe (Hook setColumnFields)', prepare: () => state().setColumnColor(col(0), 'red'), act: () => state().undo() },
  { way: 'Fächer (setColumnSlots)', act: () => state().setColumnSlots(col(0), [{ id: 'uni', label: 'Uni' }, { id: 'arbeit', label: 'Arbeit' }], 'Fächer: Eigene', 'free') },
  { way: 'Zeitbereich ändern (updateTimeRanges)', act: () => state().updateTimeRanges([{ ...state().timeRanges[0], name: 'Früh' }], 'Zeitbereich geändert') },
  { way: 'Zeitbereich löschen (deleteTimeRange)', act: () => state().deleteTimeRange(state().timeRanges[0].id) },
  { way: 'Rückgängig einer Zeitbereich-Löschung (Hook restoreMeta)', prepare: () => state().deleteTimeRange(state().timeRanges[0].id), act: () => state().undo() },
  { way: 'Kategorie (createLabel)', act: () => state().createLabel(col(0), { name: 'Prüfung' }) },
  { way: 'Einstellung (updateSettings)', act: () => state().updateSettings({ hideDone: true }) },
  { way: 'Pinnwand-Karte anlegen (createNoteOnCanvas)', act: () => state().createNoteOnCanvas(DEFAULT_CANVAS_ID, 40, 40) },
  {
    way: 'Pinnwand-Karte verschieben (moveCards)',
    prepare: async () => {
      card = (await state().placeItemOnCanvas(DEFAULT_CANVAS_ID, item.id, 100, 100))!.cardId;
    },
    act: () => state().moveCards([card], { x: 40, y: 0 }),
  },
  { way: 'Routine (createRecurrence)', act: () => state().createRecurrence(item.id, templatePattern('daily', TODAY)) },
  {
    way: 'Routine: Tag abhaken (toggleRecurringDay)',
    prepare: () => state().createRecurrence(item.id, templatePattern('daily', TODAY), { counts: true }),
    act: () => state().toggleRecurringDay(state().items[item.id].recurrenceId!, TODAY),
  },
  {
    way: 'Routine: Wochenelemente (ensureRecurringWeeks)',
    prepare: () => state().createRecurrence(item.id, templatePattern('daily', TODAY)),
    act: () => {
      state().refreshToday(new Date(2026, 10, 20, 12, 0, 0));
      return state().ensureRecurringWeeks();
    },
  },
  { way: 'Dokument anlegen und anhängen (createDocument)', act: () => state().createDocument({ kind: 'document', title: 'Plan', linkTo: item.id }) },
  {
    way: 'Dokument umbenennen (editFields)',
    prepare: async () => {
      card = (await state().createDocument({ kind: 'document', title: 'Plan', linkTo: item.id }))!;
    },
    act: () => state().renameDocument(card, 'Plan B'),
  },
  {
    way: 'Dokument löschen (deleteDocument)',
    prepare: async () => {
      card = (await state().createDocument({ kind: 'document', title: 'Plan', linkTo: item.id }))!;
    },
    act: () => state().deleteDocument(card),
  },
  {
    way: 'Dokument anhängen (linkDocument)',
    prepare: async () => {
      card = (await state().createDocument({ kind: 'document', title: 'Plan' }))!;
    },
    act: () => state().linkDocument(item.id, card),
  },
  {
    way: 'Dokument abhängen (unlinkDocument)',
    prepare: async () => {
      card = (await state().createDocument({ kind: 'document', title: 'Plan', linkTo: item.id }))!;
    },
    act: () => state().unlinkDocument(item.id, card),
  },
  {
    way: 'Dokument verschieben (moveDocument)',
    prepare: async () => {
      card = (await state().createDocument({ kind: 'document', title: 'Plan', linkTo: item.id }))!;
      await state().createItem({ title: 'Ziel', columnId: col(0), week, id: 'ziel' });
    },
    act: () => state().moveDocument(item.id, 'ziel', card),
  },
  {
    way: 'Dokumente umsortieren (reorderItemDocuments)',
    prepare: async () => {
      card = (await state().createDocument({ kind: 'document', title: 'Eins', linkTo: item.id }))!;
      await state().createDocument({ kind: 'document', title: 'Zwei', linkTo: item.id });
    },
    act: () => state().reorderItemDocuments(item.id, [...(state().docLinks.get(item.id) ?? [])].reverse().map((l) => l.documentId)),
  },
  {
    way: 'Dokument duplizieren (duplicateDocument)',
    prepare: async () => {
      card = (await state().createDocument({ kind: 'document', title: 'Plan' }))!;
    },
    act: () => state().duplicateDocument(card),
  },
  { way: 'Dokumente importieren (importDocuments)', act: () => state().importDocuments([{ title: 'Datei', markdown: '# Datei' }]) },
  // R14-SP-B3: the ways with a write site of their own or an own branch of a shared one
  {
    way: 'Notiz als Aufgabe (noteToItem)',
    prepare: async () => {
      card = (await state().createNoteFromText(DEFAULT_CANVAS_ID, 'Einkaufen\n- Milch', 96, 208))!.cardId;
    },
    act: () => state().noteToItem(card, col(1)),
  },
  { way: 'Medien-Datensatz ohne Bytes (putAssets)', act: () => state().putAssets([picture()]) },
  { way: 'Bildbeschreibung (setAssetAlt)', prepare: () => state().putAssets([picture()]), act: () => state().setAssetAlt(ASSET_ID, 'Tafel im Hörsaal') },
  {
    way: 'Dokumentfarbe (setDocumentColor)',
    prepare: async () => {
      card = (await state().createDocument({ kind: 'document', title: 'Plan', linkTo: item.id }))!;
    },
    act: () => state().setDocumentColor(card, 'red'),
  },
  {
    way: 'Dokumente übernehmen (adoptDocuments)',
    prepare: async () => {
      await state().createDocument({ kind: 'document', title: 'Plan', linkTo: item.id });
      await state().createItem({ title: 'Ziel', columnId: col(0), week, id: 'ziel' });
    },
    act: () => state().adoptDocuments(item.id, 'ziel'),
  },
  {
    way: 'Kategorie umbenennen (updateLabel)',
    prepare: async () => {
      card = (await state().createLabel(col(0), { name: 'Prüfung' }))!.id;
    },
    act: () => state().updateLabel(card, { name: 'Klausur' }),
  },
  {
    way: 'Kategorie entfernen (deleteLabel)',
    prepare: async () => {
      card = (await state().createLabel(col(0), { name: 'Prüfung' }))!.id;
    },
    act: () => state().deleteLabel(card),
  },
  { way: 'Routine ändern (setRecurrenceFields)', prepare: routine, act: () => state().setRecurrenceFields(state().items[item.id].recurrenceId!, { counts: true }) },
  {
    way: 'Routine beenden (deleteRecurring „endFrom“)',
    // „Ab hier beenden“ of a later week's item: the series ends the day before, the later week items go
    prepare: async () => {
      await routine();
      state().refreshToday(new Date(2026, 9, 21, 12, 0, 0));
      await state().ensureRecurringWeeks();
    },
    act: () => state().deleteRecurring(weekItemId(state().items[item.id].recurrenceId!, addWeeks(week, 2)), 'endFrom'),
  },
  { way: 'Routine löschen (deleteRecurring „whole“)', prepare: routine, act: () => state().deleteRecurring(item.id, 'whole') },
  { way: 'Rückgängig einer Feldänderung (Hook applyPatches)', prepare: () => retitle('Laufen 5 km'), act: () => state().undo() },
  { way: 'Wiederholen eines Anlegens (Hook restoreCreated)', prepare: () => state().undo(), act: () => state().redo() },
  {
    way: 'Wiederholen einer Spalten-Löschung (Hook deleteMeta)',
    prepare: async () => {
      await state().deleteColumn(col(1));
      await state().undo();
    },
    act: () => state().redo(),
  },
  { way: 'Rückgängig einer Spalten-Löschung (Hook restoreMeta, restoreColumns)', prepare: () => state().deleteColumn(col(1)), act: () => state().undo() },
  {
    way: 'Wiederholen einer Zeitbereich-Löschung (Hook deleteMeta)',
    prepare: async () => {
      await state().deleteTimeRange(state().timeRanges[0].id);
      await state().undo();
    },
    act: () => state().redo(),
  },
  {
    way: 'Rückgängig eines Zeitbereichs (Hook setTimeRanges)',
    prepare: () => state().updateTimeRanges([{ ...state().timeRanges[0], name: 'Früh' }], 'Zeitbereich geändert'),
    act: () => state().undo(),
  },
  {
    way: 'Rückgängig einer Löschung samt Pinnwand-Karte (applyDeleteWithCards)',
    prepare: async () => {
      await state().placeItemOnCanvas(DEFAULT_CANVAS_ID, item.id, 100, 100);
      await state().deleteItem(item.id);
    },
    act: () => state().undo(),
  },
  {
    way: 'Import zusammenführen (stageDataDiff ohne Abgleich)',
    act: async () => {
      const bundle = JSON.parse(await state().exportJson()) as { items: Item[] };
      bundle.items.push({ ...item, id: 'importiert', title: 'Importiert', sortKey: 'b0' });
      return state().mergeImportJson(JSON.stringify(bundle));
    },
  },
];

describe('r14-sp: the same net on every way outside stageAction', () => {
  it.each(WAYS)('$way: once more, then the hint; „Erneut versuchen“ writes what the screen shows', async ({ prepare, act }) => {
    await prepare?.();
    await writesSettled();
    state().dismissToast();
    const before = await stored();
    expect(before).toEqual(shown());
    refuseAll = true;
    await act();
    await writesSettled();
    // once more: the first refused write was tried a second time before the hint came
    expect(tried.length).toBeGreaterThanOrEqual(2);
    expect(tried[1]).toBe(tried[0]);
    expect(state().toast).toMatchObject({ text: UNSAVED_TEXT, sticky: true, action: { label: UNSAVED_RETRY } });
    expect(unsavedWriteCount()).toBeGreaterThan(0);
    // the change stays on screen, the database keeps its state – they part only visibly, never silently
    const screen = shown();
    expect(screen).not.toEqual(before);
    expect(await stored()).toEqual(before);
    refuseAll = false;
    state().toast?.action?.run();
    await writesSettled();
    expect(state().toast).toMatchObject({ text: SAVED_AGAIN_TEXT });
    expect(unsavedWriteCount()).toBe(0);
    expect(shown()).toEqual(screen);
    expect(await stored()).toEqual(screen);
  });

  it('a way refused once goes through the second time – no hint, nothing waits', async () => {
    refusals = [true];
    await state().putColumn({ ...state().columns[0], name: 'Laufen & Co', updatedAt: Date.now() });
    expect((await db.loadMeta()).columns.find((c) => c.id === col(0))?.name).toBe('Laufen & Co');
    expect(state().toast?.text).not.toBe(UNSAVED_TEXT);
    expect(unsavedWriteCount()).toBe(0);
  });

  it('a later write of another way that goes through takes the waiting one along („Gespeichert“)', async () => {
    refuseAll = true;
    await state().putColumn({ ...state().columns[0], name: 'Laufen & Co', updatedAt: Date.now() });
    expect(state().toast).toMatchObject({ text: UNSAVED_TEXT, sticky: true });
    refuseAll = false;
    await state().updateSettings({ hideDone: true });
    await writesSettled();
    expect(unsavedWriteCount()).toBe(0);
    expect(state().toast).toMatchObject({ text: SAVED_AGAIN_TEXT });
    expect(await stored()).toEqual(shown());
  });

  // R14-SP-B2: the text save read the database's row (the old title) and wrote it with the text; the retry then dropped the
  // waiting row, since its revision was no longer the index's – the rename was gone, „Gespeichert“ said otherwise
  for (const refused of [false, true]) {
    it(`a document renamed${refused ? ' (held)' : ''}, then its text saved, then „Erneut versuchen“: the new name and the text stand`, async () => {
      const id = (await state().createDocument({ kind: 'document', title: 'Plan', linkTo: item.id }))!;
      await writesSettled();
      refuseAll = refused;
      await state().renameDocument(id, 'Plan B');
      await writesSettled();
      expect(unsavedWriteCount() > 0).toBe(refused);
      refuseAll = false;
      expect(await state().saveDocumentText(id, 'Neuer Text', state().docIndex.get(id)?.updatedAt)).toMatchObject({ ok: true });
      await writesSettled();
      if (refused) {
        if (state().toast?.text !== UNSAVED_TEXT) state().dismissToast();
        state().toast?.action?.run();
        await writesSettled();
      }
      const row = await db.documents.get(id);
      expect({ screen: state().docIndex.get(id)?.title, db: row?.title, text: row?.markdown, waiting: unsavedWriteCount() }).toEqual({ screen: 'Plan B', db: 'Plan B', text: 'Neuer Text', waiting: 0 });
      expect(await stored()).toEqual(shown());
    });
  }

  it('text typed into a document whose creation waits: the save writes the creation first, then the text', async () => {
    refuseAll = true;
    const id = (await state().createDocument({ kind: 'document', title: 'Entwurf' }))!;
    await writesSettled();
    expect(unsavedWriteCount()).toBeGreaterThan(0);
    refuseAll = false;
    expect(await state().saveDocumentText(id, 'Erste Zeile', state().docIndex.get(id)?.updatedAt)).toMatchObject({ ok: true });
    await writesSettled();
    expect(await db.documents.get(id)).toMatchObject({ title: 'Entwurf', markdown: 'Erste Zeile' });
    if (state().toast?.text !== UNSAVED_TEXT) state().dismissToast();
    state().toast?.action?.run();
    await writesSettled();
    expect(unsavedWriteCount()).toBe(0);
    expect(await stored()).toEqual(shown());
  });
});
