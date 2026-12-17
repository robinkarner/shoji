// The tab's last save when another tab lifts the database (r14-wn3, Paket WN3 requirement 1, RV-W34-3; src/ui/state/liftSave.ts
// with db.ts watchVersionChange): the real store over a real Dexie database (fake-indexeddb), another connection lifts it to a later
// data stage. A write of an action still in the write chain lands before the close (a slow database: 2.5 s, longer than the 2 s
// W3 waited); a write the database refuses is tried once more and, refused again, named under „Nicht gespeichert“; a write queued
// past the bound fails on the closed database and is named too – never lost without a word. The words: unsavedNames.test.ts.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isoWeekOf } from '../../src/core/domain/isoWeek';
import type { Item } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { type AppDb, createDb, DB_VERSION, watchVersionChange } from '../../src/core/store/db';
import type { Repository } from '../../src/core/store/repository';
import { setRepositoryForTests, unsavedChangeNames, unsavedWriteCount, useAppStore, writesSettled } from '../../src/ui/state/appStore';
import { saveBeforeLift, unsavedAfterLift } from '../../src/ui/state/liftSave';
import { registerOpenDraft } from '../../src/ui/state/openDrafts';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

const week = isoWeekOf('2026-10-09');
const state = () => useAppStore.getState();
let n = 0;

/**
 * How the database behaves for an action's patches and for the rewrite of held writes („Erneut versuchen“ writes a change set):
 * `delayMs` before each write, `refuse` throws instead of writing.
 */
let slow = { delayMs: 0, refuse: false };

function withDatabase(repo: Repository): Repository {
  const behave = async () => {
    if (slow.delayMs) await new Promise((resolve) => setTimeout(resolve, slow.delayMs));
    if (slow.refuse) throw new Error('QuotaExceededError: Speicher voll');
  };
  return {
    ...repo,
    async applyPatches(patches, undo) {
      await behave();
      await repo.applyPatches(patches, undo);
    },
    async applyChangeSet(cs, undo) {
      await behave();
      await repo.applyChangeSet(cs, undo);
    },
  };
}

let name: string;
let appDb: AppDb;
let item: Item;

beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  slow = { delayMs: 0, refuse: false };
  name = `lift-save-${Date.now()}-${n++}`;
  appDb = createDb(name);
  setRepositoryForTests(withDatabase(createRepository(appDb)));
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await state().init();
  item = await state().createItem({ title: 'Laufen', columnId: state().columns[0].id, week });
});
afterEach(() => {
  appDb.close();
  vi.restoreAllMocks();
});

const retitle = (title: string) => state().applyAction('Titel geändert', [{ itemId: item.id, before: { title: state().items[item.id].title }, after: { title } }]);

/** Another tab lifts the database to the next data stage; resolves once the lift went through (this tab closed it). */
function liftFromOtherTab(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, (DB_VERSION + 1) * 10);
    req.onupgradeneeded = () => req.result.createObjectStore('zukunft');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** The item's title as the lifted database holds it. */
function titleIn(conn: IDBDatabase, id: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    const get = conn.transaction('items').objectStore('items').get(id);
    get.onsuccess = () => resolve((get.result as Item | undefined)?.title);
  });
}

/** This tab watches its database as DbGate does; `closed` collects the outcomes. */
function watch(saveMs?: number): { timedOut: boolean }[] {
  const closed: { timedOut: boolean }[] = [];
  watchVersionChange(appDb, DB_VERSION, { beforeClose: saveBeforeLift, onClosed: (o) => closed.push(o) }, saveMs);
  return closed;
}

describe('Hebung durch einen anderen Tab: erst alles schreiben, dann schließen (RV-W34-3)', () => {
  it('eine Aktion, deren Schreiben noch läuft (2,5 s), landet vor dem Schließen in der Datenbank', async () => {
    const closed = watch();
    slow = { delayMs: 2500, refuse: false };
    const done = retitle('Laufen 5 km');
    const lifted = await liftFromOtherTab();
    expect(await done).toBe(true);
    expect(closed).toEqual([{ timedOut: false }]);
    expect(await titleIn(lifted, item.id)).toBe('Laufen 5 km');
    expect(await unsavedAfterLift()).toEqual({ unsaved: [], pending: false });
    lifted.close();
  });

  it('ein abgelehntes Schreiben wird vor dem Schließen noch einmal versucht – geht es durch, fehlt nichts', async () => {
    slow = { delayMs: 0, refuse: true };
    expect(await retitle('Laufen 5 km')).toBe(false);
    expect(unsavedWriteCount()).toBe(1);
    const closed = watch();
    slow = { delayMs: 0, refuse: false }; // the database lets go meanwhile
    const lifted = await liftFromOtherTab();
    expect(closed).toEqual([{ timedOut: false }]);
    expect(await titleIn(lifted, item.id)).toBe('Laufen 5 km');
    expect(unsavedWriteCount()).toBe(0);
    expect(await unsavedAfterLift()).toEqual({ unsaved: [], pending: false });
    lifted.close();
  });

  it('bleibt es abgelehnt, steht es unter „Nicht gespeichert“ mit seinem Titel', async () => {
    slow = { delayMs: 0, refuse: true };
    await retitle('Laufen 5 km');
    const closed = watch();
    const lifted = await liftFromOtherTab();
    expect(closed).toEqual([{ timedOut: false }]);
    expect(await titleIn(lifted, item.id)).toBe('Laufen');
    expect(await unsavedAfterLift()).toEqual({ unsaved: ['„Laufen 5 km“: Titel'], pending: false });
    lifted.close();
  });

  it('nach der Frist: was noch in der Kette stand, scheitert an der geschlossenen Datenbank und steht unter „Nicht gespeichert“', async () => {
    const closed = watch(200);
    slow = { delayMs: 800, refuse: false };
    const done = retitle('Laufen 10 km');
    const lifted = await liftFromOtherTab();
    expect(closed).toEqual([{ timedOut: true }]);
    expect(await done).toBe(false);
    expect(await titleIn(lifted, item.id)).toBe('Laufen');
    expect(await unsavedAfterLift()).toEqual({ unsaved: ['„Laufen 10 km“: Titel'], pending: false });
    await writesSettled();
    expect(unsavedChangeNames()).toEqual(['„Laufen 10 km“: Titel']);
    lifted.close();
  });

  it('Obergrenze nach dem Schließen: läuft ein Schreiben noch, nennt die Meldung es als „noch offen“ statt zu warten', async () => {
    const closed = watch(100);
    slow = { delayMs: 1500, refuse: false };
    void retitle('Laufen 20 km');
    const lifted = await liftFromOtherTab();
    expect(closed).toEqual([{ timedOut: true }]);
    const t0 = Date.now();
    expect(await unsavedAfterLift(200)).toEqual({ unsaved: [], pending: true });
    expect(Date.now() - t0).toBeLessThan(1000);
    await writesSettled();
    lifted.close();
  });
});

/** The document's text as the lifted database holds it. */
function markdownIn(conn: IDBDatabase, id: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    const get = conn.transaction('documents').objectStore('documents').get(id);
    get.onsuccess = () => resolve((get.result as { markdown?: string } | undefined)?.markdown);
  });
}

// r14-wn3 Nachbesserung (R14-WN3-B1): Querweg Heben × open draft – the document editor's pending text is an open draft
// (DocumentEditor registers its flush, tests/components/DocumentEditor.test.tsx); here the store's side of the same way
describe('Hebung durch einen anderen Tab: offene Entwürfe (R14-WN3-B1)', () => {
  let doc: string;
  let offDraft: (() => void) | undefined;
  /** What the open field holds and has not saved yet; its saver writes it as the editor's flush does, once. */
  let typed: string | undefined;
  beforeEach(async () => {
    doc = (await state().createDocument({ kind: 'document', markdown: 'Milch Brot' }))!;
    typed = undefined;
    offDraft = registerOpenDraft(() => {
      if (typed === undefined) return;
      const text = typed;
      typed = undefined;
      void state().saveDocumentText(doc, text, state().docIndex.get(doc)?.updatedAt);
    });
  });
  afterEach(() => offDraft?.());

  it('eben im Dokument getippt (Autosave steht noch aus): der Text landet vor dem Schließen in der Datenbank', async () => {
    const closed = watch();
    typed = 'Milch Brot Butter';
    const lifted = await liftFromOtherTab();
    expect(closed).toEqual([{ timedOut: false }]);
    expect(await markdownIn(lifted, doc)).toBe('Milch Brot Butter');
    expect(await unsavedAfterLift()).toEqual({ unsaved: [], pending: false });
    lifted.close();
  });

  it('erst nach dem Schließen getippt: scheitert an der geschlossenen Datenbank und steht als „Dokument …: Text“ unter „Nicht gespeichert“', async () => {
    const closed = watch();
    const lifted = await liftFromOtherTab();
    expect(closed).toEqual([{ timedOut: false }]);
    typed = 'Milch Brot Käse'; // typed while the tab saved, after its saveOpenDrafts
    const title = state().docIndex.get(doc)?.title;
    expect(await unsavedAfterLift()).toEqual({ unsaved: [`Dokument „${title}“: Text`], pending: false });
    expect(await markdownIn(lifted, doc)).toBe('Milch Brot');
    lifted.close();
  });
});
