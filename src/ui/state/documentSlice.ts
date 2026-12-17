// Documents in the app store (r12c/p15b requirement 3; Konzept §15
//). appStore.ts mixes this slice in and hands it its internals
// (write chain, undo stack, toast).
//
// In memory: the library index `docIndex` (DocumentMeta per id, never the text) and every link `docLinks` (per item, in order),
// loaded at the start from document_meta and item_documents, then kept up to date from what is written – never by listing
// again. The plain-text index (folded text per id) is the deliberate exception to: built only on
// the first search (or the first visit of „Editor & Dateien“, 16a), after the first frame, in portions of at most 100 documents
// or 8 ms; afterwards a save folds exactly its document again. A small preload store holds the texts that are about to be shown
// (a selection reads the first document of its item, at most 8 entries besides those an open editor holds), updated by every
// write – an editor mounting after the opening glide finds its text there (requirement 4 (e)).
//
// One version per document (C-E14): every local write takes a new revision and remembers it for this app session; a save on a
// stale base makes a conflict copy only when the stored revision is not one of ours (a sync, an import, another tab). At most
// one writer per document (`documentWriter`); a task ticked in a reading instance first lets the writer save, then toggles the
// newest text. A failed save keeps its draft in `unsavedDrafts` (not persisted) until a save succeeds. Actions write one undo
// entry with the sections `documents` and `documentLinks` (C-E12) in the same transaction as the rows (applyChangeSet); undo
// and redo apply them in one transaction as well (applySections). Text gets one entry per editing session (textSession.ts).

import { adoptLinkPlan, copyTitle, DOCUMENT_SIZE, documentEditOutcome, documentFromMeta, documentLinkKey, groupLinks, linkCounts, type LinksByItem, metaOf, moveLinkPlan, nextLinkSort, snapshotOfMeta, withLinks, withoutDocumentLinks, withoutItemLinks } from '@/core/domain/documents';
import { foldText, type HighlightParts, rowSnippet, searchDocuments } from '@/core/domain/documentSearch';
import { plainTextOf, utf8Size } from '@/core/domain/markdownBlocks';
import { type ImportDocument, importedLabel, importResultText } from '@/core/domain/markdownImport';
import { appendConflictCopy, toggleTaskItem } from '@/core/domain/markdownTasks';
import { applyPatch } from '@/core/domain/moveRules';
import { TEXT_SESSION_IDLE_MS, type TextSessionClock, textSessionEntry, textSessionStep } from '@/core/domain/textSession';
import type { CategoryColorKey, Document, DocumentKind, DocumentMeta, DocumentSnapshot, Id, Item, ItemDocument, Millis, Patch, SectionEdit, UndoEntry } from '@/core/domain/types';
import { TITLE_MAX, validateDocument } from '@/core/domain/validate';
import type { ChangeSet, DocumentLinkRef, Repository } from '@/core/store/repository';
import { invertPatches, joinChangeSets, type UndoDirection } from '@/core/store/undo';
import { heldTextRead } from '@/dev/textReadSwitch';
import { newId } from '@/platform/ids';

import { type CardRemoval, removalChangeSet, removalSections } from './canvasSlice';

/** Result of a text save (r12c/p15b requirement 3): 'missing' = the document is gone (removed meanwhile), nothing written. */
export type SaveTextResult = { ok: true } | { ok: false; reason: 'size' | 'write' | 'missing' };

export interface NewDocument {
  kind: DocumentKind;
  title?: string;
  markdown?: string;
  colorKey?: CategoryColorKey;
  /** Item to hang the new document on (at the end of its list). */
  linkTo?: Id;
  /** Id chosen by the caller (an editor that keeps writing into the document before the create has resolved). */
  id?: Id;
  /**
   * Created by typing (the first save of an editor): no entry and no toast of its own – the editing session that created it
   * writes one entry „Dokument angelegt: …“ when it ends (textSession.ts), undone in one step with the link.
   */
  quiet?: boolean;
}

export interface DocumentSearchResult {
  /** Matching documents: title hits first, then text hits, each newest first. */
  ids: Id[];
  /** The plain-text index is still being built: text hits may be missing yet („Inhalt wird durchsucht …“). */
  contentPending: boolean;
}

/** The editor instance that writes a document (C-E14: at most one writer per document). */
export interface DocumentWriter {
  docId: Id;
  instanceKey: string;
}

export interface DocumentState {
  /** Library index: one row per document, without text. A write replaces the map (new identity) – select narrowly (L-04). */
  docIndex: ReadonlyMap<Id, DocumentMeta>;
  /** Every link per item, in order; a change replaces only the touched items' lists. */
  docLinks: LinksByItem;
  /**
   * Documents per item, derived from `docLinks` (r12c/p16b1 requirement 2): a card selects its own number from it (a primitive),
   * never the links. A new map only when a count changes – an autosave or a reorder keeps it.
   */
  docCountByItem: ReadonlyMap<Id, number>;
  /** Items with at least one document (the board's card heights: the meta line with the paperclip); new only when that set changes. */
  docItems: ReadonlySet<Id>;
  /** Plain-text index: not built, being built, ready. */
  docTextStatus: 'idle' | 'loading' | 'ready';
  /** The instance writing a document; the other instances of that document read along (requirement 4 (b)). */
  documentWriter: DocumentWriter | undefined;
  /** Text of a save that failed, per document, until a save succeeds (not persisted; requirement 4 (d)). */
  unsavedDrafts: ReadonlyMap<Id, string>;
}

/** Why an editor ends its editing session (the idle end comes from the store's own timer). */
export type TextSessionEndReason = 'blur' | 'switch' | 'escape';

export interface DocumentActions {
  /** New document or note (one undo entry with the link, if any); resolves to its id, undefined = rejected (toast). */
  createDocument(input: NewDocument): Promise<Id | undefined>;
  renameDocument(id: Id, title: string): Promise<boolean>;
  setDocumentColor(id: Id, colorKey: CategoryColorKey | undefined): Promise<boolean>;
  /** Removes the document with all its links; undo brings back document, links and their order. */
  deleteDocument(id: Id): Promise<boolean>;
  linkDocument(itemId: Id, documentId: Id): Promise<boolean>;
  unlinkDocument(itemId: Id, documentId: Id): Promise<boolean>;
  /**
   * The document leaves `fromItemId` and hangs on `toItemId` (r12c/p16b2 Anf. 3: a chip released with Alt) – lösen und
   * verknüpfen in ONE undo entry; false when there is nothing to move (moveLinkPlan).
   */
  moveDocument(fromItemId: Id, toItemId: Id, documentId: Id): Promise<boolean>;
  /**
   * Every document of `sourceItemId` that `targetItemId` does not carry yet hangs on it too, after its own (r12c/p16b2 Anf. 5:
   * a card dropped with Shift on another; n:m, no copies) – one undo entry; false when there is nothing to take (adoptLinkPlan).
   */
  adoptDocuments(sourceItemId: Id, targetItemId: Id): Promise<boolean>;
  /** New order of the documents of an item (`documentIds` = exactly its documents). */
  reorderItemDocuments(itemId: Id, documentIds: Id[]): Promise<boolean>;
  /**
   * Autosave of a text (never links): the revision changes at once in `docIndex`; the write runs in the write chain against the
   * stored revision. `baseUpdatedAt` = revision the draft is based on: differs the stored one and is not of this app session, the
   * stored text stays and the draft stands as a conflict copy below it. Without base no comparison. Each save continues the
   * editing session of the document (one undo entry per session).
   */
  saveDocumentText(documentId: Id, markdown: string, baseUpdatedAt?: Millis): Promise<SaveTextResult>;
  /**
   * Ticks a task in the newest text of the document (a writer elsewhere saves its pending text first): `shown` is the text the
   * reading instance shows, used when the newest text is not in memory. One undo entry per tick.
   */
  toggleDocumentTask(documentId: Id, index: number, checked: boolean, shown: string): Promise<SaveTextResult>;
  /** The editing session of the document ends (blur, switch, Esc): its undo entry is written after its last save. */
  endTextSession(documentId: Id, reason: TextSessionEndReason): void;
  /** The documents of an item in their order (reads their texts). */
  documentsFor(itemId: Id): Promise<Document[]>;
  /** The text in the preload store, if there (no read). */
  peekDocument(id: Id): Document | undefined;
  /**
   * Reads the document into the preload store (after the writes queued so far); resolves to the newest text known. A load of the
   * store meanwhile (r13-pw1, V521) reads it again from the new data set; undefined only for a document not in the index.
   */
  preloadDocument(id: Id): Promise<Document | undefined>;
  /** Preloads the first document of an item (a selection, requirement 4 (e)). */
  preloadItemDocument(itemId: Id): void;
  /** Keeps the document in the preload store while an editor shows it; returns the release. */
  retainDocument(id: Id): () => void;
  /** This instance writes the document (another writer saves first and turns to reading); `flush` saves its pending text. */
  claimDocumentWriter(documentId: Id, instanceKey: string, flush: () => void): void;
  releaseDocumentWriter(documentId: Id, instanceKey: string): void;
  /** Drops the unsaved draft of a document (the editor's „Verwerfen“). */
  discardUnsavedDraft(documentId: Id): void;
  /** Builds the plain-text index in portions (idempotent; a running build is returned). */
  loadDocTextIndex(): Promise<void>;
  /** Search in the core over index and plain-text index; starts building the plain-text index if needed. Reads no document. */
  searchDocuments(query: string): DocumentSearchResult;
  /**
   * The library row's excerpt around the first hit of `query` in the plain text (r12c/p16a requirement 2; rowSnippet: after the
   * title, short lead) – from the plain-text index, never read; undefined while the index does not hold the document or the text
   * has no hit.
   */
  documentSnippet(id: Id, query: string): HighlightParts | undefined;
  /** A copy of the document with „(Kopie)“ in its title, one undo entry (Strg/Cmd+D, menu „Duplizieren“); resolves to its id. */
  duplicateDocument(id: Id): Promise<Id | undefined>;
  /** Size of the plain-text index: documents and characters (the memory budget of requirement 3, measured in src/dev/docProbe.ts). */
  docTextStats(): { docs: number; chars: number };
  /**
   * Imported Markdown files (r12c/p16c): one document each (kind 'document', no links), all in ONE undo entry „n Dokumente importiert“;
   * the first file is the newest in the library. `note` = what the toast says about the files left out. Resolves to the new ids in the
   * order of the files; [] = nothing written (a document over the size limit rejects the whole call, toast).
   */
  importDocuments(docs: readonly ImportDocument[], note?: string): Promise<Id[]>;
  /**
   * The document for a file export (r12c/p16c): the writer saves its pending text first; the title as the library shows it and the
   * newest text (a draft whose save failed counts – it is what the editor shows). undefined: the document is gone.
   */
  documentForExport(id: Id): Promise<{ title: string; markdown: string } | undefined>;
}

type Staged<T> = { done: T } | { write: () => Promise<T> };

/**
 * Rows of one slice's undo sections for a composed entry (r12c/p17a): merged into the one change set of applySections, and its
 * memory updated by `commit` after the transaction (a failing write leaves memory as it was).
 */
export interface SectionPart {
  changeSet: ChangeSet;
  commit: () => void;
}

/**
 * R14-WN1-B2 (W1-4): the links an undo's or a redo's removal of items takes along (`own`: the entry's and those this tab wrote
 * itself) and the items with any other stored link (`held`: another tab's or another device's – they stay with it).
 */
export interface RemovalLinks {
  own: DocumentLinkRef[];
  held: ReadonlySet<Id>;
}

/** What the slice needs of the app store (its internals, appStore.ts). */
export interface DocumentSliceContext {
  get: () => DocumentState & { items: Record<Id, Item>; showToast(text: string, canUndo?: boolean): void };
  set: (partial: Partial<DocumentState>) => void;
  repo: () => Repository;
  /** r14-sp: a change set with the store's net (canvasSlice.ts, CanvasSliceContext.persist); false when it waits. */
  persist: (cs: ChangeSet, undo?: UndoEntry) => Promise<boolean>;
  /** R14-SP-B2: the newest row of a document that waits for „Erneut versuchen“ (core/store/heldWrites.ts, heldDocumentRow). */
  waitingDocument?: (id: Id) => Document | undefined;
  runStaged: <T>(memory: () => Staged<T>) => Promise<T>;
  enqueueOperation: <T>(op: () => Promise<T>) => Promise<T>;
  /** A job at the end of the write chain (reads that must see every write queued before them). */
  enqueueWrite: <T>(job: () => Promise<T>) => Promise<T>;
  /** A new action begins (redo is dropped, a standing undo toast loses its button). */
  beginUndo: (entryId: Id) => void;
  /** The entry is in the log already (written with its rows): only onto the stack. */
  pushLogged: (entry: UndoEntry) => Promise<void>;
  /** Writes the entry into the log and onto the stack (a text session's entry, written after its last save). */
  pushEntry: (entry: UndoEntry) => Promise<void>;
  actionView: () => Pick<UndoEntry, 'view'>;
  conflictLabel: (at: Millis) => string;
  /**
   * Item field patches into memory (undo/redo of an entry with sections and patches). WN1 (RV-W1-6): only the fields memory still
   * shows as the entry left them, as the guarded write keeps them.
   */
  applyItemPatchesToMemory: (patches: Patch[], at: Millis) => void;
  /**
   * Items an entry with sections creates or removes (r12c/p17c: „Als Aufgabe anlegen …“ – its existence patch) into memory after
   * the transaction: put the created ones, drop the removed ones (and their selection). The links follow in the slice itself. WN1
   * (RV-W1-2): `guard` – the removed items as the entry left them; one memory shows otherwise (another tab changed it) stays, as
   * one in `held` (R14-WN1-B2: with a stored link that is not its own, ownLinksOf).
   */
  itemsExistenceToMemory?: (created: readonly Item[], removed: readonly Id[], guard?: readonly Item[], held?: ReadonlySet<Id>) => void;
  /**
   * R14-WN1-B2: the links of these items an undo's or a redo's removal may take along – `entry`'s and those this tab wrote itself
   * – and the items with any other stored link (they stay); read before the write. Without it: `entry`, none held.
   */
  ownLinksOf?: (items: readonly Id[], entry: readonly DocumentLinkRef[]) => Promise<RemovalLinks>;
  /** r12c/p17a: the pinboard cards of these documents – deleting a document takes them along in the same entry. */
  cardsOfDocuments?: (ids: readonly Id[]) => CardRemoval | undefined;
}

/** Internals for appStore.ts (start, item deletion, sync). */
export interface DocumentSliceInternals {
  /** Fresh index after a (re)load; forgets the revisions, sessions, drafts and both in-memory text stores. */
  resetIndex(metas: readonly DocumentMeta[], links: readonly ItemDocument[]): void;
  /** Documents written outside the slice's actions (sync). */
  documentsWritten(docs: readonly Document[]): void;
  documentsRemoved(ids: readonly Id[]): void;
  linksChanged(put: readonly ItemDocument[], remove: readonly DocumentLinkRef[]): void;
  itemsRemoved(ids: readonly Id[]): void;
  /** Documents another slice created in its own action (r12c/p17a: a note on a pinboard): index, preload, own revision. */
  documentsCreated(docs: readonly Document[]): void;
  /** Their writers save pending text now (r12c/p17a: a copy of a note holds everything typed so far). */
  flushWriters(ids: readonly Id[]): void;
  /**
   * Before another slice's operation that changes the document (r12c/p17c: a note becomes a document): its writer saves pending
   * text and an open editing session of it ends (its entry lands below the operation's), as deleteDocument does.
   */
  settleText(id: Id): void;
  /** Inside that operation (in the write chain): a session of it that began meanwhile ends now, its entry first. */
  endSessionNow(id: Id): Promise<void>;
  /**
   * Undo/redo of an entry with sections, in one transaction (C-E12 (4)). `extra` = the rows another slice adds for its own
   * sections of the entry (r12c/p17a: pinboards and cards) – written in the same transaction, `commit` after it succeeded.
   */
  applySections(entry: UndoEntry, direction: UndoDirection, extra?: SectionPart): Promise<void>;
  /** Did the last undo or redo set a conflict copy (the store names it in its toast)? Reading resets it. */
  takeConflictNote(): boolean;
}

/** At most this many documents per portion of the plain-text index, and at most this much work per task (requirement 3). */
const TEXT_PAGE = 100;
const TEXT_SLICE_MS = 8;
/** Entries of the preload store besides the documents open editors hold (requirement 4 (e): „höchstens 8 Einträge“). */
export const PRELOAD_MAX = 8;

const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

const labelOf = (kind: DocumentKind | undefined, what: string) => `${kind === 'note' ? 'Notiz' : 'Dokument'} ${what}`;

/** An open editing session (textSession.ts) with what its undo entry needs. */
interface OpenSession extends TextSessionClock {
  /** The document before the session; null = the session created it; undefined = not known yet (read before the first write). */
  before: Document | null | undefined;
  /** Link made with a document the session created. */
  link?: ItemDocument;
  /** The document as the session's last save wrote it. */
  after?: Document;
  view: Pick<UndoEntry, 'view'>;
  timer?: ReturnType<typeof setTimeout>;
  /** Its entry is written (never twice). */
  pushed?: boolean;
}

export function createDocumentSlice(ctx: DocumentSliceContext): { state: DocumentState; actions: DocumentActions; internals: DocumentSliceInternals } {
  const { get, set } = ctx;
  /** Revisions written by this app session, per document (C-E14). */
  const ownRevisions = new Map<Id, Set<Millis>>();
  /** Folded plain text per document (the plain-text index); filled by loadDocTextIndex, then by every write. */
  const textIndex = new Map<Id, string>();
  /**
   * The plain text itself per document, beside its folded form (r12c/p16a requirement 2): the library's snippet around a hit in
   * the content shows the original letters (umlauts, capitals) without reading the document. Both are one-byte strings for Latin-1
   * text since 16a's foldText – together about the memory the folded index alone took before (measured in the Nachweis).
   */
  const plainIndex = new Map<Id, string>();
  /** Documents written while the index is being built: the build does not overwrite their newer text. */
  const textWritten = new Set<Id>();
  let textBuild: Promise<void> | undefined;
  let textGeneration = 0;
  /** Preload store: full documents in recency order (oldest first); `pins` = documents open editors hold. */
  const preload = new Map<Id, Document>();
  const pins = new Map<Id, number>();
  const preloading = new Map<Id, Promise<Document | undefined>>();
  /** The writer's flush per document (claimDocumentWriter). */
  const writerFlush = new Map<Id, { instanceKey: string; flush: () => void }>();
  let session: OpenSession | undefined;
  /** The last applySections set a conflict copy (takeConflictNote). */
  let conflictNote = false;

  const remember = (id: Id, revision: Millis) => {
    let set_ = ownRevisions.get(id);
    if (!set_) ownRevisions.set(id, (set_ = new Set()));
    set_.add(revision);
  };
  const isOwn = (id: Id, revision: Millis) => !!ownRevisions.get(id)?.has(revision);

  // ── preload store ──

  const evict = () => {
    let unpinned = 0;
    for (const id of preload.keys()) if (!pins.has(id)) unpinned += 1;
    for (const id of preload.keys()) {
      if (unpinned <= PRELOAD_MAX) break;
      if (pins.has(id)) continue;
      preload.delete(id);
      unpinned -= 1;
    }
  };
  /** Most recent use: to the end of the order. */
  const touch = (doc: Document) => {
    preload.delete(doc.id);
    preload.set(doc.id, doc);
    evict();
  };
  /** The preloaded text, if it is the revision the index shows. */
  const currentPreload = (id: Id): Document | undefined => {
    const doc = preload.get(id);
    const meta = get().docIndex.get(id);
    return doc && meta && doc.updatedAt === meta.updatedAt ? doc : undefined;
  };

  const setDraft = (id: Id, markdown: string | undefined) => {
    const drafts = get().unsavedDrafts;
    if (markdown === undefined) {
      if (!drafts.has(id)) return;
      const next = new Map(drafts);
      next.delete(id);
      set({ unsavedDrafts: next });
    } else if (drafts.get(id) !== markdown) set({ unsavedDrafts: new Map(drafts).set(id, markdown) });
  };

  /** The links and what the cards read from them (counts, items with documents), each new only where it changed. */
  const linksState = (links: LinksByItem): Pick<DocumentState, 'docLinks' | 'docCountByItem' | 'docItems'> => {
    const next = linkCounts(links, { counts: get().docCountByItem, items: get().docItems });
    return { docLinks: links, docCountByItem: next.counts, docItems: next.items };
  };

  const foldInto = (doc: Document) => {
    const status = get().docTextStatus;
    if (status === 'idle') return; // the build reads it from the database
    const plain = plainTextOf(doc.markdown);
    textIndex.set(doc.id, foldText(plain));
    plainIndex.set(doc.id, plain);
    if (status === 'loading') textWritten.add(doc.id);
  };

  const documentsWritten = (docs: readonly Document[]) => {
    if (docs.length === 0) return;
    const index = new Map(get().docIndex);
    for (const d of docs) {
      index.set(d.id, metaOf(d));
      foldInto(d);
      if (preload.has(d.id)) preload.set(d.id, d); // keeps its place in the order
    }
    set({ docIndex: index });
  };

  const documentsRemoved = (ids: readonly Id[]) => {
    const present = ids.filter((id) => get().docIndex.has(id));
    const loading = get().docTextStatus === 'loading';
    for (const id of ids) {
      textIndex.delete(id);
      plainIndex.delete(id);
      if (loading) textWritten.add(id);
      preload.delete(id);
      setDraft(id, undefined);
    }
    const links = withoutDocumentLinks(get().docLinks, ids);
    if (present.length === 0) {
      if (links !== get().docLinks) set(linksState(links));
      return;
    }
    const index = new Map(get().docIndex);
    for (const id of present) index.delete(id);
    set({ docIndex: index, ...linksState(links) });
  };

  const linksChanged = (put: readonly ItemDocument[], remove: readonly DocumentLinkRef[]) => {
    const next = withLinks(get().docLinks, put, remove);
    if (next !== get().docLinks) set(linksState(next));
  };

  // ── editing sessions (one undo entry per session, textSession.ts) ──

  /** The session's entry onto the stack – called in the write chain, after the session's last save. */
  const pushSessionEntry = async (s: OpenSession) => {
    if (s.pushed || !s.after || s.before === undefined) return;
    s.pushed = true;
    const entry = textSessionEntry({ id: newId(), at: Date.now(), before: s.before, after: s.after, link: s.link, ...s.view });
    if (!entry) return;
    ctx.beginUndo(entry.id);
    await ctx.pushEntry(entry);
  };

  /** Closes the session in memory (no further input joins it). */
  const close = (s: OpenSession) => {
    if (s.timer) clearTimeout(s.timer);
    s.timer = undefined;
    if (session === s) session = undefined;
  };

  /** Ends the session: its entry is written behind the saves queued so far. */
  const finish = (s: OpenSession) => {
    close(s);
    void ctx.runStaged<void>(() => ({ write: () => pushSessionEntry(s) })).catch((e: unknown) => console.warn('Textfassung nicht ins Rückgängig übernommen', e));
  };

  const armIdle = (s: OpenSession) => {
    if (s.timer) clearTimeout(s.timer);
    s.timer = setTimeout(() => {
      const step = textSessionStep(session, { type: 'tick', at: s.lastInputAt + TEXT_SESSION_IDLE_MS });
      if (session === s && step.ended) finish(s);
    }, TEXT_SESSION_IDLE_MS);
  };

  /** Input for a document: continues its open session or starts one (ending another). */
  const noteInput = (docId: Id, start: () => Pick<OpenSession, 'before' | 'link'>): OpenSession => {
    const step = textSessionStep(session, { type: 'input', docId, at: Date.now() });
    if (session && !step.ended) {
      session.lastInputAt = step.session!.lastInputAt;
      armIdle(session);
      return session;
    }
    if (session) finish(session);
    const s: OpenSession = { ...step.session!, ...start(), view: ctx.actionView() };
    session = s;
    armIdle(s);
    return s;
  };

  /** Push an action's entry (already in the log), with its toast. */
  const finishAction = async (entry: UndoEntry, toast = true) => {
    await ctx.pushLogged(entry);
    if (toast) get().showToast(entry.label, true);
  };

  /** The text save in the write chain: against the stored revision from the index row (a save reads no document). */
  const writeText = async (id: Id, markdown: string, base: Millis | undefined, at: Millis, s: OpenSession | undefined): Promise<SaveTextResult> => {
    const r = ctx.repo();
    let stored = await r.documents.meta(id);
    // R14-SP-B2: a row of this document waits for „Erneut versuchen“ (its creation, a rename, a colour) and is newer than the
    // database's: written first, so the text goes on top of it – on the database's row the save would write the old title back,
    // and the retry would then drop the waiting row (its revision is no longer the index's). Refused, the save fails as a whole.
    const waiting = ctx.waitingDocument?.(id);
    if (waiting && get().docIndex.has(id) && (!stored || waiting.updatedAt > stored.updatedAt)) {
      await r.applyChangeSet({ documents: [waiting] });
      stored = await r.documents.meta(id);
    }
    if (!stored) return { ok: false, reason: 'missing' };
    const foreign = base !== undefined && stored.updatedAt !== base && !isOwn(id, stored.updatedAt);
    if (foreign) {
      // only a conflict reads its own document
      const full = await r.documents.get(id);
      if (!full) return { ok: false, reason: 'missing' };
      if (s) s.before = full; // the session now edits the stored version: its undo goes back to that, never past the sync
      if (full.markdown !== markdown) {
        // a revision of its own, also within the same millisecond: the editors that showed the draft at `at` follow it
        const when = Math.max(Date.now(), full.updatedAt + 1, at + 1);
        const merged: Document = { ...full, markdown: appendConflictCopy(full.markdown, markdown, ctx.conflictLabel(when)), updatedAt: when };
        await r.applyChangeSet({ documents: [merged] });
        remember(id, when);
        touch(merged);
        documentsWritten([merged]);
        if (s) s.after = merged;
        get().showToast('Dokument auf einem anderen Gerät geändert – dein Entwurf steht als Konfliktkopie darunter');
      } else {
        touch(full);
        documentsWritten([full]);
        if (s) s.after = full;
      }
      return { ok: true };
    }
    if (s && s.before === undefined) s.before = (await r.documents.get(id)) ?? undefined; // once per session, when not preloaded
    const doc = documentFromMeta(stored, markdown, Math.max(at, stored.updatedAt + 1));
    await r.applyChangeSet({ documents: [doc] });
    remember(id, doc.updatedAt);
    if (s) s.after = doc;
    const shown = get().docIndex.get(id);
    if (!shown || shown.updatedAt !== doc.updatedAt || shown.ownTitle !== stored.ownTitle) {
      touch(doc);
      documentsWritten([doc]);
    }
    return { ok: true };
  };

  /**
   * A text write as one staged operation: `nextOf` gets the newest text in memory (undefined = not preloaded) and gives the text
   * to write; memory (index, preload store, session) at once, the write in the chain.
   */
  const stageText = (documentId: Id, nextOf: (latest: string | undefined) => string, base: (meta: DocumentMeta) => Millis | undefined, single: boolean): Promise<SaveTextResult> =>
    ctx.runStaged<SaveTextResult>(() => {
      const meta = get().docIndex.get(documentId);
      if (!meta) return { done: { ok: false, reason: 'missing' } };
      const before = currentPreload(documentId);
      const markdown = nextOf(before?.markdown);
      if (utf8Size(markdown) > DOCUMENT_SIZE) {
        setDraft(documentId, markdown);
        return { done: { ok: false, reason: 'size' } };
      }
      const baseRevision = base(meta);
      // the revision changes at once (C-E14): other views of the same document see a revision of this session
      const at = Math.max(Date.now(), meta.updatedAt + 1);
      const s = noteInput(documentId, () => ({ before }));
      // a one-step session (a ticked task): closed at once, its entry follows this save (not an earlier save of it)
      if (single) close(s);
      remember(documentId, at);
      const doc = documentFromMeta(meta, markdown, at);
      touch(doc);
      documentsWritten([doc]);
      return {
        write: async () => {
          let result: SaveTextResult;
          try {
            result = await writeText(documentId, markdown, baseRevision, at, s);
          } catch (e) {
            console.warn('Dokument speichern fehlgeschlagen', e);
            // back to the stored row, unless something newer is shown meanwhile
            if (get().docIndex.get(documentId)?.updatedAt === at) set({ docIndex: new Map(get().docIndex).set(documentId, meta) });
            if (preload.get(documentId)?.updatedAt === at) preload.delete(documentId);
            result = { ok: false, reason: 'write' };
          }
          if (result.ok) setDraft(documentId, undefined);
          // r14-sp: „missing“ while the index still shows it – its creation waits for „Erneut versuchen“: the draft stays too
          else if (result.reason !== 'missing' || get().docIndex.has(documentId)) setDraft(documentId, markdown);
          if (single) await pushSessionEntry(s);
          return result;
        },
      };
    });

  /** A field edit (rename, colour) as one action: index row at once, the write reads its own document for the text. */
  const editFields = (id: Id, fields: Partial<Pick<Document, 'title' | 'colorKey'>>, what: string): Promise<boolean> =>
    ctx.runStaged<boolean>(() => {
      const meta = get().docIndex.get(id);
      if (!meta) return { done: false };
      const before = snapshotOfMeta(meta);
      const after: DocumentSnapshot = { ...before };
      if ('title' in fields) after.title = fields.title ?? '';
      if ('colorKey' in fields) {
        if (fields.colorKey === undefined) delete after.colorKey;
        else after.colorKey = fields.colorKey;
      }
      if (after.title === before.title && after.colorKey === before.colorKey) return { done: false };
      const at = Math.max(Date.now(), meta.updatedAt + 1);
      after.updatedAt = at;
      const entry: UndoEntry = { id: newId(), at, label: labelOf(meta.kind, what), patches: [], documents: [{ id, before, after }], ...ctx.actionView() };
      ctx.beginUndo(entry.id);
      remember(id, at);
      // the display title of an emptied title comes from the text: the write sets the exact row
      const shown: DocumentMeta = { ...meta, ownTitle: after.title, title: after.title.trim() || meta.title, updatedAt: at };
      if (after.colorKey === undefined) delete shown.colorKey;
      else shown.colorKey = after.colorKey;
      set({ docIndex: new Map(get().docIndex).set(id, shown) });
      return {
        write: async () => {
          const r = ctx.repo();
          const stored = await r.documents.get(id);
          if (!stored) return false;
          const doc: Document = { ...stored, title: after.title, updatedAt: Math.max(at, stored.updatedAt + 1) };
          if (after.colorKey === undefined) delete doc.colorKey;
          else doc.colorKey = after.colorKey;
          // r14-sp: with the net – refused twice, the index shows the waiting row (its revision), no entry, the hint stands
          const saved = await ctx.persist({ documents: [doc] }, entry);
          remember(id, doc.updatedAt);
          documentsWritten([doc]);
          if (!saved) return true;
          await finishAction(entry);
          return true;
        },
      };
    });

  const internals: DocumentSliceInternals = {
    resetIndex(metas, links) {
      ownRevisions.clear();
      textIndex.clear();
      plainIndex.clear();
      textWritten.clear();
      textBuild = undefined;
      textGeneration += 1;
      preload.clear();
      preloading.clear();
      writerFlush.clear();
      if (session) close(session); // a rebuild empties the undo log: no entry for a session over it
      const grouped = groupLinks(links);
      const counted = linkCounts(grouped);
      set({ docIndex: new Map(metas.map((m) => [m.id, m])), docLinks: grouped, docCountByItem: counted.counts, docItems: counted.items, docTextStatus: 'idle', documentWriter: undefined, unsavedDrafts: new Map() });
    },
    documentsWritten,
    documentsRemoved,
    linksChanged,
    documentsCreated(created) {
      for (const d of created) {
        remember(d.id, d.updatedAt);
        touch(d);
      }
      documentsWritten(created);
    },
    flushWriters(ids) {
      for (const id of ids) writerFlush.get(id)?.flush();
    },
    settleText(id) {
      writerFlush.get(id)?.flush();
      if (session?.docId === id) finish(session);
    },
    async endSessionNow(id) {
      if (session?.docId !== id) return;
      const s = session;
      close(s);
      await pushSessionEntry(s);
    },
    takeConflictNote() {
      const note = conflictNote;
      conflictNote = false;
      return note;
    },
    itemsRemoved(ids) {
      const next = withoutItemLinks(get().docLinks, ids);
      if (next !== get().docLinks) set(linksState(next));
    },
    async applySections(entry, direction, extra) {
      const r = ctx.repo();
      const at = Date.now();
      // r14-w1 (W1-4): an undo or redo writes items field by field only where the other tab left them (documents keep their own
      // revision check below)
      const cs: ChangeSet = { guarded: true };
      const puts: Document[] = [];
      const removes: Id[] = [];
      let conflict = false;
      for (const edit of entry.documents ?? []) {
        const current = await r.documents.get(edit.id);
        const out = documentEditOutcome(current, edit as SectionEdit<DocumentSnapshot>, direction, {
          at: Math.max(at, (current?.updatedAt ?? 0) + 1),
          ownRevision: !!current && isOwn(edit.id, current.updatedAt),
          conflictLabel: ctx.conflictLabel(at),
        });
        if (out.put) puts.push(out.put);
        if (out.remove) {
          removes.push(edit.id);
          // what goes is the document as it is now (text typed or synced since the action): the entry keeps it, so the way
          // back (redo of „created“, undo of „removed“ again) brings back exactly that – never an older snapshot
          if (current) {
            if (direction === 'undo') edit.after = current;
            else edit.before = current;
          }
        }
        if (out.conflict) conflict = true;
      }
      // item patches of a composed entry: field patches, and since r12c/p17c existence patches (creationPatch in appStore.ts:
      // `before: { id: undefined }` → the whole item) – an item that appears is written with the entry's rows, one that goes is
      // removed with its links, in the same transaction
      const patches = direction === 'undo' ? invertPatches(entry.patches) : entry.patches;
      const isExistence = (p: Patch) => 'id' in p.after;
      const created = patches.filter((p) => isExistence(p) && p.after.id === p.itemId).map((p) => applyPatch({} as Item, p.after));
      const goneRows = patches.filter((p) => isExistence(p) && p.after.id !== p.itemId);
      const gone = goneRows.map((p) => p.itemId);
      // WN1 (RV-W1-2): an item goes only while it is stored as the entry left it (the existence patch's `before`: the whole item)
      const goneGuard = goneRows.map((p) => applyPatch({} as Item, p.before));
      const fields = patches.filter((p) => !isExistence(p));
      if ((created.length || gone.length) && !ctx.itemsExistenceToMemory) throw new Error('Undo-Eintrag mit Abschnitten und Existenz-Patches braucht itemsExistenceToMemory');
      // links: only between an item and a document that exist after this entry (no link into the void)
      const docAfter = (id: Id) => !removes.includes(id) && (puts.some((d) => d.id === id) || get().docIndex.has(id));
      const itemAfter = (id: Id) => !gone.includes(id) && (created.some((i) => i.id === id) || !!get().items[id]);
      const linkPuts: ItemDocument[] = [];
      const linkRemoves: DocumentLinkRef[] = [];
      for (const edit of entry.documentLinks ?? []) {
        const target = direction === 'undo' ? edit.before : edit.after;
        const source = direction === 'undo' ? edit.after : edit.before;
        if (target) {
          if (itemAfter(target.itemId) && docAfter(target.documentId)) linkPuts.push(target);
        } else if (source) linkRemoves.push({ itemId: source.itemId, documentId: source.documentId });
      }
      if (puts.length) cs.documents = puts;
      if (removes.length) cs.deleteDocumentIds = removes;
      if (linkPuts.length) cs.documentLinks = linkPuts;
      if (linkRemoves.length) cs.deleteDocumentLinks = linkRemoves;
      if (fields.length) cs.itemPatches = fields.map((p) => ({ ...p, after: { ...p.after, updatedAt: at } }));
      if (created.length) cs.items = created;
      // R14-WN1-B2: the links that go with this entry's removed items – its own, those of documents it removes and this tab's; an
      // item with another (another tab's or device's) stays, in the database and in memory
      let held: ReadonlySet<Id> = new Set();
      if (gone.length) {
        const named = [...linkRemoves, ...gone.flatMap((itemId) => removes.map((documentId) => ({ itemId, documentId })))];
        const links = ctx.ownLinksOf ? await ctx.ownLinksOf(gone, named) : { own: named, held };
        held = links.held;
        cs.deleteItemIds = gone;
        cs.before = { ...cs.before, items: goneGuard };
        cs.ownLinks = links.own;
      }
      // an open session of a document this entry changes ends first (its entry would otherwise land above this undo)
      if (session && (puts.some((d) => d.id === session!.docId) || removes.includes(session.docId))) close(session);
      await r.applyChangeSet(extra ? joinChangeSets(extra.changeSet, cs) : cs);
      // memory after the one transaction (a failing write leaves memory and the entry as they were); open editors follow the
      // new revision (requirement 4 (a)); items first, so the links below find them
      if (created.length || gone.length) {
        const shown = new Set(gone.filter((id) => !!get().items[id]));
        ctx.itemsExistenceToMemory?.(created, gone, goneGuard, held);
        // the links of an item that left memory (one memory shows changed by another tab stays, with its links)
        const left = gone.filter((id) => shown.has(id) && !get().items[id]);
        if (left.length) {
          const next = withoutItemLinks(get().docLinks, left);
          if (next !== get().docLinks) set(linksState(next));
        }
      }
      extra?.commit();
      if (fields.length) ctx.applyItemPatchesToMemory(fields, at);
      documentsRemoved(removes);
      for (const d of puts) remember(d.id, d.updatedAt);
      documentsWritten(puts);
      linksChanged(linkPuts, linkRemoves);
      // the undo/redo toast names it (one toast, not two in a row)
      if (conflict) conflictNote = true;
    },
  };

  const actions: DocumentActions = {
    createDocument(input) {
      const markdown = input.markdown ?? '';
      const title = (input.title ?? '').trim();
      const errors = validateDocument({ kind: input.kind, markdown, colorKey: input.colorKey }).map((e) => e.message);
      if (Array.from(title).length > TITLE_MAX) errors.push(`Titel höchstens ${TITLE_MAX} Zeichen`);
      if (errors.length) {
        get().showToast(`Nicht gespeichert: ${errors[0]}`);
        return Promise.resolve(undefined);
      }
      return ctx.runStaged<Id | undefined>(() => {
        const linkTo = input.linkTo;
        if (linkTo !== undefined && !get().items[linkTo]) return { done: undefined };
        if (input.id !== undefined && get().docIndex.has(input.id)) return { done: undefined };
        const at = Date.now();
        const doc: Document = { id: input.id ?? newId(), title, markdown, kind: input.kind, createdAt: at, updatedAt: at };
        if (input.colorKey !== undefined) doc.colorKey = input.colorKey;
        const link: ItemDocument | undefined = linkTo === undefined ? undefined : { itemId: linkTo, documentId: doc.id, sort: nextLinkSort(get().docLinks.get(linkTo) ?? []) };
        remember(doc.id, at);
        touch(doc);
        documentsWritten([doc]);
        if (link) linksChanged([link], []);
        const rows: ChangeSet = { documents: [doc], ...(link ? { documentLinks: [link] } : {}) };
        if (input.quiet) {
          // created by typing: the editing session holds the creation (one entry „Dokument angelegt“ when it ends)
          const s = noteInput(doc.id, () => ({ before: null, link }));
          return {
            write: async () => {
              // r14-sp: with the net (refused twice, the document waits for „Erneut versuchen“ as it shows)
              await ctx.persist(rows);
              s.after = doc;
              return doc.id;
            },
          };
        }
        const entry: UndoEntry = {
          id: newId(),
          at,
          label: labelOf(input.kind, 'angelegt'),
          patches: [],
          documents: [{ id: doc.id, before: null, after: doc }],
          ...(link ? { documentLinks: [{ id: documentLinkKey(link), before: null, after: link }] } : {}),
          ...ctx.actionView(),
        };
        ctx.beginUndo(entry.id);
        return {
          write: async () => {
            // r14-sp: with the net – refused twice, no entry, the hint instead of the toast
            if (!(await ctx.persist(rows, entry))) return doc.id;
            await finishAction(entry);
            return doc.id;
          },
        };
      });
    },

    renameDocument(id, title) {
      const t = title.trim();
      if (Array.from(t).length > TITLE_MAX) {
        get().showToast(`Nicht gespeichert: Titel höchstens ${TITLE_MAX} Zeichen`);
        return Promise.resolve(false);
      }
      return editFields(id, { title: t }, 'umbenannt');
    },

    setDocumentColor(id, colorKey) {
      if (validateDocument({ markdown: '', colorKey }).length) return Promise.resolve(false);
      return editFields(id, { colorKey }, colorKey ? 'eingefärbt' : 'ohne Farbe');
    },

    deleteDocument(id) {
      // the writer saves its pending text first (P15B-B4): the snapshot below holds everything typed, undo brings all of it back
      writerFlush.get(id)?.flush();
      // an open session of the document ends first: its entry lies below the deletion
      if (session?.docId === id) finish(session);
      // the whole operation in the chain: the snapshot reads the document (its text) before it goes
      return ctx.enqueueOperation(async () => {
        // a session of it that began meanwhile (the flushed save waited behind another operation) ends here, below the deletion
        if (session?.docId === id) {
          const s = session;
          close(s);
          await pushSessionEntry(s);
        }
        const r = ctx.repo();
        const doc = await r.documents.get(id);
        if (!doc) return false;
        const links = await r.documents.itemsFor(id);
        // its pinboard cards go with it in the same entry (r12c/p17a): undo brings the document and its cards back
        const cards = ctx.cardsOfDocuments?.([id]);
        const at = Date.now();
        const entry: UndoEntry = {
          id: newId(),
          at,
          label: labelOf(doc.kind, 'gelöscht'),
          patches: [],
          documents: [{ id, before: doc, after: null }],
          ...(links.length ? { documentLinks: links.map((l) => ({ id: documentLinkKey(l), before: l, after: null })) } : {}),
          ...removalSections(cards),
          ...ctx.actionView(),
        };
        ctx.beginUndo(entry.id);
        documentsRemoved([id]);
        cards?.commit();
        // r14-sp: with the net – refused twice, it stays gone from the screen and its removal waits; no entry
        if (!(await ctx.persist({ deleteDocumentIds: [id], ...removalChangeSet(cards) }, entry))) return true;
        await finishAction(entry);
        return true;
      });
    },

    linkDocument(itemId, documentId) {
      return ctx.runStaged<boolean>(() => {
        const meta = get().docIndex.get(documentId);
        if (!get().items[itemId] || !meta) return { done: false };
        const list = get().docLinks.get(itemId) ?? [];
        if (list.some((l) => l.documentId === documentId)) return { done: false };
        const link: ItemDocument = { itemId, documentId, sort: nextLinkSort(list) };
        const entry: UndoEntry = { id: newId(), at: Date.now(), label: labelOf(meta.kind, 'angehängt'), patches: [], documentLinks: [{ id: documentLinkKey(link), before: null, after: link }], ...ctx.actionView() };
        ctx.beginUndo(entry.id);
        linksChanged([link], []);
        return {
          write: async () => {
            // r14-sp: with the net (refused twice: no entry, the hint stands; the same for the link ways below)
            if (!(await ctx.persist({ documentLinks: [link] }, entry))) return true;
            await finishAction(entry);
            return true;
          },
        };
      });
    },

    unlinkDocument(itemId, documentId) {
      return ctx.runStaged<boolean>(() => {
        const link = get().docLinks.get(itemId)?.find((l) => l.documentId === documentId);
        if (!link) return { done: false };
        const entry: UndoEntry = { id: newId(), at: Date.now(), label: labelOf(get().docIndex.get(documentId)?.kind, 'abgehängt'), patches: [], documentLinks: [{ id: documentLinkKey(link), before: link, after: null }], ...ctx.actionView() };
        ctx.beginUndo(entry.id);
        linksChanged([], [link]);
        return {
          write: async () => {
            if (!(await ctx.persist({ deleteDocumentLinks: [{ itemId, documentId }] }, entry))) return true;
            await finishAction(entry);
            return true;
          },
        };
      });
    },

    moveDocument(fromItemId, toItemId, documentId) {
      return ctx.runStaged<boolean>(() => {
        const meta = get().docIndex.get(documentId);
        if (!meta || !get().items[toItemId]) return { done: false };
        const plan = moveLinkPlan(get().docLinks, fromItemId, toItemId, documentId);
        if (!plan) return { done: false };
        const { remove, put } = plan;
        const entry: UndoEntry = {
          id: newId(),
          at: Date.now(),
          label: labelOf(meta.kind, 'verschoben'),
          patches: [],
          documentLinks: [
            { id: documentLinkKey(remove), before: remove, after: null },
            { id: documentLinkKey(put), before: null, after: put },
          ],
          ...ctx.actionView(),
        };
        ctx.beginUndo(entry.id);
        linksChanged([put], [remove]);
        return {
          write: async () => {
            if (!(await ctx.persist({ documentLinks: [put], deleteDocumentLinks: [{ itemId: fromItemId, documentId }] }, entry))) return true;
            await finishAction(entry);
            return true;
          },
        };
      });
    },

    adoptDocuments(sourceItemId, targetItemId) {
      return ctx.runStaged<boolean>(() => {
        if (!get().items[targetItemId]) return { done: false };
        const puts = adoptLinkPlan(get().docLinks, sourceItemId, targetItemId).filter((l) => get().docIndex.has(l.documentId));
        if (puts.length === 0) return { done: false };
        const label = puts.length === 1 ? labelOf(get().docIndex.get(puts[0].documentId)?.kind, 'übernommen') : `${puts.length} Dokumente übernommen`;
        const entry: UndoEntry = { id: newId(), at: Date.now(), label, patches: [], documentLinks: puts.map((l) => ({ id: documentLinkKey(l), before: null, after: l })), ...ctx.actionView() };
        ctx.beginUndo(entry.id);
        linksChanged(puts, []);
        return {
          write: async () => {
            if (!(await ctx.persist({ documentLinks: puts }, entry))) return true;
            await finishAction(entry);
            return true;
          },
        };
      });
    },

    reorderItemDocuments(itemId, documentIds) {
      return ctx.runStaged<boolean>(() => {
        const list = get().docLinks.get(itemId) ?? [];
        const same = documentIds.length === list.length && new Set(documentIds).size === list.length && list.every((l) => documentIds.includes(l.documentId));
        if (!same) return { done: false };
        const edits: SectionEdit<ItemDocument>[] = [];
        const next: ItemDocument[] = [];
        documentIds.forEach((documentId, sort) => {
          const before = list.find((l) => l.documentId === documentId)!;
          if (before.sort === sort) return;
          const after = { ...before, sort };
          next.push(after);
          edits.push({ id: documentLinkKey(before), before, after });
        });
        if (edits.length === 0) return { done: false };
        const entry: UndoEntry = { id: newId(), at: Date.now(), label: 'Dokumente umsortiert', patches: [], documentLinks: edits, ...ctx.actionView() };
        ctx.beginUndo(entry.id);
        linksChanged(next, []);
        return {
          write: async () => {
            if (!(await ctx.persist({ documentLinks: next }, entry))) return true;
            await finishAction(entry);
            return true;
          },
        };
      });
    },

    saveDocumentText(documentId, markdown, baseUpdatedAt) {
      if (utf8Size(markdown) > DOCUMENT_SIZE) {
        setDraft(documentId, markdown);
        return Promise.resolve({ ok: false, reason: 'size' } as const);
      }
      return stageText(documentId, () => markdown, () => baseUpdatedAt, false);
    },

    toggleDocumentTask(documentId, index, checked, shown) {
      // a writer elsewhere saves its pending text first: the tick lands in the newest text, nothing typed is lost
      writerFlush.get(documentId)?.flush();
      return stageText(documentId, (latest) => toggleTaskItem(latest ?? shown, index, checked), (meta) => (currentPreload(documentId) ? undefined : meta.updatedAt), true);
    },

    endTextSession(documentId, reason) {
      const step = textSessionStep(session, { type: reason, docId: documentId });
      if (session && step.ended) finish(session);
    },

    documentsFor(itemId) {
      return ctx.repo().documents.forItem(itemId);
    },

    peekDocument(id) {
      return currentPreload(id);
    },

    preloadDocument(id) {
      const ready = currentPreload(id);
      if (ready) {
        touch(ready);
        return Promise.resolve(ready);
      }
      const running = preloading.get(id);
      if (running) return running;
      const generation = textGeneration;
      // behind the writes queued so far: never an older text than the one being saved (r13-pw1: a test switch may hold the result)
      const read = heldTextRead(ctx.enqueueWrite(() => ctx.repo().documents.get(id)))
        .then((doc): Document | undefined | Promise<Document | undefined> => {
          // r13-pw1 (V521): the store was loaded anew while this read ran (resetIndex) – its result belongs to the old data set.
          // The document is read again from the new one: a caller waiting for this text (a pinboard card's face asks once) still
          // gets it; one the new index does not hold stays undefined
          if (generation !== textGeneration) return get().docIndex.has(id) ? actions.preloadDocument(id) : undefined;
          const newer = preload.get(id);
          if (doc && (!newer || newer.updatedAt < doc.updatedAt) && get().docIndex.has(id)) touch(doc);
          return currentPreload(id) ?? doc;
        })
        .finally(() => {
          if (preloading.get(id) === read) preloading.delete(id);
        });
      preloading.set(id, read);
      return read;
    },

    preloadItemDocument(itemId) {
      const first = get().docLinks.get(itemId)?.[0];
      if (first) void actions.preloadDocument(first.documentId).catch(() => undefined);
    },

    retainDocument(id) {
      pins.set(id, (pins.get(id) ?? 0) + 1);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        const n = (pins.get(id) ?? 1) - 1;
        if (n > 0) pins.set(id, n);
        else pins.delete(id);
        evict();
      };
    },

    claimDocumentWriter(documentId, instanceKey, flush) {
      const current = get().documentWriter;
      const before = writerFlush.get(documentId);
      if (before && before.instanceKey !== instanceKey) before.flush(); // the other writer saves before it turns to reading
      writerFlush.set(documentId, { instanceKey, flush });
      if (current?.docId !== documentId || current.instanceKey !== instanceKey) set({ documentWriter: { docId: documentId, instanceKey } });
    },

    releaseDocumentWriter(documentId, instanceKey) {
      if (writerFlush.get(documentId)?.instanceKey === instanceKey) writerFlush.delete(documentId);
      const current = get().documentWriter;
      if (current?.docId === documentId && current.instanceKey === instanceKey) set({ documentWriter: undefined });
    },

    discardUnsavedDraft(documentId) {
      setDraft(documentId, undefined);
    },

    loadDocTextIndex() {
      if (get().docTextStatus === 'ready') return Promise.resolve();
      if (textBuild) return textBuild;
      const generation = textGeneration;
      set({ docTextStatus: 'loading' });
      const build = (async () => {
        await nextTask(); // after the first frame
        const r = ctx.repo();
        let after: Id | undefined;
        for (;;) {
          if (generation !== textGeneration) return; // reloaded meanwhile (seed, import)
          const page = await r.documents.plainTexts({ after, limit: TEXT_PAGE });
          if (generation !== textGeneration) return;
          let t0 = nowMs();
          for (const { id, text } of page) {
            if (!textWritten.has(id) && get().docIndex.has(id)) {
              textIndex.set(id, foldText(text));
              plainIndex.set(id, text);
            }
            if (nowMs() - t0 > TEXT_SLICE_MS) {
              await nextTask();
              if (generation !== textGeneration) return;
              t0 = nowMs();
            }
          }
          if (page.length < TEXT_PAGE) break;
          after = page[page.length - 1].id;
          await nextTask();
        }
        if (generation !== textGeneration) return;
        textWritten.clear();
        set({ docTextStatus: 'ready' });
      })();
      const tracked: Promise<void> = build.finally(() => {
        if (textBuild === tracked) textBuild = undefined;
      });
      textBuild = tracked;
      return tracked;
    },

    docTextStats() {
      let chars = 0;
      for (const t of textIndex.values()) chars += t.length;
      for (const t of plainIndex.values()) chars += t.length;
      return { docs: textIndex.size, chars };
    },

    searchDocuments(query) {
      const pending = get().docTextStatus !== 'ready';
      // the build sets its status in the store: started after the caller's work – the library searches while it renders, and a
      // store update inside a render warns „Cannot update a component while rendering …“ (r12c/p16a Nachbesserung)
      if (pending) queueMicrotask(() => void actions.loadDocTextIndex());
      return { ids: searchDocuments(query, get().docIndex.values(), textIndex), contentPending: pending };
    },

    documentSnippet(id, query) {
      const plain = plainIndex.get(id);
      const meta = get().docIndex.get(id);
      return plain === undefined || !meta ? undefined : rowSnippet(meta, plain, query);
    },

    duplicateDocument(id) {
      // the writer saves its pending text first: the copy holds everything typed so far
      writerFlush.get(id)?.flush();
      return ctx.enqueueOperation(async () => {
        const r = ctx.repo();
        const source = await r.documents.get(id);
        const meta = get().docIndex.get(id);
        if (!source || !meta) return undefined;
        const at = Date.now();
        // a copy carries its own title (also where the original's is derived), its text, kind and colour – no links: it is a
        // document of its own, the user hangs it where it belongs
        const doc: Document = { id: newId(), title: copyTitle(meta.title, TITLE_MAX), markdown: source.markdown, kind: source.kind ?? 'document', createdAt: at, updatedAt: at };
        if (source.colorKey !== undefined) doc.colorKey = source.colorKey;
        const entry: UndoEntry = { id: newId(), at, label: labelOf(doc.kind, 'dupliziert'), patches: [], documents: [{ id: doc.id, before: null, after: doc }], ...ctx.actionView() };
        ctx.beginUndo(entry.id);
        remember(doc.id, at);
        touch(doc);
        documentsWritten([doc]);
        // r14-sp: with the net – refused twice, the copy stays in the library and waits; no entry
        if (!(await ctx.persist({ documents: [doc] }, entry))) return doc.id;
        await finishAction(entry);
        return doc.id;
      });
    },

    importDocuments(docs, note) {
      if (docs.length === 0) return Promise.resolve([]);
      const errors = docs.flatMap((d) => validateDocument({ kind: 'document', markdown: d.markdown }).map((e) => e.message));
      if (errors.length) {
        get().showToast(`Nicht importiert: ${errors[0]}`);
        return Promise.resolve([]);
      }
      return ctx.runStaged<Id[]>(() => {
        const at = Date.now();
        // one millisecond apart: the library sorts by revision, so the files keep the order they were picked in (the first on top)
        const created: Document[] = docs.map((d, i) => ({ id: newId(), title: d.title, markdown: d.markdown, kind: 'document', createdAt: at - i, updatedAt: at - i }));
        for (const doc of created) remember(doc.id, doc.updatedAt);
        touch(created[0]); // opened next when it is the only one
        documentsWritten(created);
        const entry: UndoEntry = {
          id: newId(),
          at,
          label: importedLabel(created.length),
          patches: [],
          documents: created.map((doc) => ({ id: doc.id, before: null, after: doc })),
          ...ctx.actionView(),
        };
        ctx.beginUndo(entry.id);
        return {
          write: async () => {
            // r14-sp: with the net – refused twice, the documents stay in the library and wait; no entry, the hint stands
            if (!(await ctx.persist({ documents: created }, entry))) return created.map((doc) => doc.id);
            await finishAction(entry, false);
            get().showToast(importResultText(created.length, note ?? ''), true);
            return created.map((doc) => doc.id);
          },
        };
      });
    },

    documentForExport(id) {
      // the writer saves its pending text first: the file holds everything typed so far
      writerFlush.get(id)?.flush();
      return ctx.enqueueOperation(async () => {
        const source = await ctx.repo().documents.get(id);
        const meta = get().docIndex.get(id);
        if (!source || !meta) return undefined;
        return { title: meta.title, markdown: get().unsavedDrafts.get(id) ?? source.markdown };
      });
    },
  };

  return { state: { docIndex: new Map(), docLinks: new Map(), docCountByItem: new Map(), docItems: new Set(), docTextStatus: 'idle', documentWriter: undefined, unsavedDrafts: new Map() }, actions, internals };
}
