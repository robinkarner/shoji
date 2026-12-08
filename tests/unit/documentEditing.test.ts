// Editing documents (r12c/p15b requirement 3, rest after the early check): text versions over the undo log – one entry per
// editing session (textSession.ts: blur, switch, Esc, 30 s without input), undo and redo with the base check (a text changed by a
// sync meanwhile gets a conflict copy, never overwritten), also after a reload; a document created by typing (quiet create) is
// one entry „Dokument angelegt“ with its link; ticking a task in a reading instance lets the writer save first; the preload
// store (at most 8 entries besides the held ones, newest text after every write); the writer role; unsaved drafts after a failed
// save; the toast of an item deletion; and the size of the undo log after 50 text entries (Nachweis).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isoWeekOf } from '../../src/core/domain/isoWeek';
import { appendConflictCopy } from '../../src/core/domain/markdownTasks';
import { TEXT_SESSION_IDLE_MS, textSessionDeadline, textSessionEntry, textSessionStep } from '../../src/core/domain/textSession';
import type { Document, Item } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { Repository } from '../../src/core/store/repository';
import { documentLoad } from '../../src/core/store/seed';
import { serializeUndoPayload } from '../../src/core/store/undo';
import type { SyncDataDiff } from '../../src/core/sync/materialize';
import { deletedItemToast, getRepository, setRepositoryForTests, useAppStore, writesSettled } from '../../src/ui/state/appStore';
import { PRELOAD_MAX } from '../../src/ui/state/documentSlice';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

let n = 0;
const week = isoWeekOf('2026-10-09');
const state = () => useAppStore.getState();
const LABEL = 'dieses Gerät, 2026-10-09 12:00';

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0));
});
afterEach(() => {
  vi.useRealTimers();
});

async function startStore(repo: Repository): Promise<void> {
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await state().init();
}
const freshStore = () => startStore(createRepository(createDb(`edit-${n++}`)));
const reload = () => startStore(getRepository());

async function oneItem(title = 'A'): Promise<Item> {
  return state().createItem({ title, columnId: state().columns[0].id, week });
}

const stored = async (id: string) => (await getRepository().documents.get(id))?.markdown;
const revision = (id: string) => state().docIndex.get(id)!.updatedAt;
const emptyDiff = (): SyncDataDiff => {
  const table = () => ({ put: [], remove: [] });
  return { columns: table(), timeRanges: table(), items: table(), documents: table(), itemDocuments: table(), canvases: table(), canvasCards: table(), assets: table(), labels: table(), recurrences: table(), recurrenceDays: table(), canvasEdges: table(), settings: {}, changes: 0 };
};

describe('textSession (core): when an editing session ends, and its entry', () => {
  it('input continues the session of the same document within 30 s; another document or the idle time ends it', () => {
    let step = textSessionStep(undefined, { type: 'input', docId: 'a', at: 1000 });
    expect(step).toEqual({ session: { docId: 'a', lastInputAt: 1000 } });
    step = textSessionStep(step.session, { type: 'input', docId: 'a', at: 1000 + TEXT_SESSION_IDLE_MS - 1 });
    expect(step.ended).toBeUndefined();
    expect(textSessionDeadline(step.session!)).toBe(1000 + 2 * TEXT_SESSION_IDLE_MS - 1);
    const idle = textSessionStep(step.session, { type: 'input', docId: 'a', at: textSessionDeadline(step.session!) });
    expect(idle).toEqual({ session: { docId: 'a', lastInputAt: textSessionDeadline(step.session!) }, ended: 'idle' });
    const other = textSessionStep(step.session, { type: 'input', docId: 'b', at: 5000 });
    expect(other).toEqual({ session: { docId: 'b', lastInputAt: 5000 }, ended: 'switch' });
  });

  it('blur, switch and Esc end it (only for its own document when one is named); a tick ends it after 30 s', () => {
    const open = { docId: 'a', lastInputAt: 0 };
    expect(textSessionStep(open, { type: 'blur' })).toEqual({ session: undefined, ended: 'blur' });
    expect(textSessionStep(open, { type: 'escape', docId: 'a' })).toEqual({ session: undefined, ended: 'escape' });
    expect(textSessionStep(open, { type: 'switch', docId: 'b' })).toEqual({ session: open });
    expect(textSessionStep(undefined, { type: 'blur' })).toEqual({ session: undefined });
    expect(textSessionStep(open, { type: 'tick', at: TEXT_SESSION_IDLE_MS - 1 })).toEqual({ session: open });
    expect(textSessionStep(open, { type: 'tick', at: TEXT_SESSION_IDLE_MS })).toEqual({ session: undefined, ended: 'idle' });
  });

  it('the entry: „Text bearbeitet: <Titel>“ with both versions; a creation with its link; nothing when the text stayed', () => {
    const before: Document = { id: 'd', title: '', markdown: '# Plan\nalt', kind: 'document', createdAt: 1, updatedAt: 1 };
    const after = { ...before, markdown: '# Plan\nneu', updatedAt: 2 };
    const entry = textSessionEntry({ id: 'e', at: 3, before, after, view: 'calendar' })!;
    expect(entry).toMatchObject({ label: 'Text bearbeitet: Plan', patches: [], view: 'calendar' });
    expect(entry.documents).toEqual([{ id: 'd', before, after }]);
    expect(textSessionEntry({ id: 'e', at: 3, before, after: { ...before, updatedAt: 5 } })).toBeUndefined();
    const link = { itemId: 'i', documentId: 'd', sort: 0 };
    const created = textSessionEntry({ id: 'e', at: 3, before: null, after, link })!;
    expect(created.label).toBe('Dokument angelegt: Plan');
    expect(created.documents?.[0].before).toBeNull();
    expect(created.documentLinks).toEqual([{ id: 'i|d', before: null, after: link }]);
  });
});

describe('text versions over the undo log (one entry per editing session)', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('many autosaves, then blur: one entry with the text before and after; undo and redo – also after a reload', async () => {
    const id = (await state().createDocument({ kind: 'document', title: 'Plan', markdown: 'eins' }))!;
    const entries = (await getRepository().undo.all()).length;
    await state().preloadDocument(id); // the editor's load
    for (const t of ['eins z', 'eins zw', 'eins zwei']) expect(await state().saveDocumentText(id, t, revision(id))).toEqual({ ok: true });
    expect((await getRepository().undo.all()).length).toBe(entries); // no entry per autosave
    state().endTextSession(id, 'blur');
    await writesSettled(); // the entry is written behind the last save
    const log = await getRepository().undo.all();
    expect(log).toHaveLength(entries + 1);
    expect(log.at(-1)).toMatchObject({ label: 'Text bearbeitet: Plan', patches: [] });
    expect(log.at(-1)?.documents?.[0]).toMatchObject({ before: { markdown: 'eins' }, after: { markdown: 'eins zwei' } });
    await state().undo();
    expect(await stored(id)).toBe('eins');
    expect(state().toast?.text).toBe('Rückgängig: Text bearbeitet: Plan');
    await state().redo();
    expect(await stored(id)).toBe('eins zwei');
    await reload();
    await state().undo();
    expect(await stored(id)).toBe('eins');
    await state().redo();
    expect(await stored(id)).toBe('eins zwei');
  });

  it('a session ends after 30 s without input (fake timers), on Esc and on a switch to another document', async () => {
    const a = (await state().createDocument({ kind: 'document', markdown: 'a' }))!;
    const b = (await state().createDocument({ kind: 'document', markdown: 'b' }))!;
    const count = async () => (await getRepository().undo.all()).length;
    const base = await count();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0));
    await state().saveDocumentText(a, 'a1', revision(a));
    await vi.advanceTimersByTimeAsync(TEXT_SESSION_IDLE_MS - 10);
    await state().saveDocumentText(a, 'a2', revision(a)); // within the idle time: the same session
    await vi.advanceTimersByTimeAsync(TEXT_SESSION_IDLE_MS - 10);
    expect(await count()).toBe(base);
    await vi.advanceTimersByTimeAsync(20);
    expect(await count()).toBe(base + 1); // idle
    await state().saveDocumentText(a, 'a3', revision(a));
    await state().saveDocumentText(b, 'b1', revision(b)); // switch
    await vi.advanceTimersByTimeAsync(0);
    expect(await count()).toBe(base + 2);
    state().endTextSession(b, 'escape');
    await vi.advanceTimersByTimeAsync(0);
    expect(await count()).toBe(base + 3);
    expect((await getRepository().undo.all()).slice(-3).map((e) => e.documents?.[0].after?.markdown)).toEqual(['a2', 'a3', 'b1']);
  });

  it('undo after a sync changed the text: the synced text stays, the earlier version stands as a conflict copy below it', async () => {
    const id = (await state().createDocument({ kind: 'document', title: 'Notiz', markdown: 'v1' }))!;
    await state().preloadDocument(id);
    await state().saveDocumentText(id, 'v2', revision(id));
    state().endTextSession(id, 'blur');
    await writesSettled();
    await reload(); // the revisions of the session are forgotten: v2 counts as stored, not as ours
    const doc = (await getRepository().documents.get(id))!;
    const diff = emptyDiff();
    diff.documents.put = [{ ...doc, markdown: 'v3 von B', updatedAt: doc.updatedAt + 10 }];
    diff.changes = 1;
    await state().applySyncDiff(diff);
    await state().undo();
    expect(await stored(id)).toBe(appendConflictCopy('v3 von B', 'v1', LABEL));
    expect(state().toast?.text).toBe('Rückgängig: Text bearbeitet: Notiz · Text inzwischen geändert, frühere Fassung als Konfliktkopie darunter');
  });

  it('a document created by typing (quiet): no entry of its own, the session is one entry „Dokument angelegt“ – undo removes document and link', async () => {
    const item = await oneItem('Laufen');
    const before = (await getRepository().undo.all()).length;
    expect(await state().createDocument({ id: 'doc-neu', kind: 'document', markdown: '# Lauf', linkTo: item.id, quiet: true })).toBe('doc-neu');
    expect(state().toast?.text).not.toBe('Dokument angelegt');
    expect(await state().saveDocumentText('doc-neu', '# Lauf\n5 km', revision('doc-neu'))).toEqual({ ok: true });
    expect((await getRepository().undo.all()).length).toBe(before);
    state().endTextSession('doc-neu', 'blur');
    await writesSettled();
    expect((await getRepository().undo.all()).at(-1)).toMatchObject({ label: 'Dokument angelegt: Lauf' });
    await state().undo();
    expect(await getRepository().documents.get('doc-neu')).toBeUndefined();
    expect(state().docLinks.get(item.id)).toBeUndefined();
    await state().redo();
    expect(await stored('doc-neu')).toBe('# Lauf\n5 km');
    expect(state().docLinks.get(item.id)?.map((l) => l.documentId)).toEqual(['doc-neu']);
  });

  it('a ticked task is one entry and lands in the newest text: the writer elsewhere saves its pending text first', async () => {
    const id = (await state().createDocument({ kind: 'document', markdown: '- [ ] a\n- [ ] b' }))!;
    await state().preloadDocument(id);
    // writer instance with a pending draft (not saved yet)
    let pending: string | undefined = '- [ ] a\n- [ ] b\nneu getippt';
    state().claimDocumentWriter(id, 'w', () => {
      if (pending === undefined) return;
      void state().saveDocumentText(id, pending, revision(id));
      pending = undefined;
    });
    expect(state().documentWriter).toEqual({ docId: id, instanceKey: 'w' });
    const before = (await getRepository().undo.all()).length;
    // the reading instance ticks on the text it shows (without the draft)
    expect(await state().toggleDocumentTask(id, 1, true, '- [ ] a\n- [ ] b')).toEqual({ ok: true });
    expect(await stored(id)).toBe('- [ ] a\n- [x] b\nneu getippt');
    expect(state().peekDocument(id)?.markdown).toBe('- [ ] a\n- [x] b\nneu getippt');
    const log = await getRepository().undo.all();
    expect(log).toHaveLength(before + 1);
    expect(log.at(-1)?.documents?.[0]).toMatchObject({ before: { markdown: '- [ ] a\n- [ ] b' }, after: { markdown: '- [ ] a\n- [x] b\nneu getippt' } });
    // a second claim hands the role over (the first one saves before)
    let flushed = 0;
    state().claimDocumentWriter(id, 'x', () => (flushed += 1));
    state().claimDocumentWriter(id, 'w', () => undefined);
    expect(flushed).toBe(1);
    state().releaseDocumentWriter(id, 'x'); // not the writer: nothing changes
    expect(state().documentWriter).toEqual({ docId: id, instanceKey: 'w' });
    state().releaseDocumentWriter(id, 'w');
    expect(state().documentWriter).toBeUndefined();
  });
});

describe('preload store, unsaved drafts, item deletion', () => {
  beforeEach(async () => {
    await freshStore();
  });

  it('a selection reads the first document of its item; the store keeps at most 8 besides those an editor holds; writes update it', async () => {
    const item = await oneItem();
    const docs = documentLoad(12, { now: Date.now(), large: 0 });
    await getRepository().applyChangeSet({ documents: docs, documentLinks: [{ itemId: item.id, documentId: docs[0].id, sort: 0 }] });
    await reload();
    expect(state().peekDocument(docs[0].id)).toBeUndefined();
    state().select(item.id);
    await state().preloadDocument(docs[0].id); // the same read the selection started
    expect(state().peekDocument(docs[0].id)?.markdown).toBe(docs[0].markdown);
    const release = state().retainDocument(docs[0].id);
    for (const d of docs.slice(1)) await state().preloadDocument(d.id);
    const held = docs.filter((d) => state().peekDocument(d.id));
    expect(held.map((d) => d.id)).toEqual([docs[0].id, ...docs.slice(-PRELOAD_MAX).map((d) => d.id)]);
    release();
    await state().preloadDocument(docs[1].id);
    expect(state().peekDocument(docs[0].id)).toBeUndefined(); // released: the oldest goes
    // a save updates the preloaded text at once (memory), the revision with it
    await state().saveDocumentText(docs[1].id, 'neu', revision(docs[1].id));
    expect(state().peekDocument(docs[1].id)).toMatchObject({ markdown: 'neu', updatedAt: revision(docs[1].id) });
  });

  it('a failed save keeps its draft in the store until a save succeeds; „Verwerfen“ drops it', async () => {
    const id = (await state().createDocument({ kind: 'document', markdown: 'sicher' }))!;
    const repo = getRepository();
    const real = repo.applyChangeSet;
    repo.applyChangeSet = () => Promise.reject(new Error('Datenträger voll'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      expect(await state().saveDocumentText(id, 'Entwurf', revision(id))).toEqual({ ok: false, reason: 'write' });
    } finally {
      repo.applyChangeSet = real;
      warn.mockRestore();
    }
    expect(state().unsavedDrafts.get(id)).toBe('Entwurf');
    expect(await state().saveDocumentText(id, 'Entwurf', revision(id))).toEqual({ ok: true });
    expect(state().unsavedDrafts.has(id)).toBe(false);
    expect(await state().saveDocumentText(id, 'x'.repeat(200_001), revision(id))).toEqual({ ok: false, reason: 'size' });
    expect(state().unsavedDrafts.get(id)).toHaveLength(200_001);
    state().discardUnsavedDraft(id);
    expect(state().unsavedDrafts.has(id)).toBe(false);
  });

  it('deleting an item names the documents that stay in the library (Konzept §15)', async () => {
    expect(deletedItemToast('Element gelöscht', 0)).toBe('Element gelöscht');
    expect(deletedItemToast('Element gelöscht', 1)).toBe('Element gelöscht · 1 Dokument bleibt unter „Markdown“');
    expect(deletedItemToast('Element gelöscht', 2)).toBe('Element gelöscht · 2 Dokumente bleiben unter „Markdown“');
    const item = await oneItem();
    await state().createDocument({ kind: 'document', markdown: 'a', linkTo: item.id });
    await state().createDocument({ kind: 'note', markdown: 'b', linkTo: item.id });
    await state().deleteItem(item.id);
    expect(state().toast).toMatchObject({ text: 'Element gelöscht · 2 Dokumente bleiben unter „Markdown“', canUndo: true });
    expect(state().docIndex.size).toBe(2);
    await state().undo();
    expect(state().docLinks.get(item.id)).toHaveLength(2);
  });

  it('measures the undo log: 50 text entries of a 4-kB and of a 50-kB document (two versions each, Nachweis)', () => {
    const sizes: Record<string, number> = {};
    const big = documentLoad(1, { now: 1, large: 1 })[0];
    for (const [name, doc] of [
      ['4 kB', { ...big, markdown: big.markdown.slice(0, 4000) }],
      ['50 kB', big],
    ] as const) {
      let bytes = 0;
      for (let i = 0; i < 50; i++) {
        const before = { ...doc, markdown: `${doc.markdown}\n${'x'.repeat(i)}` };
        const after = { ...before, markdown: `${before.markdown}y`, updatedAt: i + 2 };
        const entry = textSessionEntry({ id: `e${i}`, at: i, before, after })!;
        bytes += new TextEncoder().encode(serializeUndoPayload(entry)).length;
      }
      sizes[name] = bytes;
    }
    console.info(`undo log after 50 text entries: ${JSON.stringify(sizes)}`);
    expect(sizes['4 kB']).toBeLessThan(500_000);
    expect(sizes['50 kB']).toBeLessThan(6_000_000);
  });
});
