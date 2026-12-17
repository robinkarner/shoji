// DocumentEditor (r12c/p15b requirement 4, formerly MarkdownDoc; Plan §6.6 autosave 500 ms, §15 R22 data loss) against the REAL
// store on fake-indexeddb: what counts is what lands in the database. A pending autosave belongs to the document it was typed in –
// a switch, unmount and app pause write it at once, never late into the next document. Without a document the first save creates
// one for the item (exactly one, also with a second instance). C-E14: two instances of one document – write in one, tick in the
// other – give the same text and no conflict copy; a foreign version (sync) keeps its text, a pending draft goes below it as a
// conflict copy; Esc saves and turns to reading; the size shows from 80 %, input over the limit is refused; a failed save shows
// „Nicht gespeichert“ and keeps the draft; a document deleted under an open editor is not brought back by its late autosave.
// r12c/p16a (P16A-B4): natively a line break typed in a list line continues the list and the caret goes behind the new marker.
// r13-u1 (U-E1, U-E2): a tap without movement on the read text writes at that paragraph (natively the share of the height), a
// ticked task, a long press and a move do not; the empty reading writes on a press; a blur away reads (an empty document stays
// the field); the heading button makes the current line a heading.
// r13-u14 (U-E16): natively the field writes styled – the TextInput holds the text as styled Text pieces instead of `value`.
// The blocks above test the editor with the plain field (the fallback above NATIVE_STYLED_MAX, and the way back), where the text
// is the field's `value`; the last block tests the styled field: pieces joined = the text, typed = saved, a change over the size
// limit refused, the plain field above 30,000 characters.

import 'fake-indexeddb/auto';

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { AppState, type AppStateStatus, TextInput } from 'react-native';

import { isoWeekOf } from '@/core/domain/isoWeek';
import type { Id } from '@/core/domain/types';
import { linkId } from '@/core/sync/schema';
import { setPerfEnabled } from '@/dev/perfProbe';
import { probeWindowStart, probeWindowStop } from '@/dev/renderProbe';
import { type DocMode, DocumentEditor, type DocumentEditorProps, sizeLabel, TOO_LARGE_TOAST } from '@/ui/markdown/DocumentEditor';
import { readAreaMeasure } from '@/ui/markdown/tapToWrite';
import { getRepository, setRepositoryForTests, useAppStore, writesSettled } from '@/ui/state/appStore';
import { openDraftCount, saveOpenDrafts } from '@/ui/state/openDrafts';

// the web repository (Dexie on fake-indexeddb): under jest-expo the platform suffix would pick the native adapter
const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
// the reader's simple fallback (tasks as checkboxes) instead of the native component Jest cannot render
jest.mock('react-native-enriched-markdown', () => {
  throw new Error('no native Markdown renderer in Jest');
});
// r13-u14: the styled field on (default) or off (the plain field the blocks above read by its `value`)
const mockStyled = { on: false };
jest.mock('@/ui/markdown/styledField', () => ({ styledFieldOn: () => mockStyled.on, STYLED_FIELD_KEY: 'boardy.schreiben', STYLED_FIELD_ON: 'gestaltet', STYLED_FIELD_OFF: 'textfeld' }));
// R14-GL7-B4: the width the writing field was rendered at (its toolbar's rows are balanced at it); otherwise the real field
const mockFieldWidth = { last: -1 };
jest.mock('@/ui/markdown/MarkdownField', () => {
  const actual = jest.requireActual<typeof import('@/ui/markdown/MarkdownField')>('@/ui/markdown/MarkdownField');
  const React = jest.requireActual<typeof import('react')>('react');
  const Field = React.forwardRef(function RecordedField(props: { width: number }, ref) {
    mockFieldWidth.last = props.width;
    return React.createElement(actual.MarkdownField, { ...props, ref } as never);
  });
  return { ...actual, MarkdownField: Field };
});

let n = 0;
const state = () => useAppStore.getState();
const week = isoWeekOf('2026-10-09');

/** Fake timers for the autosave; IndexedDB (fake-indexeddb) keeps its real scheduling. */
const fakeTimers = () => jest.useFakeTimers({ doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });

/** Let the store's write chain and the database finish (real promises, fake-indexeddb on setImmediate). */
const settle = () =>
  act(async () => {
    for (let i = 0; i < 5; i++) {
      await writesSettled();
      await new Promise<void>((r) => setImmediate(r));
    }
  });

const advance = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

const stored = async (id: Id) => (await getRepository().documents.get(id))?.markdown;

beforeEach(async () => {
  fakeTimers();
  setRepositoryForTests(createRepository(createDb(`editor-${n++}`)));
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await act(async () => {
    await state().init();
    await state().updateSettings({ density: 'comfortable', theme: 'lite' });
  });
});

afterEach(() => {
  jest.useRealTimers();
});

async function item(title = 'A'): Promise<Id> {
  let id = '';
  await act(async () => {
    id = (await state().createItem({ title, columnId: state().columns[0].id, week })).id;
  });
  return id;
}

async function doc(markdown: string, linkTo?: Id): Promise<Id> {
  let id = '';
  await act(async () => {
    id = (await state().createDocument({ kind: 'document', markdown, linkTo }))!;
  });
  return id;
}

const editor = (props: Partial<DocumentEditorProps> & Pick<DocumentEditorProps, 'documentId'>, key?: string) => <DocumentEditor key={key} variant="panel" mode="write" onModeChange={() => {}} {...props} />;

/** The details' way to host the editor: the item's first document from the store, created by typing when it has none. */
function ItemDocument({ owner }: { owner: Id }) {
  const first = useAppStore((s) => s.docLinks.get(owner)?.[0]?.documentId);
  return <DocumentEditor documentId={first} createFor={owner} variant="panel" mode="write" onModeChange={() => {}} />;
}

/** A slow disk: every applyChangeSet waits until the returned release (a save still running while the next instance mounts). */
function holdWrites(): () => Promise<void> {
  const repo = getRepository();
  const real = repo.applyChangeSet;
  let open!: () => void;
  const gate = new Promise<void>((resolve) => (open = resolve));
  repo.applyChangeSet = async (cs, undo) => {
    await gate;
    return real.call(repo, cs, undo);
  };
  return async () => {
    repo.applyChangeSet = real;
    await act(async () => open());
  };
}

describe('DocumentEditor – autosave', () => {
  it('saves 500 ms after the last keystroke, with the text typed last – one write', async () => {
    const id = await doc('Alt A');
    await render(editor({ documentId: id }));
    const field = await screen.findByDisplayValue('Alt A');
    await fireEvent.changeText(field, 'Neu');
    await advance(300);
    await fireEvent.changeText(field, 'Neu A');
    await advance(499);
    await settle();
    expect(await stored(id)).toBe('Alt A');
    await advance(1);
    await settle();
    expect(await stored(id)).toBe('Neu A');
  });

  it('a switch to another document within 500 ms writes the old one at once – never into the new one', async () => {
    const a = await doc('Alt A');
    const b = await doc('Alt B');
    await render(editor({ documentId: a }));
    await fireEvent.changeText(await screen.findByDisplayValue('Alt A'), 'Neu A');
    await screen.rerender(editor({ documentId: b }));
    await settle();
    expect(await stored(a)).toBe('Neu A');
    await screen.findByDisplayValue('Alt B');
    await advance(2000);
    await settle();
    expect(await stored(b)).toBe('Alt B');
  });

  it('typing, then unmount: saved at once, the old timer writes nothing later', async () => {
    const a = await doc('Alt A');
    const { unmount } = await render(editor({ documentId: a }));
    await fireEvent.changeText(await screen.findByDisplayValue('Alt A'), 'Neu A');
    await unmount();
    await settle();
    expect(await stored(a)).toBe('Neu A');
    await act(async () => {
      await state().saveDocumentText(a, 'danach', state().docIndex.get(a)?.updatedAt);
    });
    await advance(2000);
    await settle();
    expect(await stored(a)).toBe('danach');
  });

  it('app pause (AppState „background“): saved at once, without waiting for the timer', async () => {
    const original = AppState.addEventListener;
    const listeners: ((s: AppStateStatus) => void)[] = [];
    AppState.addEventListener = ((_type: string, listener: (s: AppStateStatus) => void) => {
      listeners.push(listener);
      return { remove: () => {} };
    }) as typeof AppState.addEventListener;
    try {
      const a = await doc('Alt A');
      await render(editor({ documentId: a }));
      await fireEvent.changeText(await screen.findByDisplayValue('Alt A'), 'Neu A');
      await act(async () => {
        for (const l of listeners) l('background');
      });
      await settle();
      expect(await stored(a)).toBe('Neu A');
    } finally {
      AppState.addEventListener = original;
    }
  });

  // r14-wn3 Nachbesserung (R14-WN3-B1): the field is an open draft – another tab lifting the database (saveBeforeLift), the last
  // sync run and a version switch call saveOpenDrafts; before, a visible tab lost the last 500 ms without a word
  it('an open draft: saveOpenDrafts writes the pending text at once, the field stays open, the timer writes nothing more', async () => {
    const a = await doc('Alt A');
    const drafts = openDraftCount();
    const { unmount } = await render(editor({ documentId: a }));
    expect(openDraftCount()).toBe(drafts + 1);
    await fireEvent.changeText(await screen.findByDisplayValue('Alt A'), 'Neu A');
    await act(async () => {
      saveOpenDrafts();
    });
    await settle();
    expect(await stored(a)).toBe('Neu A');
    expect(screen.getByDisplayValue('Neu A')).toBeTruthy();
    await act(async () => {
      await state().saveDocumentText(a, 'danach', state().docIndex.get(a)?.updatedAt);
    });
    await advance(2000);
    await settle();
    expect(await stored(a)).toBe('danach');
    await unmount();
    expect(openDraftCount()).toBe(drafts);
  });

  it('an open draft without a document yet: saveOpenDrafts creates it with the typed text at once', async () => {
    const owner = await item('D');
    await render(editor({ documentId: undefined, createFor: owner }));
    await fireEvent.changeText(await screen.findByLabelText('Dokument'), 'Milch Brot Butter');
    await act(async () => {
      saveOpenDrafts();
    });
    await settle();
    const links = state().docLinks.get(owner) ?? [];
    expect(links).toHaveLength(1);
    expect(await stored(links[0].documentId)).toBe('Milch Brot Butter');
  });

  it('an item without a document: the first save creates one and hangs it on the item; a second instance writes into the same', async () => {
    const it_ = await item('C');
    const docsBefore = state().docIndex.size; // the dev start loads the seed
    const first = await render(editor({ documentId: undefined, createFor: it_ }, 'panel'));
    await fireEvent.changeText(await screen.findByLabelText('Dokument'), '# Notizen');
    await advance(500);
    await settle();
    const links = state().docLinks.get(it_) ?? [];
    expect(links).toHaveLength(1);
    const created = links[0].documentId;
    expect(await stored(created)).toBe('# Notizen');
    // the details remount (panel ↔ overlay): the new instance gets the document from the item's links
    await first.unmount();
    await render(editor({ documentId: created, createFor: it_ }, 'overlay'));
    const field = await screen.findByDisplayValue('# Notizen');
    await fireEvent.changeText(field, '# Notizen\n- mehr');
    await advance(500);
    await settle();
    expect(state().docLinks.get(it_)).toHaveLength(1);
    expect(await stored(created)).toBe('# Notizen\n- mehr');
    expect(state().docIndex.size).toBe(docsBefore + 1);
  });

  it('undo of „Dokument angelegt“ empties the field; redo brings it back; the next input creates a new document (P15B-B3)', async () => {
    const owner = await item('U');
    await render(<ItemDocument owner={owner} />);
    const field = await screen.findByLabelText('Dokument');
    await fireEvent(field, 'focus');
    await fireEvent.changeText(field, 'Erster Text');
    await advance(500);
    await settle();
    const first = state().docLinks.get(owner)![0].documentId;
    expect(await stored(first)).toBe('Erster Text');
    // blur ends the editing session: one entry „Dokument angelegt“
    await fireEvent(screen.getByLabelText('Dokument'), 'blur');
    await settle();
    await act(async () => {
      await state().undo();
    });
    await settle();
    expect(state().toast?.text).toContain('Dokument angelegt');
    expect(state().docIndex.has(first)).toBe(false);
    expect(screen.getByLabelText('Dokument').props.value).toBe('');
    // redo: the old document over the item's link, with its text
    await act(async () => {
      await state().redo();
    });
    await settle();
    expect(await screen.findByDisplayValue('Erster Text')).toBeTruthy();
    await act(async () => {
      await state().undo();
    });
    await settle();
    expect(screen.getByLabelText('Dokument').props.value).toBe('');
    // typing again: a new document for the item, nothing lost, no „deleted“ toast
    await fireEvent.changeText(screen.getByLabelText('Dokument'), 'Zweiter Text');
    await advance(500);
    await settle();
    const links = state().docLinks.get(owner) ?? [];
    expect(links).toHaveLength(1);
    expect(links[0].documentId).not.toBe(first);
    expect(await stored(links[0].documentId)).toBe('Zweiter Text');
    expect(state().toast?.text ?? '').not.toContain('inzwischen gelöscht');
    await fireEvent.changeText(screen.getByLabelText('Dokument'), 'Zweiter Text, weiter');
    await advance(500);
    await settle();
    expect(await stored(links[0].documentId)).toBe('Zweiter Text, weiter');
  });
});

// A new instance of the same document right after typing (board ↔ calendar by router.replace, panel ↔ overlay on a resize): the
// closing save of the old instance is still running when the new one mounts. It must show the typed text, never the stored one –
// else its next autosave would overwrite the last keystrokes (formerly MarkdownDoc „neue Instanz für dasselbe Element“).
describe('DocumentEditor – a new instance for the same document', () => {
  it('a re-key in the same commit: shows the typed text while the save still runs and writes on it', async () => {
    const a = await doc('Alt A');
    await render(editor({ documentId: a }, 'panel'));
    await fireEvent.changeText(await screen.findByDisplayValue('Alt A'), 'Neu A');
    const release = holdWrites();
    await screen.rerender(editor({ documentId: a }, 'overlay'));
    expect(await screen.findByDisplayValue('Neu A')).toBeTruthy();
    expect(screen.queryByDisplayValue('Alt A')).toBeNull();
    expect(await stored(a)).toBe('Alt A'); // the save still waits
    await release();
    await settle();
    expect(await stored(a)).toBe('Neu A');
    await fireEvent.changeText(screen.getByDisplayValue('Neu A'), 'Neu A, weiter');
    await advance(500);
    await settle();
    expect(await stored(a)).toBe('Neu A, weiter');
    expect(await stored(a)).not.toContain('Konfliktkopie');
  });

  it('unmount, then mounted again at once (a route change): the new instance shows the typed text while the save still runs', async () => {
    const a = await doc('Alt A');
    const first = await render(editor({ documentId: a }, 'one'));
    await fireEvent.changeText(await screen.findByDisplayValue('Alt A'), 'Neu A');
    const release = holdWrites();
    await first.unmount();
    await render(editor({ documentId: a }, 'two'));
    expect(await screen.findByDisplayValue('Neu A')).toBeTruthy();
    expect(await stored(a)).toBe('Alt A');
    await release();
    await settle();
    expect(await stored(a)).toBe('Neu A');
  });
});

describe('DocumentEditor – variants and size (C-E14 (d))', () => {
  it('panel uses the host switch; page and card show their own (card: „Schreiben“)', async () => {
    const id = await doc('');
    const { rerender } = await render(editor({ documentId: id }));
    expect(screen.queryByText('Schreiben/Einfügen')).toBeNull();
    await rerender(<DocumentEditor documentId={id} variant="page" />);
    expect(await screen.findByText('Schreiben/Einfügen')).toBeTruthy();
    await rerender(<DocumentEditor documentId={id} variant="card" key="card" />);
    expect(await screen.findByText('Schreiben')).toBeTruthy();
  });

  it('from 80 % the head shows the size; input over 200 kB is refused (toast, text unchanged)', async () => {
    const id = await doc('a'.repeat(150_000));
    await render(editor({ documentId: id }));
    const field = await screen.findByLabelText('Dokument');
    expect(screen.queryByText(sizeLabel(150_000))).toBeNull();
    await fireEvent.changeText(field, 'a'.repeat(160_000));
    expect(await screen.findByText('160 / 200 kB')).toBeTruthy();
    await fireEvent.changeText(field, 'a'.repeat(210_000));
    expect(state().toast?.text).toBe(TOO_LARGE_TOAST);
    expect(screen.getByLabelText('Dokument').props.value).toHaveLength(160_000);
    await advance(500);
    await settle();
    expect(await stored(id)).toHaveLength(160_000);
  });

  it('a failed save shows „Nicht gespeichert“ and keeps the draft; a new instance offers it; „Erneut versuchen“ saves it', async () => {
    const id = await doc('sicher');
    const first = await render(editor({ documentId: id }, 'one'));
    const repo = getRepository();
    const real = repo.applyChangeSet;
    repo.applyChangeSet = () => Promise.reject(new Error('Datenträger voll'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      await fireEvent.changeText(await screen.findByDisplayValue('sicher'), 'Entwurf');
      await advance(500);
      await settle();
      expect(await screen.findByText('Nicht gespeichert')).toBeTruthy();
      expect(state().unsavedDrafts.get(id)).toBe('Entwurf');
      expect(screen.getByLabelText('Dokument').props.value).toBe('Entwurf');
      // unmount tries once more (still failing), a new instance of the same document offers the draft
      await first.unmount();
      await settle();
      await render(editor({ documentId: id }, 'two'));
      expect(await screen.findByDisplayValue('Entwurf')).toBeTruthy();
      expect(screen.getByText('Nicht gespeichert')).toBeTruthy();
    } finally {
      repo.applyChangeSet = real;
      warn.mockRestore();
    }
    await fireEvent.press(screen.getByLabelText('Erneut versuchen'));
    await settle();
    expect(await stored(id)).toBe('Entwurf');
    expect(screen.queryByText('Nicht gespeichert')).toBeNull();
  });
});

describe('DocumentEditor – one version per document (C-E14)', () => {
  it('two instances of one document: write in one, tick in the other → same text in both, no conflict copy', async () => {
    const id = await doc('- [ ] a\n- [ ] b');
    await render(
      <>
        <DocumentEditor documentId={id} variant="panel" mode="write" onModeChange={() => {}} />
        <DocumentEditor documentId={id} variant="card" />
      </>,
    );
    const field = await screen.findByDisplayValue('- [ ] a\n- [ ] b');
    await fireEvent(field, 'focus');
    await fireEvent.changeText(field, '- [ ] a\n- [ ] b\n- [ ] c');
    // the card reads (the fallback reader in Jest: tasks as checkboxes) and ticks b while the draft is still pending
    const boxes = await screen.findAllByRole('checkbox');
    await fireEvent.press(boxes[1]);
    await settle();
    expect(await stored(id)).toBe('- [ ] a\n- [x] b\n- [ ] c');
    expect(await stored(id)).not.toContain('Konfliktkopie');
    await advance(500);
    await settle();
    expect(screen.getByLabelText('Dokument').props.value).toBe('- [ ] a\n- [x] b\n- [ ] c');
    expect(await stored(id)).toBe('- [ ] a\n- [x] b\n- [ ] c');
  });

  it('another instance goes into writing: this one saves, turns to reading and says „Wird an anderer Stelle bearbeitet“', async () => {
    const id = await doc('');
    const modes: string[] = [];
    await render(
      <>
        <DocumentEditor documentId={id} variant="panel" mode="write" onModeChange={(m) => modes.push(m)} />
        <DocumentEditor documentId={id} variant="page" />
      </>,
    );
    const [panelField] = await screen.findAllByLabelText('Dokument');
    await fireEvent(panelField, 'focus');
    // the panel writes: the page turns to reading and says so
    expect(await screen.findByText('Wird an anderer Stelle bearbeitet')).toBeTruthy();
    expect(screen.getAllByLabelText('Dokument')).toHaveLength(1);
    await fireEvent.changeText(panelField, 'vom Panel');
    // the page takes over with its switch: the panel saves its pending text first and turns to reading
    await fireEvent.press(screen.getByText('Schreiben/Einfügen'));
    await settle();
    expect(await stored(id)).toBe('vom Panel');
    expect(modes.at(-1)).toBe('read');
    expect(state().documentWriter?.docId).toBe(id);
  });

  it('a sync changes the open document: without a draft the field shows it; with a draft the draft goes below as conflict copy', async () => {
    const id = await doc('v1');
    await render(editor({ documentId: id }));
    await screen.findByDisplayValue('v1');
    const remote = async (markdown: string) => {
      await act(async () => {
        const d = (await getRepository().documents.get(id))!;
        const diff = { columns: { put: [], remove: [] }, timeRanges: { put: [], remove: [] }, items: { put: [], remove: [] }, documents: { put: [{ ...d, markdown, updatedAt: d.updatedAt + 100 }], remove: [] }, itemDocuments: { put: [], remove: [] }, canvases: { put: [], remove: [] }, canvasCards: { put: [], remove: [] }, assets: { put: [], remove: [] }, labels: { put: [], remove: [] }, recurrences: { put: [], remove: [] }, recurrenceDays: { put: [], remove: [] }, canvasEdges: { put: [], remove: [] }, settings: {}, changes: 1 };
        await state().applySyncDiff(diff);
      });
      await settle();
    };
    await remote('von B');
    expect(await screen.findByDisplayValue('von B')).toBeTruthy();
    await fireEvent.changeText(screen.getByDisplayValue('von B'), 'von B, Entwurf A');
    await remote('von B, zweite Fassung');
    await settle();
    const text = await stored(id);
    expect(text).toContain('von B, zweite Fassung');
    expect(text).toContain('**Konfliktkopie**');
    expect(text).toContain('von B, Entwurf A');
    expect(screen.getByLabelText('Dokument').props.value).toBe(text);
  });

  it('Esc saves at once and turns to reading – never discards the text', async () => {
    const id = await doc('');
    const modes: string[] = [];
    await render(editor({ documentId: id, onModeChange: (m) => modes.push(m) }));
    const field = await screen.findByLabelText('Dokument');
    await fireEvent.changeText(field, 'getippt, dann Esc');
    await fireEvent(field, 'keyPress', { nativeEvent: { key: 'Escape' }, preventDefault: () => {} });
    await settle();
    expect(await stored(id)).toBe('getippt, dann Esc');
    expect(modes.at(-1)).toBe('read');
  });

  it('deleted under the open editor: the late autosave does not bring it back (P15B-B2)', async () => {
    const owner = await item('X');
    const id = await doc('alt', owner);
    await render(editor({ documentId: id, createFor: owner }));
    await fireEvent.changeText(await screen.findByDisplayValue('alt'), 'zu spät');
    await act(async () => {
      await state().deleteDocument(id);
    });
    await advance(500);
    await settle();
    expect(await getRepository().documents.get(id)).toBeUndefined();
    expect(state().docIndex.has(id)).toBe(false);
    expect(state().docLinks.get(owner)).toBeUndefined();
    expect(state().toast?.text).toBe('Dokument wurde inzwischen gelöscht – der Text ist nicht gespeichert');
  });

  it('a document it created, removed by a sync while a draft is pending: the toast says the text is not saved (P15B-B8)', async () => {
    const owner = await item('S');
    await render(<ItemDocument owner={owner} />);
    const field = await screen.findByLabelText('Dokument');
    await fireEvent(field, 'focus');
    await fireEvent.changeText(field, 'Erster Text');
    await advance(500);
    await settle();
    const created = state().docLinks.get(owner)![0].documentId;
    await fireEvent.changeText(screen.getByLabelText('Dokument'), 'Erster Text und noch mehr');
    await act(async () => {
      const diff = {
        columns: { put: [], remove: [] },
        timeRanges: { put: [], remove: [] },
        items: { put: [], remove: [] },
        documents: { put: [], remove: [created] },
        itemDocuments: { put: [], remove: [linkId(owner, created)] },
        canvases: { put: [], remove: [] },
        canvasCards: { put: [], remove: [] },
        assets: { put: [], remove: [] },
        labels: { put: [], remove: [] },
        recurrences: { put: [], remove: [] },
        recurrenceDays: { put: [], remove: [] },
        canvasEdges: { put: [], remove: [] },
        settings: {},
        changes: 2,
      };
      await state().applySyncDiff(diff);
    });
    await advance(600);
    await settle();
    // the draft is not written into nothing silently: the same toast as for any other document deleted under the editor
    expect(state().toast?.text).toBe('Dokument wurde inzwischen gelöscht – der Text ist nicht gespeichert');
    expect(state().docIndex.has(created)).toBe(false);
    expect(state().docLinks.get(owner)).toBeUndefined();
  });

  it('deleting a document saves its writer’s pending text first: undo brings back all of it (P15B-B4)', async () => {
    const owner = await item('X');
    const id = await doc('alt', owner);
    await render(editor({ documentId: id, createFor: owner }));
    const field = await screen.findByDisplayValue('alt');
    await fireEvent(field, 'focus');
    await fireEvent.changeText(field, 'alt und neu getippt');
    await act(async () => {
      await state().deleteDocument(id);
    });
    await settle();
    expect(await getRepository().documents.get(id)).toBeUndefined();
    await act(async () => {
      await state().undo();
    });
    await settle();
    expect(state().toast?.text).toContain('Dokument gelöscht');
    expect(await stored(id)).toBe('alt und neu getippt');
    expect(state().docLinks.get(owner)?.map((l) => l.documentId)).toEqual([id]);
  });
});

describe('DocumentEditor – lists on the device (r12c/p16a requirement 4b, P16A-B4)', () => {
  it('a line break typed in a list line continues the list; the caret goes behind the new marker (setSelection)', async () => {
    // the Jest mock of TextInput has no setSelection; the device's field has it
    const proto = (TextInput as unknown as { prototype: { setSelection?: (start: number, end: number) => void } }).prototype;
    const setSelection = jest.fn<(start: number, end: number) => void>();
    proto.setSelection = setSelection;
    try {
      const id = await doc('- eins');
      await render(editor({ documentId: id }));
      const field = await screen.findByDisplayValue('- eins');
      await fireEvent(field, 'selectionChange', { nativeEvent: { selection: { start: 6, end: 6 } } });
      await fireEvent.changeText(field, '- eins\n');
      expect(await screen.findByDisplayValue('- eins\n- ')).toBeTruthy();
      expect(setSelection).toHaveBeenLastCalledWith(9, 9);
      // an empty item ends the list: the marker goes, a blank line before the caret
      await fireEvent(field, 'selectionChange', { nativeEvent: { selection: { start: 9, end: 9 } } });
      await fireEvent.changeText(field, '- eins\n- \n');
      expect(await screen.findByDisplayValue('- eins\n\n')).toBeTruthy();
      expect(setSelection).toHaveBeenLastCalledWith(8, 8);
    } finally {
      delete proto.setSelection;
    }
  });
});

describe('DocumentEditor – reading and writing in one pattern (r13-u1, U-E1, U-E2)', () => {
  /** A host that keeps the mode (as the details and „Editor & Dateien“ do) and notes every change. */
  function Host({ id, modes }: { id: Id; modes: DocMode[] }) {
    const [mode, setMode] = useState<DocMode>('write');
    return (
      <DocumentEditor
        documentId={id}
        variant="panel"
        mode={mode}
        onModeChange={(m) => {
          modes.push(m);
          setMode(m);
        }}
      />
    );
  }

  const realMeasure = readAreaMeasure.of;
  const proto = (TextInput as unknown as { prototype: { setSelection?: (start: number, end: number) => void } }).prototype;
  let setSelection: jest.Mock<(start: number, end: number) => void>;
  beforeEach(() => {
    // the read area: 100 px high, its top at 200 on the page
    readAreaMeasure.of = (_view, done) => done(100, 200);
    setSelection = jest.fn<(start: number, end: number) => void>();
    proto.setSelection = setSelection;
  });
  afterEach(() => {
    readAreaMeasure.of = realMeasure;
    delete proto.setSelection;
  });

  const touch = (y: number) => ({ nativeEvent: { pageX: 20, pageY: y } });
  /** A tap on the read text at page height `y` (the read area is 200–300). */
  async function tapRead(target: ReturnType<typeof screen.getByText>, y: number, opts: { holdMs?: number; moveTo?: number } = {}) {
    await fireEvent(target, 'responderGrant', touch(y));
    if (opts.moveTo !== undefined) await fireEvent(target, 'responderMove', touch(opts.moveTo));
    if (opts.holdMs) await advance(opts.holdMs);
    await fireEvent(target, 'responderRelease', touch(opts.moveTo ?? y));
    await advance(150);
  }

  it('a tap on the read text writes at that paragraph (natively the share of the height); the field takes the focus there', async () => {
    const md = 'Eins\n\nZwei\n\nDrei';
    const id = await doc(md);
    const modes: DocMode[] = [];
    await render(<Host id={id} modes={modes} />);
    const drei = await screen.findByText('Drei');
    expect(modes.at(-1)).toBe('read');
    await tapRead(drei, 280);
    expect(modes.at(-1)).toBe('write');
    expect(await screen.findByDisplayValue(md)).toBeTruthy();
    expect(setSelection).toHaveBeenLastCalledWith(md.indexOf('Drei'), md.indexOf('Drei'));
  });

  it('a long press (the system selects text), a move (scrolling) and a ticked task do not write', async () => {
    const md = 'Absatz\n\n- [ ] Aufgabe';
    const id = await doc(md);
    const modes: DocMode[] = [];
    await render(<Host id={id} modes={modes} />);
    const para = await screen.findByText('Absatz');
    await tapRead(para, 210, { holdMs: 600 });
    await tapRead(para, 210, { moveTo: 240 });
    // the renderer ticks the task with the same touch: the tap gives way
    await fireEvent(para, 'responderGrant', touch(290));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Aufgabe' }));
    await fireEvent(para, 'responderRelease', touch(290));
    await advance(150);
    expect(modes.filter((m) => m === 'write')).toHaveLength(0);
    await settle();
    expect(await stored(id)).toBe('Absatz\n\n- [x] Aufgabe');
  });

  it('the empty reading is a click area for writing (V330)', async () => {
    const id = await doc('');
    const modes: DocMode[] = [];
    await render(<Host id={id} modes={modes} />);
    const field = await screen.findByLabelText('Dokument');
    await fireEvent(field, 'keyPress', { nativeEvent: { key: 'Escape' }, preventDefault: () => {} });
    expect(modes.at(-1)).toBe('read');
    await fireEvent.press(await screen.findByRole('button', { name: 'Dokument schreiben' }));
    expect(modes.at(-1)).toBe('write');
    expect(await screen.findByLabelText('Dokument')).toBeTruthy();
  });

  it('a blur away saves and reads; an empty document stays the field', async () => {
    const id = await doc('');
    const modes: DocMode[] = [];
    await render(<Host id={id} modes={modes} />);
    const field = await screen.findByLabelText('Dokument');
    await fireEvent(field, 'focus');
    await fireEvent(field, 'blur');
    expect(modes.filter((m) => m === 'read')).toHaveLength(0);
    await fireEvent(field, 'focus');
    await fireEvent.changeText(field, 'getippt, dann weggeklickt');
    await fireEvent(field, 'blur');
    expect(modes.at(-1)).toBe('read');
    await settle();
    expect(await stored(id)).toBe('getippt, dann weggeklickt');
    expect(await screen.findByText('getippt, dann weggeklickt')).toBeTruthy();
  });

  it('the heading button makes the current line a heading: text → H1 → H2 (no new line „## Überschrift“)', async () => {
    const id = await doc('');
    await render(<Host id={id} modes={[]} />);
    const field = await screen.findByLabelText('Dokument');
    await fireEvent.changeText(field, 'eins\nTitel');
    await fireEvent(field, 'selectionChange', { nativeEvent: { selection: { start: 7, end: 7 } } });
    const heading = screen.getByRole('button', { name: /^Überschrift/ });
    await fireEvent.press(heading);
    expect(await screen.findByDisplayValue('eins\n# Titel')).toBeTruthy();
    expect(setSelection).toHaveBeenLastCalledWith(9, 9);
    await fireEvent.press(heading);
    expect(await screen.findByDisplayValue('eins\n## Titel')).toBeTruthy();
  });
});

describe('DocumentEditor – one field in the details (r13-g10, G10-E1 to E4)', () => {
  const realMeasure = readAreaMeasure.of;
  beforeEach(() => {
    readAreaMeasure.of = (_view, done) => done(100, 200);
  });
  afterEach(() => {
    readAreaMeasure.of = realMeasure;
  });
  const touch = (y: number) => ({ nativeEvent: { pageX: 20, pageY: y } });

  it('starts reading without a switch; a tap writes there; Esc saves and reads', async () => {
    const md = 'Eins\n\nZwei';
    const id = await doc(md);
    await render(<DocumentEditor documentId={id} variant="panel" oneField />);
    const zwei = await screen.findByText('Zwei');
    expect(screen.queryByRole('button', { name: 'Lesen' })).toBeNull();
    expect(screen.queryByLabelText('Dokument')).toBeNull();
    await fireEvent(zwei, 'responderGrant', touch(280));
    await fireEvent(zwei, 'responderRelease', touch(280));
    await advance(150);
    const field = await screen.findByLabelText('Dokument');
    expect(screen.getByRole('button', { name: 'Fett einfügen' })).toBeTruthy();
    await fireEvent.changeText(field, md + ' und mehr');
    await fireEvent(field, 'keyPress', { nativeEvent: { key: 'Escape' }, preventDefault: () => {} });
    expect(await screen.findByText('Zwei und mehr')).toBeTruthy();
    expect(screen.queryByLabelText('Dokument')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fett einfügen' })).toBeNull();
    await settle();
    expect(await stored(id)).toBe(md + ' und mehr');
  });

  it('without text: the empty area – it writes on a press; Esc and a blur away read again, an item gets no document without text', async () => {
    const owner = await item();
    await render(<DocumentEditor documentId={undefined} createFor={owner} variant="panel" oneField />);
    const area = await screen.findByRole('button', { name: 'Dokument schreiben' });
    expect(screen.getByText(/^Noch kein Dokument – (klicken|tippen) zum Schreiben$/)).toBeTruthy();
    expect(screen.queryByLabelText('Dokument')).toBeNull();
    await fireEvent.press(area);
    const field = await screen.findByLabelText('Dokument');
    expect(screen.queryByRole('button', { name: 'Dokument schreiben' })).toBeNull();
    await fireEvent(field, 'keyPress', { nativeEvent: { key: 'Escape' }, preventDefault: () => {} });
    expect(await screen.findByRole('button', { name: 'Dokument schreiben' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Dokument schreiben' }));
    const again = await screen.findByLabelText('Dokument');
    await fireEvent(again, 'focus');
    await fireEvent(again, 'blur');
    expect(await screen.findByRole('button', { name: 'Dokument schreiben' })).toBeTruthy();
    await advance(600);
    await settle();
    expect(state().docLinks.get(owner) ?? []).toHaveLength(0);
  });

  it('„Neues Dokument“: a new document and the writing request in one render – it writes at once, though the load showed it first', async () => {
    const a = await doc('Erstes');
    await render(<DocumentEditor documentId={a} variant="panel" oneField writeRequest={0} />);
    expect(await screen.findByText('Erstes')).toBeTruthy();
    // the host's „Neues Dokument“: created (in the preload store), picked and asked to write in the same commit (Inspector newDoc)
    const b = await doc('');
    await screen.rerender(<DocumentEditor documentId={b} variant="panel" oneField writeRequest={1} />);
    await advance(50);
    expect(await screen.findByLabelText('Dokument')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fett einfügen' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Dokument schreiben' })).toBeNull();
  });

  it('an empty document reads as the empty area („Noch leer“); the field is at least 88 px and wears the read card’s radius', async () => {
    const id = await doc('');
    await render(<DocumentEditor documentId={id} variant="panel" oneField />);
    expect(await screen.findByText(/^Noch leer – (klicken|tippen) zum Schreiben$/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Dokument schreiben' }));
    const field = await screen.findByLabelText('Dokument');
    const style = Object.assign({}, ...[field.props.style].flat(Infinity).filter(Boolean)) as { minHeight?: number; borderRadius?: number; paddingHorizontal?: number };
    expect(style.minHeight).toBe(88);
    // r14-fm1 (N309): the read card's corner is a control's, 4 (before 8)
    expect(style.borderRadius).toBe(4);
    expect(style.paddingHorizontal).toBe(14);
  });

  // r14-gl7 Nachbesserung (R14-GL7-B4): the details' editor waits for `ready` (the panel stands open); its width laid out before
  // rendered it once more while the panel glided open (web: DocumentEditor 4 per opening, limit 3)
  it('before ready a layout of its width renders nothing; ready takes the width with the load; once ready a new width renders', async () => {
    const id = await doc('Eins');
    const layout = (width: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width, height: 120 } } });
    setPerfEnabled(true);
    try {
      await render(<DocumentEditor documentId={id} variant="panel" oneField ready={false} />);
      probeWindowStart('b4-before');
      await fireEvent(screen.root!, 'layout', layout(320));
      const before = probeWindowStop().DocumentEditor ?? 0;
      probeWindowStart('b4-ready');
      await screen.rerender(<DocumentEditor documentId={id} variant="panel" oneField ready />);
      expect(await screen.findByText('Eins')).toBeTruthy();
      const ready = probeWindowStop().DocumentEditor ?? 0;
      // the width arrived: the writing field (asked for by the host) stands at it
      await screen.rerender(<DocumentEditor documentId={id} variant="panel" oneField ready writeRequest={1} />);
      await advance(50);
      expect(await screen.findByLabelText('Dokument')).toBeTruthy();
      const width = mockFieldWidth.last;
      probeWindowStart('b4-after');
      await fireEvent(screen.root!, 'layout', layout(300));
      const after = probeWindowStop().DocumentEditor ?? 0;
      console.log(`[R14-GL7-B4] vor ready ${before}, ready ${ready}, danach neue Breite ${after}, Breite ${width}`);
      expect({ before, readyAtMost2: ready <= 2, width, after }).toEqual({ before: 0, readyAtMost2: true, width: 320, after: 1 });
    } finally {
      setPerfEnabled(false);
    }
  });
});

describe('DocumentEditor – styled writing natively (r13-u14, U-E16)', () => {
  type HostNode = { type: string; props: Record<string, unknown>; children: (HostNode | string)[] | null };
  /** The text the styled field shows: its Text pieces joined. */
  const shown = () => {
    const input = screen.getByLabelText('Dokument') as unknown as HostNode;
    let out = '';
    const walk = (node: HostNode | string) => {
      if (typeof node === 'string') out += node;
      else (node.children ?? []).forEach(walk);
    };
    (input.children ?? []).forEach(walk);
    return { value: input.props.value, text: out };
  };

  beforeEach(() => {
    mockStyled.on = true;
  });
  afterEach(() => {
    mockStyled.on = false;
  });

  it('the document as styled pieces (no `value`); what is typed is saved byte for byte', async () => {
    const id = await doc('# Titel\n**fett**');
    await render(editor({ documentId: id }));
    await screen.findByLabelText('Dokument');
    expect(shown()).toEqual({ value: undefined, text: '# Titel\n**fett**' });
    const typed = '# Titel\n**fett** äöü ß 👍🏽\n- [ ] Kästchen';
    await fireEvent.changeText(screen.getByLabelText('Dokument'), typed);
    expect(shown().text).toBe(typed);
    await advance(500);
    await settle();
    expect(await stored(id)).toBe(typed);
  });

  it('a change over 200 kB is refused before it reaches the document: toast, the field mounted anew with the old text', async () => {
    const id = await doc('klein');
    await render(editor({ documentId: id }));
    await fireEvent.changeText(await screen.findByLabelText('Dokument'), 'klein' + 'ä'.repeat(100_001));
    expect(state().toast?.text).toBe(TOO_LARGE_TOAST);
    expect(shown().text).toBe('klein');
    await advance(500);
    await settle();
    expect(await stored(id)).toBe('klein');
  });

  it('above 30,000 characters the plain field with `value` (the fallback); typing there saves as before', async () => {
    const long = 'a'.repeat(30_001);
    const id = await doc(long);
    await render(editor({ documentId: id }));
    expect((await screen.findByDisplayValue(long)).props.value).toBe(long);
    await fireEvent.changeText(screen.getByDisplayValue(long), long + ' b');
    await advance(500);
    await settle();
    expect(await stored(id)).toBe(long + ' b');
  });
});
