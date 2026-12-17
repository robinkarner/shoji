// Pinboards in the app store (r12c/p17a requirement 4; KONZEPT-LEINWAND §2): every pinboard and every card in memory – the
// cards as one map per pinboard (a change replaces only the touched pinboard's map, so a view selects its own pinboard narrowly,
// L-04). appStore.ts mixes this slice in and hands it its internals (write chain, undo stack, toast, the document slice).
//
// Every action is one undo entry with the sections `canvases`/`canvasCards` (C-E12) – a note created on a pinboard, a duplicate
// and a pasted note carry their documents in the same entry (section `documents`) – written in the same transaction as the rows
// (applyChangeSet). Undo and redo add their rows to the document slice's one change set (sectionPart →
// documentSlice.applySections), so an entry that creates a note and its card is undone in ONE transaction: card and note go
// together, and come back together. An action that changes nothing (a click without movement, „nach vorn“ on the top card)
// writes nothing and leaves no entry.
//
// Removing a document or an item takes its cards along in the same entry (removalFor, called by the document slice and the item
// deletions of appStore.ts); a target removed by a sync leaves its card as a placeholder (orphanCards), never removed silently.
//
// The default pinboard „Allgemein“ (fixed id and time stamps, C-E5 a, P17A-B1) is created on loading when there is no pinboard
// (ensureDefaultCanvas); the last pinboard cannot be deleted.
//
// r13-z0 (Z-E3 to Z-E5): the connections between cards (`canvasEdges`, one map per pinboard) – connecting two cards (or a card and
// a new note), label, arrow heads, direction, colour and removing are one entry each (section canvasEdges, applied on undo through
// appStore's plain sections). Taking cards off the pinboard (Entf, the delete zone, the menu, several) takes their connections in
// the same entry, deleting a pinboard too; „Als Aufgabe anlegen …“ moves them to the item card. Deleting an item or a document
// takes its cards and their connections in the same entry as well (removalFor, R13-Z0-B7); only a card a sync removed leaves its
// connections in the data, not drawn (EDGE_CARD_MISSING). Duplicating copies no connections.
//
// r14-pt (E61): cards go onto another pinboard (transferCards) – copied as the paste copies them, or moved with the connections
// between them; the rules (what goes, where it lands, the edits of a move) are core/canvas/transfer.ts.

import {
  arrangedAt,
  type CardEdit,
  cardTarget,
  type CardTarget,
  collapseEdits,
  copiedCard,
  defaultCanvas,
  DUPLICATE_OFFSET,
  isDocCard,
  moveCardsEdits,
  newCard,
  orphanCardsOf,
  placeCard,
  removeCardsEdits,
  resizeCardEdit,
  restackEdits,
} from '@/core/canvas/cardRules';
import { imageCardWidth } from '@/core/canvas/autoSize';
import { cardWriteMaxWidth } from '@/core/canvas/cardWidth';
import { editedEdge, edgeLabelValue, edgeRemovalEdits, newEdge, retargetedEdgeEdits } from '@/core/canvas/edges';
import type { Point } from '@/core/canvas/geometry';
import { noteTaskTitle, noteToItemPlan } from '@/core/canvas/noteToItem';
import { movePlan, type TransferMode, transferSplit } from '@/core/canvas/transfer';
import { byZ, topKeys } from '@/core/canvas/zOrder';
import { copyTitle, documentLinkKey, type LinksByItem, nextLinkSort } from '@/core/domain/documents';
import { weekLabel } from '@/core/domain/isoWeek';
import { transferAllThere, transferLabel, transferToast } from '@/core/domain/menuText';
import { byOrderThenId } from '@/core/domain/order';
import { IN_LIBRARY } from '@/core/domain/viewNames';
import { plural } from '@/core/domain/plural';
import type { Asset, Canvas, CanvasCard, CanvasCardKind, CanvasEdge, CanvasEdgeEnds, CategoryColorKey, Column, Document, DocumentMeta, Id, IsoWeek, Item, ItemDocument, Millis, Patch, SectionEdit, UndoEntry } from '@/core/domain/types';
import { TITLE_MAX, validateCanvas, validateCanvasCard, validateCanvasEdge, validateDocument } from '@/core/domain/validate';
import type { SyncDataDiff } from '@/core/sync/materialize';
import type { ChangeSet, Repository } from '@/core/store/repository';
import { basesOf, byId, guardedMemoryRows } from '@/core/store/rowMerge';
import type { UndoDirection } from '@/core/store/undo';
import { newId } from '@/platform/ids';

import type { ToastAction } from './appStore';
import type { SectionPart } from './documentSlice';

/** Listeners of an undo or redo that put cards back or moved them (r12c/p17b: the pinboard brings such a card into view). */
const historyListeners = new Set<(cardIds: readonly Id[]) => void>();

/** Called with the cards an undo or redo wrote (placed, moved, back); the result unsubscribes. */
export function onCanvasHistory(listener: (cardIds: readonly Id[]) => void): () => void {
  historyListeners.add(listener);
  return () => {
    historyListeners.delete(listener);
  };
}

function notifyCanvasHistory(cardIds: readonly Id[]): void {
  for (const listener of [...historyListeners]) listener(cardIds);
}

/**
 * r14-pw (E28 (3)): whether cards are written up to the read limit now – the sync store gives it (syncStore selectCardsWide; this
 * slice cannot import that store, it imports the app store). Not given (a test without the sync store): the limit of today.
 */
let cardsWide: () => boolean = () => false;
export function provideCardsWide(source: () => boolean): void {
  cardsWide = source;
}
/** The write limit of a kind's width now (E28 (2)): every write of a width here takes it (resize, copy, „Als Aufgabe anlegen …“). */
const writeMax = (kind: CanvasCardKind): number => cardWriteMaxWidth(kind, cardsWide());

/**
 * The toast of a removal from the pinboard (r12c/p17b requirement 6): what was taken off and that the target stays – „Karte
 * entfernt · Notiz bleibt unter „Markdown““, „… Dokument bleibt unter „Markdown““, „… Element bleibt“; several
 * (the view as a place, IN_LIBRARY; r14-ze, N314/N315: „Markdown“).
 */
export function removedLabel(n: number, kinds: ReadonlySet<CanvasCardKind>): string {
  if (n !== 1) return `${plural(n, 'Karte', 'Karten')} entfernt · Inhalte bleiben`;
  const kind = [...kinds][0];
  const stays = kind === 'note' ? `Notiz bleibt ${IN_LIBRARY}` : kind === 'document' ? `Dokument bleibt ${IN_LIBRARY}` : kind === 'image' ? 'Bild bleibt' : 'Element bleibt';
  return `Karte entfernt · ${stays}`;
}

/** Cards per pinboard: pinboard id → (card id → card). */
export type CardsByCanvas = ReadonlyMap<Id, ReadonlyMap<Id, CanvasCard>>;
/** Connections per pinboard (r13-z0): pinboard id → (connection id → connection). */
export type EdgesByCanvas = ReadonlyMap<Id, ReadonlyMap<Id, CanvasEdge>>;

export interface CanvasState {
  /** Every pinboard by order (then id). A change replaces the list. */
  canvases: readonly Canvas[];
  /** Every card, one map per pinboard; a change replaces the outer map and the touched pinboard's map only. */
  canvasCards: CardsByCanvas;
  /**
   * Every connection between cards (r13-z0, Z0 data part), one map per pinboard like the cards; a connection whose card is missing
   * stays here (EDGE_CARD_MISSING: not drawn, never removed silently).
   */
  canvasEdges: EdgesByCanvas;
}

/** Result of creating a note on a pinboard: the note's document and its card. */
export interface CreatedNote {
  documentId: Id;
  cardId: Id;
}

/** Result of placing a target: its card – a new one, or the one that shows it there already (`existing`, „liegt schon hier“). */
export interface PlacedCard {
  cardId: Id;
  existing: boolean;
}

/** r13-g15: where a new image card goes – its medium and its top-left corner (world units, on the grid). */
export interface ImagePlacement {
  assetId: Id;
  x: number;
  y: number;
}

/** Result of a paste: the new cards, and the cards that showed a pasted target there already (the view selects them). */
export interface PastedCards {
  created: Id[];
  existing: Id[];
}

/** A card size change: `height` null = from the content again, undefined = unchanged. */
export interface CardSizeChange {
  width?: number;
  height?: number | null;
}

/** Toast of a refused duplicate (requirement 4: „liegt schon hier“). */
export const ALREADY_HERE = 'liegt schon hier';

/**
 * What the toast of a placement says when the user stays in another view (r12c/p17c requirement 1): „Auf „Allgemein“ gelegt“ with
 * undo, or „Liegt schon auf „Allgemein““ – both with the second action (`action`, „Anzeigen“).
 */
export interface PlaceNotice {
  placed: string;
  existing: string;
  action?: ToastAction;
}

/** Result of „Als Aufgabe anlegen …“: the new item and its card (it replaced the note's card). */
export interface NoteAsItem {
  itemId: Id;
  cardId: Id;
}

/** Toast of „Als Aufgabe anlegen …“: „Als Aufgabe angelegt · Arbeit, KW 43“. */
export function noteAsItemLabel(column: Pick<Column, 'name'> | undefined, week: IsoWeek): string {
  return `Als Aufgabe angelegt · ${column ? `${column.name}, ` : ''}${weekLabel(week)}`;
}
/** Toast when the last pinboard would be deleted. */
export const LAST_CANVAS_STAYS = 'Die letzte Pinnwand bleibt';

/** Result of connecting two cards (r13-z0, Z-E3): the connection – a new one, or the one that joins the pair already (`existing`). */
export interface Connected {
  edgeId: Id;
  existing: boolean;
}

/** Result of a pull from a point onto free space (Z-E3): the new note, its card and the connection to it. */
export interface ConnectedNote extends CreatedNote {
  edgeId: Id;
}

/** Undo labels and toasts of the connections (r13-z0, Z-E4). */
export const EDGE_LABELS = {
  created: 'Verbindung angelegt',
  note: 'Notiz angelegt und verbunden',
  label: 'Beschriftung geändert',
  labelRemoved: 'Beschriftung entfernt',
  ends: 'Pfeilspitzen geändert',
  reversed: 'Richtung umgekehrt',
  color: 'Farbe der Verbindung geändert',
  removed: 'Verbindung gelöscht',
} as const;

/** The toast of removing connections: „Verbindung gelöscht“, several: „3 Verbindungen gelöscht“. */
export function edgesRemovedLabel(n: number): string {
  return n === 1 ? EDGE_LABELS.removed : `${plural(n, 'Verbindung', 'Verbindungen')} gelöscht`;
}

export interface CanvasActions {
  /**
   * A new empty note with its top-left corner at the world point (x, y) of the pinboard (on the grid, above every card): the
   * note's document and its card in ONE undo entry „Notiz angelegt“; undefined = the pinboard does not exist (nothing written).
   * r13-pw1 (PW1-E2): with `size` (a marquee drawn on free space) the corner is not put on the grid and the card takes that width
   * and a fixed height (no new fields: CanvasCard.width and height, as after the height grip).
   */
  createNoteOnCanvas(canvasId: Id, x: number, y: number, size?: { width: number; height: number }): Promise<CreatedNote | undefined>;
  /**
   * R13-U3-B9 (r13-u3 requirement 3, the small window of an item card): a new empty document of the item an item card shows –
   * linked to the item and laid on the card's pinboard at (x, y) – in ONE undo entry „Dokument angelegt“. undefined = no item card
   * or no item (nothing written).
   */
  createItemDocumentOnCanvas(cardId: Id, x: number, y: number): Promise<CreatedNote | undefined>;
  /** As createNoteOnCanvas with the text (pasted or dropped) as the note's content; undefined for an empty or too large text. */
  createNoteFromText(canvasId: Id, text: string, x: number, y: number): Promise<CreatedNote | undefined>;
  /**
   * Places a document, note or item on the pinboard at (x, y): ONE entry „… auf die Pinnwand gelegt“. A target that lies there
   * already gets no second card (CARD_DUPLICATE): toast „liegt schon hier“, the existing card is returned (`existing`).
   * undefined = the pinboard or the target does not exist. The kind of a document card follows the document (note or document).
   * `notice`: the toasts of a placement from another view (r12c/p17c: „Auf „Allgemein“ gelegt“, „Liegt schon auf …“, „Anzeigen“).
   */
  addCard(canvasId: Id, kind: CanvasCardKind, refId: Id, x: number, y: number, notice?: PlaceNotice): Promise<PlacedCard | undefined>;
  placeDocumentOnCanvas(canvasId: Id, documentId: Id, x: number, y: number, notice?: PlaceNotice): Promise<PlacedCard | undefined>;
  placeItemOnCanvas(canvasId: Id, itemId: Id, x: number, y: number, notice?: PlaceNotice): Promise<PlacedCard | undefined>;
  /**
   * r13-s6 requirement 5: image cards for media (pasted, dropped or picked onto the pinboard) – each with its top-left corner at its
   * placement (r13-g15: the row the caller laid out with imageRow, where its placeholders stood), as wide as imageCardWidth says (a
   * small picture at its own width), ONE entry „Bild … auf die Pinnwand gelegt“. A picture that lies there already is not placed
   * again (CARD_DUPLICATE). The ids of the cards placed and found.
   */
  placeImages(canvasId: Id, placements: readonly ImagePlacement[]): Promise<Id[]>;
  /**
   * „Als Aufgabe anlegen …“ (r12c/p17c requirement 2): a new item in `columnId` of the current week, titled with the note's first
   * line; the note becomes its document (kind 'document', own title = that line, linked) and the note's card is replaced by the
   * item's card at the same place – ONE undo entry (the item's existence patch, the sections documents, documentLinks and
   * canvasCards) in one transaction, also undoable after a reload. undefined = nothing written (no note card, an empty note, an
   * item that would break I1–I8: the toast says why).
   */
  noteToItem(cardId: Id, columnId: Id): Promise<NoteAsItem | undefined>;
  /** Moves the cards by `delta` world units and lifts them to the front – one entry; a zero delta writes nothing (false). */
  moveCards(ids: readonly Id[], delta: Point): Promise<boolean>;
  resizeCard(id: Id, size: CardSizeChange): Promise<boolean>;
  bringToFront(ids: readonly Id[]): Promise<boolean>;
  sendToBack(ids: readonly Id[]): Promise<boolean>;
  setCardCollapsed(ids: readonly Id[], collapsed: boolean): Promise<boolean>;
  /** Takes the cards off their pinboard – the documents and items stay (requirement 4). */
  removeCards(ids: readonly Id[]): Promise<boolean>;
  /**
   * Duplicates: a note card → a new note with the same text and colour, a document card → „Kopie als neues Dokument“ with its own
   * card, each DUPLICATE_OFFSET right and down, above every card; item cards are not duplicated. ONE entry; the new card ids.
   */
  duplicateCards(ids: readonly Id[]): Promise<Id[]>;
  /**
   * Pastes copied cards with their top-left corner at `point` (world units): note cards become new notes; document and item cards
   * place their target – where it lies already (or twice in the paste) it is not placed again but returned in `existing`, toast
   * „liegt schon hier“. ONE entry for everything placed.
   */
  pasteCards(canvasId: Id, cards: readonly CanvasCard[], point: Point): Promise<PastedCards>;
  /**
   * r14-pt (E61) „Auf Pinnwand kopieren …“ and „… verschieben …“: the cards (of one pinboard) onto another pinboard, the top-left
   * corner of their arrangement at `point` – ONE entry and one toast with `open`'s action. Copying follows the paste (a note becomes a
   * new note, the others a second card of their target; no connections). Moving takes the cards themselves and the connections between
   * them; a connection to a card that stays goes away. A target that lies there already is not laid there again: its card there is in
   * `existing`, a moved one stays where it is. Nothing to write: only the toast.
   */
  transferCards(ids: readonly Id[], canvasId: Id, mode: TransferMode, point: Point, open?: (cardIds: Id[]) => ToastAction): Promise<PastedCards>;
  /** A new pinboard after the others; its id, or undefined for an invalid name. */
  createCanvas(title: string): Promise<Id | undefined>;
  renameCanvas(id: Id, title: string): Promise<boolean>;
  /** Deletes the pinboard with its cards (the view asks first); the documents and items stay. The last pinboard stays. */
  deleteCanvas(id: Id): Promise<boolean>;
  /** Cards of the pinboard whose target is gone (removed by a sync): the placeholders („n Karten ohne Ziel · Alle entfernen“). */
  orphanCards(canvasId: Id): CanvasCard[];
  /**
   * r13-z0 (Z-E3): connects two cards of one pinboard – ONE entry „Verbindung angelegt“ (section canvasEdges). The pair is joined
   * already (either way round): nothing written, that connection returned (`existing`, the view chooses it). undefined = no such
   * cards, one card with itself, two pinboards (EDGE_SELF, EDGE_CANVAS).
   */
  connectCards(fromCardId: Id, toCardId: Id): Promise<Connected | undefined>;
  /** Z-E3: a pull from a point onto free space – a new note at (x, y) and the connection to it, ONE entry. */
  connectToNewNote(fromCardId: Id, x: number, y: number): Promise<ConnectedNote | undefined>;
  /** Z-E4: the label (one line, at most 80 characters; empty = none) – one entry; false when nothing changes. */
  setEdgeLabel(edgeId: Id, text: string): Promise<boolean>;
  /** Z-E4 „Pfeilspitzen (→ · ↔ · ohne)“. */
  setEdgeEnds(edgeId: Id, ends: CanvasEdgeEnds): Promise<boolean>;
  /** Z-E4 „Richtung umkehren“: from and to swap (one coupled group in the sync; the id stays – it follows the unordered pair). */
  reverseEdge(edgeId: Id): Promise<boolean>;
  /** Z-E4 „Farbe“: a note colour's tone, undefined = `muted`. */
  setEdgeColor(edgeId: Id, colorKey: CategoryColorKey | undefined): Promise<boolean>;
  /** Z-E4 „Verbindung löschen“ (Entf): without a question, toast with undo – one entry. */
  removeEdges(ids: readonly Id[]): Promise<boolean>;
}

type Staged<T> = { done: T } | { write: () => Promise<T> };

/** What the slice needs of the app store (its internals, appStore.ts). */
export interface CanvasSliceContext {
  get: () => CanvasState & {
    items: Record<Id, Item>;
    docIndex: ReadonlyMap<Id, DocumentMeta>;
    /** R13-U3-B9: the links per item (the sort of a new document's link). */
    docLinks: LinksByItem;
    /** r13-s6: the media records (an image card's target). */
    assets: ReadonlyMap<Id, Asset>;
    columns: readonly Column[];
    currentWeek: IsoWeek;
    showToast(text: string, canUndo?: boolean, action?: ToastAction): void;
  };
  set: (partial: Partial<CanvasState>) => void;
  repo: () => Repository;
  /**
   * r14-sp: writes a change set (with `undo` the entry in the same transaction) with the store's net – refused, once more; refused
   * twice, false: the rows wait for „Erneut versuchen“ (memory stays), the hint stands, the action skips its entry and toast.
   */
  persist: (cs: ChangeSet, undo?: UndoEntry) => Promise<boolean>;
  runStaged: <T>(memory: () => Staged<T>) => Promise<T>;
  /** The whole operation in the write chain (reads the documents it copies). */
  enqueueOperation: <T>(op: () => Promise<T>) => Promise<T>;
  beginUndo: (entryId: Id) => void;
  /** The entry is in the log already (written with its rows): only onto the stack. */
  pushLogged: (entry: UndoEntry) => Promise<void>;
  actionView: () => Pick<UndoEntry, 'view'>;
  /** The document slice's bookkeeping for a document this slice created (index, preload, own revision). */
  documentsCreated: (docs: readonly Document[]) => void;
  /** Their writers save pending text first (a copy holds everything typed so far). */
  flushDocuments: (ids: readonly Id[]) => void;
  /**
   * r12c/p17c („Als Aufgabe anlegen …“): a new item at the end of its cell, checked against I1–I8 – with its existence patch for
   * the undo entry, or the reason it is refused.
   */
  draftItem: (fields: Pick<Item, 'title' | 'columnId' | 'week'>, at: Millis) => { item: Item; patch: Patch } | { error: string };
  /** Items this slice created, into memory (before their write, like every staged action). */
  itemsCreated: (items: readonly Item[]) => void;
  /** Links this slice created, into the document slice's memory. */
  linksCreated: (links: readonly ItemDocument[]) => void;
  /** A document this slice changed (a note became a document): index, preload, own revision. */
  documentsChanged: (docs: readonly Document[]) => void;
  /** Before an operation on a document's fields: its writer saves, an open editing session of it ends (documentSlice). */
  settleText: (id: Id) => void;
  /** Inside the operation: a session of it that began meanwhile ends now. */
  endSessionNow: (id: Id) => Promise<void>;
}

/**
 * The cards of removed targets: their edits for the entry, their ids for the change set, and the memory update. r13-z0
 * (R13-Z0-B7, Z-E5): their connections go with them – edits and ids of the same entry and transaction; undo brings both.
 */
export interface CardRemoval {
  edits: CardEdit[];
  ids: Id[];
  edgeEdits: SectionEdit<CanvasEdge>[];
  edgeIds: Id[];
  commit: () => void;
}

/** The undo sections of a card removal (cards, and their connections when there are any) – spread into the entry. */
export function removalSections(r: CardRemoval | undefined): Pick<UndoEntry, 'canvasCards' | 'canvasEdges'> {
  if (!r) return {};
  return { canvasCards: r.edits, ...(r.edgeEdits.length ? { canvasEdges: r.edgeEdits } : {}) };
}

/** The rows a card removal deletes (cards, and their connections when there are any) – spread into the change set. */
export function removalChangeSet(r: CardRemoval | undefined): Pick<ChangeSet, 'deleteCanvasCardIds' | 'deleteCanvasEdgeIds'> {
  if (!r) return {};
  return { deleteCanvasCardIds: r.ids, ...(r.edgeIds.length ? { deleteCanvasEdgeIds: r.edgeIds } : {}) };
}

export interface CanvasSliceInternals {
  /** Fresh state after a (re)load. */
  reset(canvases: readonly Canvas[], cards: readonly CanvasCard[], edges?: readonly CanvasEdge[]): void;
  /** The memory for connection rows a sync, an import or an undo/redo wrote (after their transaction; r13-z0). */
  commitEdgeRows(cs: Pick<ChangeSet, 'canvasEdges' | 'deleteCanvasEdgeIds' | 'deleteCanvasIds'>): void;
  /** The rows of the entry's pinboard sections in one direction, for the one transaction of applySections; undefined = none. */
  sectionPart(entry: UndoEntry, direction: UndoDirection): SectionPart | undefined;
  /**
   * The pinboard part of a sync diff: rows for the repository and the memory update (no undo entry, no ops). R14-WN1-B1: the rows
   * go with memory's as their bases (only the fields the diff changes onto the stored rows); `undo` (R14-WN1-B3, an import's undo
   * or redo): the rows as the entry left them – guarded in the database and in memory, like sectionPart.
   */
  syncPart(diff: Pick<SyncDataDiff, 'canvases' | 'canvasCards'> & Partial<Pick<SyncDataDiff, 'canvasEdges'>>, undo?: { canvases: readonly Canvas[]; canvasCards: readonly CanvasCard[] }): SectionPart | undefined;
  /** Every card of these targets on every pinboard, for an action that removes the targets; undefined = none. */
  removalFor(target: CardTarget, refIds: readonly Id[]): CardRemoval | undefined;
}

const byOrder = (a: Canvas, b: Canvas) => byOrderThenId(a, b);

/** Cards grouped per pinboard. */
export function groupCards(cards: readonly CanvasCard[]): Map<Id, Map<Id, CanvasCard>> {
  const out = new Map<Id, Map<Id, CanvasCard>>();
  for (const c of cards) {
    let m = out.get(c.canvasId);
    if (!m) out.set(c.canvasId, (m = new Map()));
    m.set(c.id, c);
  }
  return out;
}

/** Connections grouped per pinboard (r13-z0). */
export function groupEdges(edges: readonly CanvasEdge[]): Map<Id, Map<Id, CanvasEdge>> {
  const out = new Map<Id, Map<Id, CanvasEdge>>();
  for (const e of edges) {
    let m = out.get(e.canvasId);
    if (!m) out.set(e.canvasId, (m = new Map()));
    m.set(e.id, e);
  }
  return out;
}

/**
 * The connections after a change set's rows (r13-z0): puts, removals by id, and every connection of a removed pinboard (the
 * repository removes them with it). The same map when nothing changes; otherwise only the touched pinboards' maps are new.
 */
export function edgesWith(edges: EdgesByCanvas, cs: Pick<ChangeSet, 'canvasEdges' | 'deleteCanvasEdgeIds' | 'deleteCanvasIds'>): EdgesByCanvas {
  const gone = cs.deleteCanvasEdgeIds ?? [];
  const puts = cs.canvasEdges ?? [];
  const dropped = new Set(cs.deleteCanvasIds ?? []);
  if (gone.length === 0 && puts.length === 0 && ![...dropped].some((id) => edges.has(id))) return edges;
  const outer = new Map(edges as Map<Id, ReadonlyMap<Id, CanvasEdge>>);
  const touched = new Map<Id, Map<Id, CanvasEdge>>();
  const mapOf = (canvasId: Id) => {
    let m = touched.get(canvasId);
    if (!m) touched.set(canvasId, (m = new Map(outer.get(canvasId) ?? [])));
    return m;
  };
  for (const id of dropped) outer.delete(id);
  if (gone.length) {
    const ids = new Set(gone);
    for (const [canvasId, m] of outer) for (const id of m.keys()) if (ids.has(id)) mapOf(canvasId).delete(id);
  }
  for (const e of puts) if (!dropped.has(e.canvasId)) mapOf(e.canvasId).set(e.id, e);
  for (const [canvasId, m] of touched) {
    if (m.size === 0) outer.delete(canvasId);
    else outer.set(canvasId, m);
  }
  return outer;
}

/**
 * R14-WN1-B2 (W1-4): the pinboards of `ids` memory lets go in an undo or a redo – one memory shows with a card or a connection the
 * entry does not remove itself (`ownCards`, `ownEdges`; another tab's, added since) stays with them, as in the database.
 */
function canvasesWithoutForeign(state: Pick<CanvasState, 'canvasCards' | 'canvasEdges'>, ids: readonly Id[], ownCards: ReadonlySet<Id>, ownEdges: ReadonlySet<Id>): Id[] {
  const foreign = (keys: Iterable<Id> | undefined, own: ReadonlySet<Id>) => [...(keys ?? [])].some((k) => !own.has(k));
  return ids.filter((id) => !foreign(state.canvasCards.get(id)?.keys(), ownCards) && !foreign(state.canvasEdges.get(id)?.keys(), ownEdges));
}

/**
 * An undo's or a redo's pinboards and cards as memory takes them (RV-W1-6, R14-WN1-B2): what the guarded write keeps – a row put
 * field by field where memory still shows its base, removed only while memory shows it as its base, a pinboard only without a
 * foreign card or connection.
 */
function guardedCanvasMemory(
  now: CanvasState,
  change: { canvases: readonly Canvas[]; deleteCanvasIds: readonly Id[]; cards: readonly CanvasCard[]; deleteCardIds: readonly Id[] },
  bases: { canvases: readonly Canvas[]; cards: readonly CanvasCard[] },
  ownEdges: ReadonlySet<Id>,
): StateChange {
  const memCanvases = new Map(now.canvases.map((c) => [c.id, c] as const));
  const memCards = new Map([...change.cards.map((c) => c.id), ...change.deleteCardIds].flatMap((id) => {
    const card = findCard(now.canvasCards, id);
    return card ? [[id, card] as const] : [];
  }));
  const cards = guardedMemoryRows(memCards, change.cards, byId(bases.cards), change.deleteCardIds);
  const free = canvasesWithoutForeign(now, change.deleteCanvasIds, new Set(cards.remove), ownEdges);
  const canvases = guardedMemoryRows(memCanvases, change.canvases, byId(bases.canvases), free);
  return { canvases: canvases.put, deleteCanvasIds: canvases.remove, cards: cards.put, deleteCardIds: cards.remove };
}

/** The card with this id, wherever it lies (the id names the pinboard, but a broken record may say otherwise). */
function findCard(cards: CardsByCanvas, id: Id): CanvasCard | undefined {
  for (const m of cards.values()) {
    const c = m.get(id);
    if (c) return c;
  }
  return undefined;
}

const cardsOn = (cards: CardsByCanvas, canvasId: Id): CanvasCard[] => [...(cards.get(canvasId)?.values() ?? [])];

/** The ids grouped by the pinboard their card lies on (unknown ids dropped). */
function byCanvas(cards: CardsByCanvas, ids: readonly Id[]): Map<Id, Id[]> {
  const out = new Map<Id, Id[]>();
  for (const id of new Set(ids)) {
    const card = findCard(cards, id);
    if (card) out.set(card.canvasId, [...(out.get(card.canvasId) ?? []), id]);
  }
  return out;
}

interface StateChange {
  canvases?: Canvas[];
  deleteCanvasIds?: Id[];
  cards?: CanvasCard[];
  deleteCardIds?: Id[];
}

/** The state after putting and removing pinboards and cards (removing a pinboard removes its cards). */
function nextState(state: CanvasState, change: StateChange): Partial<CanvasState> {
  const out: Partial<CanvasState> = {};
  if (change.canvases?.length || change.deleteCanvasIds?.length) {
    const drop = new Set([...(change.canvases ?? []).map((c) => c.id), ...(change.deleteCanvasIds ?? [])]);
    out.canvases = [...state.canvases.filter((c) => !drop.has(c.id)), ...(change.canvases ?? [])].sort(byOrder);
  }
  if (change.cards?.length || change.deleteCardIds?.length || change.deleteCanvasIds?.length) {
    const outer = new Map(state.canvasCards as Map<Id, ReadonlyMap<Id, CanvasCard>>);
    const touched = new Map<Id, Map<Id, CanvasCard>>();
    const mapOf = (canvasId: Id) => {
      let m = touched.get(canvasId);
      if (!m) {
        m = new Map(outer.get(canvasId) ?? []);
        touched.set(canvasId, m);
      }
      return m;
    };
    for (const id of change.deleteCanvasIds ?? []) {
      outer.delete(id);
      touched.delete(id);
    }
    for (const id of change.deleteCardIds ?? []) {
      const card = findCard(state.canvasCards, id);
      if (card && outer.has(card.canvasId)) mapOf(card.canvasId).delete(id);
    }
    for (const card of change.cards ?? []) {
      // a card that moved to another pinboard is impossible (the id names it); a stale copy elsewhere is dropped anyway
      const old = findCard(state.canvasCards, card.id);
      if (old && old.canvasId !== card.canvasId && outer.has(old.canvasId)) mapOf(old.canvasId).delete(card.id);
      mapOf(card.canvasId).set(card.id, card);
    }
    for (const [canvasId, m] of touched) {
      if (m.size === 0) outer.delete(canvasId);
      else outer.set(canvasId, m);
    }
    out.canvasCards = outer;
  }
  // r13-z0: a removed pinboard takes its connections along (the repository removes them in the same transaction)
  if (change.deleteCanvasIds?.length) {
    const edges = edgesWith(state.canvasEdges, { deleteCanvasIds: change.deleteCanvasIds });
    if (edges !== state.canvasEdges) out.canvasEdges = edges;
  }
  return out;
}

/** The puts and removals of section edits in their forward direction (the action itself). */
function forward<T extends { id: Id }>(edits: readonly SectionEdit<T>[] | undefined): { put: T[]; remove: Id[] } {
  const put: T[] = [];
  const remove: Id[] = [];
  for (const e of edits ?? []) {
    if (e.after) put.push(e.after);
    else remove.push(e.id);
  }
  return { put, remove };
}

/** Text of a note pasted or dropped onto a pinboard: line breaks as „\n“, a leading byte order mark dropped. */
const noteText = (text: string) => text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');

const kindLabel = (kind: CanvasCardKind) => (kind === 'item' ? 'Element' : kind === 'note' ? 'Notiz' : kind === 'image' ? 'Bild' : 'Dokument');
const cardsLabel = (n: number, what: string) => (n === 1 ? `Karte ${what}` : `${plural(n, 'Karte', 'Karten')} ${what}`);

export function createCanvasSlice(ctx: CanvasSliceContext): { state: CanvasState; actions: CanvasActions; internals: CanvasSliceInternals } {
  const { get, set } = ctx;

  /** Does the target of a card exist (an item in memory – the store holds all of them –, a document in the index)? */
  const targetExists = (target: CardTarget, refId: Id) => (target === 'item' ? !!get().items[refId] : target === 'asset' ? get().assets.has(refId) : get().docIndex.has(refId));

  /** A row the entry writes back gets a new revision (a sync orders it after the action it takes back). */
  const revised = <T extends { updatedAt: Millis }>(row: T, current: { updatedAt: Millis } | undefined, at: Millis): T => ({ ...row, updatedAt: Math.max(at, (current?.updatedAt ?? 0) + 1) });

  interface Plan {
    label: string;
    /** Toast text when it is not the label (a paste that left targets where they lay). */
    toast?: string;
    /** Second action of the toast (r12c/p17c: „Anzeigen“). */
    action?: ToastAction;
    canvases?: SectionEdit<Canvas>[];
    cards?: CardEdit[];
    /** Documents the action creates (notes, copies): written with their section. */
    docs?: Document[];
    /** Links the action creates (a new document of an item, R13-U3-B9): written with their section. */
    links?: ItemDocument[];
    /** Pinboards to remove with all their cards (the repository's cascade). */
    deleteCanvasIds?: Id[];
    /** r13-z0: connections the action creates, changes or removes (section canvasEdges, written in the same transaction). */
    edges?: SectionEdit<CanvasEdge>[];
  }

  /**
   * One action: entry with its sections, memory now, rows and entry in ONE transaction at the end of the write chain, toast with
   * „Rückgängig“. Call inside the memory part of runStaged or inside an enqueued operation (then `write` runs at once).
   */
  const stage = <T>(plan: Plan, result: T): { write: () => Promise<T> } => {
    const at = Date.now();
    const entry: UndoEntry = {
      id: newId(),
      at,
      label: plan.label,
      patches: [],
      ...(plan.docs?.length ? { documents: plan.docs.map((d) => ({ id: d.id, before: null, after: d })) } : {}),
      ...(plan.links?.length ? { documentLinks: plan.links.map((l) => ({ id: documentLinkKey(l), before: null, after: l })) } : {}),
      ...(plan.canvases?.length ? { canvases: plan.canvases } : {}),
      ...(plan.cards?.length ? { canvasCards: plan.cards } : {}),
      ...(plan.edges?.length ? { canvasEdges: plan.edges } : {}),
      ...ctx.actionView(),
    };
    const canvases = forward(plan.canvases);
    const cards = forward(plan.cards);
    const edges = forward(plan.edges);
    const deleteCanvasIds = [...canvases.remove, ...(plan.deleteCanvasIds ?? [])];
    ctx.beginUndo(entry.id);
    if (plan.docs?.length) ctx.documentsCreated(plan.docs);
    if (plan.links?.length) ctx.linksCreated(plan.links);
    const next = nextState(get(), { canvases: canvases.put, deleteCanvasIds, cards: cards.put, deleteCardIds: cards.remove });
    // r13-z0: the connections in the same store change as the cards (a removed card and its lines leave in one frame)
    if (edges.put.length || edges.remove.length) next.canvasEdges = edgesWith(next.canvasEdges ?? get().canvasEdges, { canvasEdges: edges.put, deleteCanvasEdgeIds: edges.remove });
    set(next);
    const cs: ChangeSet = {};
    if (plan.docs?.length) cs.documents = plan.docs;
    if (plan.links?.length) cs.documentLinks = plan.links;
    if (canvases.put.length) cs.canvases = canvases.put;
    if (deleteCanvasIds.length) cs.deleteCanvasIds = deleteCanvasIds;
    if (cards.put.length) cs.canvasCards = cards.put;
    if (cards.remove.length) cs.deleteCanvasCardIds = cards.remove;
    if (edges.put.length) cs.canvasEdges = edges.put;
    if (edges.remove.length) cs.deleteCanvasEdgeIds = edges.remove;
    // r14-w1 (W1-2): a changed pinboard, card or connection goes field by field onto the stored row (another tab's fields stay)
    const before = { canvases: basesOf(plan.canvases), canvasCards: basesOf(plan.cards), canvasEdges: basesOf(plan.edges) };
    if (before.canvases.length || before.canvasCards.length || before.canvasEdges.length) cs.before = before;
    return {
      write: async () => {
        // r14-sp: refused twice, the cards stay on screen and wait for „Erneut versuchen“ – no entry, the hint instead of the toast
        if (!(await ctx.persist(cs, entry))) return result;
        await ctx.pushLogged(entry);
        get().showToast(plan.toast ?? entry.label, true, plan.action);
        return result;
      },
    };
  };

  /** An action on cards of one or more pinboards: edits per pinboard, ONE entry; false when nothing changes. */
  const cardAction = (ids: readonly Id[], label: (n: number) => string, edits: (cards: CanvasCard[], ids: Id[], at: Millis) => CardEdit[]) =>
    ctx.runStaged<boolean>(() => {
      const at = Date.now();
      const all: CardEdit[] = [];
      for (const [canvasId, onIt] of byCanvas(get().canvasCards, ids)) all.push(...edits(cardsOn(get().canvasCards, canvasId), onIt, at));
      if (all.length === 0) return { done: false };
      return stage({ label: label(all.filter((e) => ids.includes(e.id)).length || all.length), cards: all }, true);
    });

  const canvasExists = (id: Id) => get().canvases.some((c) => c.id === id);

  /** r13-z0: the connections of a pinboard, and one by its id (the id names its pinboard, but look everywhere like findCard). */
  const edgesOn = (canvasId: Id): CanvasEdge[] => [...(get().canvasEdges.get(canvasId)?.values() ?? [])];
  const findEdge = (id: Id): CanvasEdge | undefined => {
    for (const m of get().canvasEdges.values()) {
      const e = m.get(id);
      if (e) return e;
    }
    return undefined;
  };

  /** One change of a connection (Z-E4): ONE entry; false when it does not exist or nothing changes. */
  const edgeChange = (id: Id, label: (before: CanvasEdge, after: CanvasEdge) => string, change: (e: CanvasEdge) => Partial<CanvasEdge> | undefined) =>
    ctx.runStaged<boolean>(() => {
      const before = findEdge(id);
      if (!before) return { done: false };
      const delta = change(before);
      if (!delta || (Object.keys(delta) as (keyof CanvasEdge)[]).every((k) => before[k] === delta[k])) return { done: false };
      const after = editedEdge(before, delta, Date.now());
      const invalid = validateCanvasEdge(after);
      if (invalid.length) {
        get().showToast(`Nicht geändert: ${invalid[0].message}`);
        return { done: false };
      }
      return stage({ label: label(before, after), edges: [{ id, before, after }] }, true);
    });

  /** A new connection between two cards, checked (EDGE_SELF, EDGE_CANVAS): the record, or why not (toast text). */
  const draftEdge = (fromCardId: Id, toCardId: Id, at: Millis): CanvasEdge | { error: string } | undefined => {
    const from = findCard(get().canvasCards, fromCardId);
    const to = findCard(get().canvasCards, toCardId);
    if (!from || !to) return undefined;
    const edge = newEdge(from.canvasId, from.id, to.id, at);
    const cardCanvas = new Map([
      [from.id, from.canvasId],
      [to.id, to.canvasId],
    ]);
    const invalid = validateCanvasEdge(edge, { canvasIds: new Set(get().canvases.map((c) => c.id)), cardCanvas });
    return invalid.length ? { error: invalid[0].message } : edge;
  };

  /** A new note with `markdown` and its card in one entry (createNoteOnCanvas, createNoteFromText); `size`: r13-pw1, newCard. */
  const createNote = (canvasId: Id, markdown: string, x: number, y: number, label: string, size?: { width: number; height: number }) =>
    ctx.runStaged<CreatedNote | undefined>(() => {
      const s = get();
      if (!canvasExists(canvasId)) return { done: undefined };
      const errors = validateDocument({ kind: 'note', markdown });
      if (errors.length) {
        s.showToast(`Nicht angelegt: ${errors[0].message}`);
        return { done: undefined };
      }
      const at = Date.now();
      const doc: Document = { id: newId(), title: '', markdown, kind: 'note', createdAt: at, updatedAt: at };
      const others = cardsOn(s.canvasCards, canvasId);
      const card = newCard({ canvasId, kind: 'note', refId: doc.id, x, y, at, others, size });
      const invalid = validateCanvasCard(card, { canvasIds: new Set(s.canvases.map((c) => c.id)), canvasCards: others });
      if (invalid.length) {
        s.showToast(`Nicht angelegt: ${invalid[0].message}`);
        return { done: undefined };
      }
      return stage({ label, docs: [doc], cards: [{ id: card.id, before: null, after: card }] }, { documentId: doc.id, cardId: card.id });
    });

  /**
   * Copies of cards for a pinboard (a paste, r14-pt „Auf Pinnwand kopieren …“), from the bottom of the stack to its top, the top-left
   * corner of their arrangement at `point`: a note as a new note with its document, every other card as a second card of its target;
   * a target that lies there already – or twice in `ordered` – gives no card, the one that shows it is in `existing`.
   */
  const copiesOf = async (canvasId: Id, ordered: readonly CanvasCard[], point: Point): Promise<{ docs: Document[]; edits: CardEdit[]; existing: Id[] }> => {
    const r = ctx.repo();
    const s = get();
    const at = Date.now();
    const here = cardsOn(s.canvasCards, canvasId);
    const spots = arrangedAt(ordered, point);
    const keys = topKeys(here, ordered.length);
    const docs: Document[] = [];
    const edits: CardEdit[] = [];
    const existing: Id[] = [];
    for (const [i, copy] of ordered.entries()) {
      if (copy.kind === 'note') {
        const source = await r.documents.get(copy.refId);
        if (!source) continue; // the note was deleted since it was copied
        const doc: Document = { id: newId(), title: source.title, markdown: source.markdown, kind: 'note', createdAt: at, updatedAt: at };
        if (source.colorKey !== undefined) doc.colorKey = source.colorKey;
        docs.push(doc);
        const card = copiedCard(copy, { canvasId, kind: 'note', refId: doc.id, x: spots[i].x, y: spots[i].y, z: keys[i], at, maxWidth: writeMax('note') });
        edits.push({ id: card.id, before: null, after: card });
        continue;
      }
      const target = cardTarget(copy.kind);
      if (!targetExists(target, copy.refId)) continue;
      // the target lies here already, or the paste carries it twice: the card that shows it is chosen, no second one
      const there = [...here, ...edits.flatMap((e) => (e.after ? [e.after] : []))].find((c) => c.refId === copy.refId && cardTarget(c.kind) === target);
      if (there) {
        if (!existing.includes(there.id)) existing.push(there.id);
        continue;
      }
      const kind: CanvasCardKind = target === 'item' ? 'item' : target === 'asset' ? 'image' : s.docIndex.get(copy.refId)?.kind === 'note' ? 'note' : 'document';
      const card = copiedCard(copy, { canvasId, kind, refId: copy.refId, x: spots[i].x, y: spots[i].y, z: keys[i], at, maxWidth: writeMax(kind) });
      edits.push({ id: card.id, before: null, after: card });
    }
    return { docs, edits, existing };
  };

  const internals: CanvasSliceInternals = {
    reset(canvases, cards, edges = []) {
      set({ canvases: [...canvases].sort(byOrder), canvasCards: groupCards(cards), canvasEdges: groupEdges(edges) });
    },

    commitEdgeRows(cs) {
      const now = get().canvasEdges;
      const next = edgesWith(now, cs);
      if (next !== now) set({ canvasEdges: next });
    },

    sectionPart(entry, direction) {
      const canvasEdits = entry.canvases ?? [];
      const cardEdits = entry.canvasCards ?? [];
      if (canvasEdits.length === 0 && cardEdits.length === 0) return undefined;
      const at = Date.now();
      const state = get();
      const pick = <T>(edit: SectionEdit<T>) => (direction === 'undo' ? edit.before : edit.after);
      // r14-w1 (W1-4): the state the entry left – the base of the guarded write (a field another tab changed since stays)
      const source = <T>(edit: SectionEdit<T>) => (direction === 'undo' ? edit.after : edit.before);
      const canvases: Canvas[] = [];
      const deleteCanvasIds: Id[] = [];
      for (const edit of canvasEdits) {
        const target = pick(edit);
        const current = state.canvases.find((c) => c.id === edit.id);
        if (target) canvases.push(revised(target, current, at));
        else if (current) deleteCanvasIds.push(edit.id);
      }
      // a card only on a pinboard that exists after this entry (one removed meanwhile by a sync takes its cards with it)
      const canvasAfter = (id: Id) => !deleteCanvasIds.includes(id) && (canvases.some((c) => c.id === id) || state.canvases.some((c) => c.id === id));
      const cards: CanvasCard[] = [];
      const deleteCardIds: Id[] = [];
      for (const edit of cardEdits) {
        const target = pick(edit);
        const current = findCard(state.canvasCards, edit.id);
        if (target) {
          if (canvasAfter(target.canvasId)) cards.push(revised(target, current, at));
        } else if (current) deleteCardIds.push(edit.id);
      }
      const changeSet: ChangeSet = { guarded: true };
      if (canvases.length) changeSet.canvases = canvases;
      if (deleteCanvasIds.length) changeSet.deleteCanvasIds = deleteCanvasIds;
      if (cards.length) changeSet.canvasCards = cards;
      if (deleteCardIds.length) changeSet.deleteCanvasCardIds = deleteCardIds;
      // WN1 (RV-W1-2): a removal has its base too – a pinboard or a card goes only while it is stored as the entry left it
      const canvasBases = canvasEdits.flatMap((e) => (source(e) ? [source(e) as Canvas] : []));
      const cardBases = cardEdits.flatMap((e) => (source(e) ? [source(e) as CanvasCard] : []));
      if (canvasBases.length || cardBases.length) changeSet.before = { ...(canvasBases.length ? { canvases: canvasBases } : {}), ...(cardBases.length ? { canvasCards: cardBases } : {}) };
      // R14-WN1-B2: the connections this direction removes itself (the entry's, in its plain part) – a pinboard with another stays
      const ownEdges = new Set((entry.canvasEdges ?? []).filter((e) => !pick(e)).map((e) => e.id));
      return {
        changeSet,
        commit: () => {
          // WN1 (RV-W1-6): memory takes what the guarded write keeps – a row memory shows changed by another tab stays as it is; the
          // native repository writes an undo whole (one window), so memory does too (R14-WN1: memory and database never part)
          const now = get();
          const change = { canvases, deleteCanvasIds, cards, deleteCardIds };
          const kept = ctx.repo().guardsUndo ? guardedCanvasMemory(now, change, { canvases: canvasBases, cards: cardBases }, ownEdges) : change;
          set(nextState(now, kept));
          if (kept.cards?.length) notifyCanvasHistory(kept.cards.map((c) => c.id));
        },
      };
    },

    syncPart(diff, undo) {
      const { canvases, canvasCards } = diff;
      if (!canvases.put.length && !canvases.remove.length && !canvasCards.put.length && !canvasCards.remove.length) return undefined;
      const changeSet: ChangeSet = undo ? { guarded: true } : {};
      if (canvases.put.length) changeSet.canvases = canvases.put;
      if (canvases.remove.length) changeSet.deleteCanvasIds = canvases.remove;
      if (canvasCards.put.length) changeSet.canvasCards = canvasCards.put;
      if (canvasCards.remove.length) changeSet.deleteCanvasCardIds = canvasCards.remove;
      // R14-WN1-B1: the bases – memory's rows before the diff (a sync, an import), or the rows as the entry left them (undo)
      const now = get();
      const canvasBases = undo ? [...undo.canvases] : canvases.put.flatMap((c) => now.canvases.filter((m) => m.id === c.id));
      const cardBases = undo
        ? [...undo.canvasCards]
        : canvasCards.put.flatMap((c) => {
            const card = findCard(now.canvasCards, c.id);
            return card ? [card] : [];
          });
      if (canvasBases.length || cardBases.length) changeSet.before = { ...(canvasBases.length ? { canvases: canvasBases } : {}), ...(cardBases.length ? { canvasCards: cardBases } : {}) };
      const change = { canvases: canvases.put, deleteCanvasIds: canvases.remove, cards: canvasCards.put, deleteCardIds: canvasCards.remove };
      return {
        changeSet,
        commit: () => {
          const state = get();
          // the connections the diff removes itself (R14-WN1-B2): a pinboard with another stays
          const ownEdges = new Set(diff.canvasEdges?.remove ?? []);
          set(nextState(state, undo && ctx.repo().guardsUndo ? guardedCanvasMemory(state, change, { canvases: canvasBases, cards: cardBases }, ownEdges) : change));
        },
      };
    },

    removalFor(target, refIds) {
      const wanted = new Set(refIds);
      const cards: CanvasCard[] = [];
      for (const m of get().canvasCards.values()) for (const c of m.values()) if (cardTarget(c.kind) === target && wanted.has(c.refId)) cards.push(c);
      if (cards.length === 0) return undefined;
      const ids = cards.map((c) => c.id);
      // R13-Z0-B7 (Z-E5): the cards' connections leave with them (never left behind unseen in the data and the sync)
      const gone = new Set(ids);
      const edgeEdits = [...new Set(cards.map((c) => c.canvasId))].flatMap((canvasId) => edgeRemovalEdits(edgesOn(canvasId), gone));
      const edgeIds = edgeEdits.map((e) => e.id);
      const commit = () => {
        const next = nextState(get(), { deleteCardIds: ids });
        if (edgeIds.length) next.canvasEdges = edgesWith(next.canvasEdges ?? get().canvasEdges, { deleteCanvasEdgeIds: edgeIds });
        set(next);
      };
      return { edits: cards.map((c) => ({ id: c.id, before: c, after: null })), ids, edgeEdits, edgeIds, commit };
    },
  };

  const actions: CanvasActions = {
    createNoteOnCanvas(canvasId, x, y, size) {
      return createNote(canvasId, '', x, y, 'Notiz angelegt', size);
    },

    createItemDocumentOnCanvas(cardId, x, y) {
      return ctx.runStaged<CreatedNote | undefined>(() => {
        const s = get();
        const itemCard = findCard(s.canvasCards, cardId);
        if (!itemCard || itemCard.kind !== 'item' || !s.items[itemCard.refId]) return { done: undefined };
        const at = Date.now();
        const doc: Document = { id: newId(), title: '', markdown: '', kind: 'document', createdAt: at, updatedAt: at };
        const link: ItemDocument = { itemId: itemCard.refId, documentId: doc.id, sort: nextLinkSort(s.docLinks.get(itemCard.refId) ?? []) };
        const others = cardsOn(s.canvasCards, itemCard.canvasId);
        const card = newCard({ canvasId: itemCard.canvasId, kind: 'document', refId: doc.id, x, y, at, others });
        const invalid = validateCanvasCard(card, { canvasIds: new Set(s.canvases.map((c) => c.id)), canvasCards: others });
        if (invalid.length) {
          s.showToast(`Nicht angelegt: ${invalid[0].message}`);
          return { done: undefined };
        }
        return stage({ label: 'Dokument angelegt', docs: [doc], links: [link], cards: [{ id: card.id, before: null, after: card }] }, { documentId: doc.id, cardId: card.id });
      });
    },

    createNoteFromText(canvasId, text, x, y) {
      const markdown = noteText(text);
      if (markdown.trim() === '') return Promise.resolve(undefined);
      return createNote(canvasId, markdown, x, y, 'Notiz angelegt');
    },

    addCard(canvasId, kind, refId, x, y, notice) {
      return ctx.runStaged<PlacedCard | undefined>(() => {
        const s = get();
        if (!canvasExists(canvasId)) return { done: undefined };
        // a document card's kind follows the document; an item (r13-s6: a medium) must exist
        const meta = kind === 'item' || kind === 'image' ? undefined : s.docIndex.get(refId);
        if (kind === 'item' ? !s.items[refId] : kind === 'image' ? !s.assets.has(refId) : !meta) return { done: undefined };
        const actual: CanvasCardKind = kind === 'item' || kind === 'image' ? kind : meta?.kind === 'note' ? 'note' : 'document';
        const cards = cardsOn(s.canvasCards, canvasId);
        const outcome = placeCard(cards, { canvasId, kind: actual, refId, x, y, at: Date.now() });
        if (outcome.existing) {
          // CARD_DUPLICATE: no second card of the target on this pinboard; the toast names the one that is there
          s.showToast(notice?.existing ?? ALREADY_HERE, false, notice?.action);
          return { done: { cardId: outcome.existing.id, existing: true } };
        }
        const invalid = validateCanvasCard(outcome.card, { canvasIds: new Set(s.canvases.map((c) => c.id)), canvasCards: cards, refExists: (k, id) => targetExists(cardTarget(k), id) });
        if (invalid.length) {
          s.showToast(`Nicht abgelegt: ${invalid[0].message}`);
          return { done: undefined };
        }
        const card = outcome.card;
        return stage(
          { label: `${kindLabel(actual)} auf die Pinnwand gelegt`, toast: notice?.placed, action: notice?.action, cards: [{ id: card.id, before: null, after: card }] },
          { cardId: card.id, existing: false },
        );
      });
    },

    placeDocumentOnCanvas(canvasId, documentId, x, y, notice) {
      return actions.addCard(canvasId, 'document', documentId, x, y, notice);
    },

    placeItemOnCanvas(canvasId, itemId, x, y, notice) {
      return actions.addCard(canvasId, 'item', itemId, x, y, notice);
    },

    placeImages(canvasId, placements) {
      return ctx.runStaged<Id[]>(() => {
        const s = get();
        if (!canvasExists(canvasId)) return { done: [] };
        const at = Date.now();
        const cards = [...cardsOn(s.canvasCards, canvasId)];
        const edits: CardEdit[] = [];
        const ids: Id[] = [];
        for (const { assetId, x, y } of placements) {
          const asset = s.assets.get(assetId);
          if (!asset) continue;
          const outcome = placeCard(cards, { canvasId, kind: 'image', refId: assetId, x, y, at });
          if (outcome.existing) {
            if (!ids.includes(outcome.existing.id)) ids.push(outcome.existing.id);
            continue;
          }
          const card: CanvasCard = { ...outcome.card, width: imageCardWidth(asset.width) };
          cards.push(card);
          edits.push({ id: card.id, before: null, after: card });
          ids.push(card.id);
        }
        if (edits.length === 0) {
          if (ids.length) s.showToast(ALREADY_HERE);
          return { done: ids };
        }
        const label = edits.length === 1 ? 'Bild auf die Pinnwand gelegt' : `${plural(edits.length, 'Bild', 'Bilder')} auf die Pinnwand gelegt`;
        return stage({ label, cards: edits }, ids);
      });
    },

    noteToItem(cardId, columnId) {
      const first = findCard(get().canvasCards, cardId);
      if (!first || first.kind !== 'note') return Promise.resolve(undefined);
      // the note's pending text is saved and its editing session ends first: the text is part of the note that becomes the
      // document, and the session's own entry lies below this one
      ctx.settleText(first.refId);
      return ctx.enqueueOperation(async () => {
        await ctx.endSessionNow(first.refId);
        const s = get();
        const noteCard = findCard(s.canvasCards, cardId);
        if (!noteCard || noteCard.kind !== 'note') return undefined;
        const note = await ctx.repo().documents.get(noteCard.refId);
        if (!note || note.kind !== 'note') return undefined;
        const title = noteTaskTitle(note, TITLE_MAX);
        if (!title) {
          s.showToast('Nicht angelegt: Die Notiz ist leer');
          return undefined;
        }
        const at = Date.now();
        const week = s.currentWeek;
        const drafted = ctx.draftItem({ title, columnId, week }, at);
        if ('error' in drafted) {
          s.showToast(`Nicht angelegt: ${drafted.error}`);
          return undefined;
        }
        const { item, patch } = drafted;
        const otherCards: CanvasCard[] = [];
        for (const m of s.canvasCards.values()) for (const c of m.values()) if (c.id !== noteCard.id && c.kind === 'note' && c.refId === note.id) otherCards.push(c);
        const plan = noteToItemPlan({ note, noteCard, otherCards, item, linkSort: 0, at, maxWidth: writeMax('item') });
        // r13-z0: the note card's connections go to the item card in its place (new records – the id follows the pair)
        const edgeEdits = retargetedEdgeEdits(edgesOn(noteCard.canvasId), noteCard.id, plan.itemCard.id, at);
        const entry: UndoEntry = {
          id: newId(),
          at,
          label: 'Als Aufgabe angelegt',
          patches: [patch],
          documents: [plan.documentEdit],
          documentLinks: [{ id: documentLinkKey(plan.link), before: null, after: plan.link }],
          canvasCards: plan.cardEdits,
          ...(edgeEdits.length ? { canvasEdges: edgeEdits } : {}),
          ...ctx.actionView(),
        };
        const cards = forward(plan.cardEdits);
        const lines = forward(edgeEdits);
        ctx.beginUndo(entry.id);
        // memory first (the board, the library and the pinboard show it at once), then everything in ONE transaction with the entry
        ctx.itemsCreated([item]);
        ctx.documentsChanged([plan.document]);
        ctx.linksCreated([plan.link]);
        const next = nextState(get(), { cards: cards.put, deleteCardIds: cards.remove });
        if (edgeEdits.length) next.canvasEdges = edgesWith(get().canvasEdges, { canvasEdges: lines.put, deleteCanvasEdgeIds: lines.remove });
        set(next);
        // r14-sp: with the net (as every card action)
        const saved = await ctx.persist(
          {
            items: [item],
            documents: [plan.document],
            documentLinks: [plan.link],
            canvasCards: cards.put,
            deleteCanvasCardIds: cards.remove,
            ...(lines.put.length ? { canvasEdges: lines.put } : {}),
            ...(lines.remove.length ? { deleteCanvasEdgeIds: lines.remove } : {}),
            // r14-w1 (W1-2): the note's card and its connections, changed, field by field
            before: { canvasCards: basesOf(plan.cardEdits), canvasEdges: basesOf(edgeEdits) },
          },
          entry,
        );
        if (!saved) return { itemId: item.id, cardId: plan.itemCard.id };
        await ctx.pushLogged(entry);
        get().showToast(noteAsItemLabel(s.columns.find((c) => c.id === columnId), week), true);
        return { itemId: item.id, cardId: plan.itemCard.id };
      });
    },

    moveCards(ids, delta) {
      return cardAction(ids, (n) => cardsLabel(n, 'verschoben'), (cards, onIt, at) => moveCardsEdits(cards, onIt, delta, at));
    },

    resizeCard(id, size) {
      return cardAction([id], () => 'Kartengröße geändert', (cards, onIt, at) => {
        const card = cards.find((c) => c.id === onIt[0]);
        // r14-pw (E28 (2)): the write limit of now, never narrower than the card is (cardResizeMax in resizeCardEdit)
        const edit = card && resizeCardEdit(card, size, at, writeMax(card.kind));
        return edit ? [edit] : [];
      });
    },

    bringToFront(ids) {
      return cardAction(ids, () => 'Nach vorn geholt', (cards, onIt, at) => restackEdits(cards, onIt, true, at));
    },

    sendToBack(ids) {
      return cardAction(ids, () => 'Nach hinten gelegt', (cards, onIt, at) => restackEdits(cards, onIt, false, at));
    },

    setCardCollapsed(ids, collapsed) {
      return cardAction(ids, (n) => cardsLabel(n, collapsed ? 'eingeklappt' : 'ausgeklappt'), (cards, onIt, at) => collapseEdits(cards, onIt, collapsed, at));
    },

    removeCards(ids) {
      // r12c/p17b requirement 6: the toast says what stays („Karte entfernt · Notiz bleibt in Dateien“)
      const kinds = new Set(ids.map((id) => findCard(get().canvasCards, id)?.kind).filter((k): k is CanvasCardKind => !!k));
      // r13-z0 (Z-E5): the cards' connections go with them, in the same entry – undo brings both
      return ctx.runStaged<boolean>(() => {
        const all: CardEdit[] = [];
        const lines: SectionEdit<CanvasEdge>[] = [];
        for (const [canvasId, onIt] of byCanvas(get().canvasCards, ids)) {
          const edits = removeCardsEdits(cardsOn(get().canvasCards, canvasId), onIt);
          all.push(...edits);
          lines.push(...edgeRemovalEdits(edgesOn(canvasId), new Set(edits.map((e) => e.id))));
        }
        if (all.length === 0) return { done: false };
        return stage({ label: removedLabel(all.length, kinds), cards: all, edges: lines }, true);
      });
    },

    duplicateCards(ids) {
      // item and (r13-s6) image cards are not duplicated: their target is one on a pinboard
      const sources = ids.map((id) => findCard(get().canvasCards, id)).filter((c): c is CanvasCard => !!c && isDocCard(c.kind));
      if (sources.length === 0) return Promise.resolve([]);
      ctx.flushDocuments(sources.map((c) => c.refId));
      return ctx.enqueueOperation(async () => {
        const r = ctx.repo();
        const at = Date.now();
        const docs: Document[] = [];
        const edits: CardEdit[] = [];
        for (const [canvasId, onIt] of byCanvas(get().canvasCards, sources.map((c) => c.id))) {
          const cards = cardsOn(get().canvasCards, canvasId);
          const originals = cards.filter((c) => onIt.includes(c.id)).sort(byZ);
          const keys = topKeys(cards, originals.length);
          for (const [i, original] of originals.entries()) {
            const source = await r.documents.get(original.refId);
            if (!source) continue; // the target is gone (placeholder): nothing to copy
            const kind = source.kind === 'note' ? 'note' : 'document';
            const title = kind === 'note' ? source.title : copyTitle(get().docIndex.get(source.id)?.title ?? source.title, TITLE_MAX);
            const doc: Document = { id: newId(), title, markdown: source.markdown, kind, createdAt: at, updatedAt: at };
            if (source.colorKey !== undefined) doc.colorKey = source.colorKey;
            docs.push(doc);
            const card = copiedCard(original, { canvasId, kind, refId: doc.id, x: original.x + DUPLICATE_OFFSET, y: original.y + DUPLICATE_OFFSET, z: keys[i], at, maxWidth: writeMax(kind) });
            edits.push({ id: card.id, before: null, after: card });
          }
        }
        if (edits.length === 0) return [];
        return stage({ label: cardsLabel(edits.length, 'dupliziert'), docs, cards: edits }, edits.map((e) => e.id)).write();
      });
    },

    pasteCards(canvasId, copied, point) {
      if (copied.length === 0 || !canvasExists(canvasId)) return Promise.resolve({ created: [], existing: [] });
      const ordered = [...copied].sort(byZ);
      ctx.flushDocuments(ordered.filter((c) => c.kind === 'note').map((c) => c.refId));
      return ctx.enqueueOperation(async () => {
        if (!canvasExists(canvasId)) return { created: [], existing: [] };
        const { docs, edits, existing } = await copiesOf(canvasId, ordered, point);
        if (edits.length === 0) {
          if (existing.length) get().showToast(ALREADY_HERE);
          return { created: [], existing };
        }
        const label = cardsLabel(edits.length, 'eingefügt');
        const toast = existing.length ? `${label} · ${existing.length === 1 ? '1 Karte' : plural(existing.length, 'Karte', 'Karten')} ${ALREADY_HERE}` : undefined;
        return stage({ label, toast, docs, cards: edits }, { created: edits.map((e) => e.id), existing }).write();
      });
    },

    transferCards(ids, canvasId, mode, point, open) {
      const nothing: PastedCards = { created: [], existing: [] };
      const pick = () => {
        const s = get();
        const cards = ids.map((id) => findCard(s.canvasCards, id)).filter((c): c is CanvasCard => !!c && c.canvasId !== canvasId);
        return transferSplit(cards, cardsOn(s.canvasCards, canvasId), mode, targetExists);
      };
      const titleOf = () => get().canvases.find((c) => c.id === canvasId)?.title;
      /** Everything lies there already: the toast says so, nothing is written. */
      const allThere = (existing: Id[], title: string): PastedCards => {
        if (existing.length) get().showToast(transferAllThere(existing.length, title), false, open?.(existing));
        return { created: [], existing };
      };
      if (mode === 'copy') {
        ctx.flushDocuments(pick().go.filter((c) => c.kind === 'note').map((c) => c.refId));
        return ctx.enqueueOperation(async () => {
          const title = titleOf();
          if (title === undefined) return nothing;
          const split = pick();
          const there = split.existing.map((c) => c.id);
          const { docs, edits, existing: late } = split.go.length ? await copiesOf(canvasId, split.go, point) : { docs: [], edits: [], existing: [] };
          const existing = [...there, ...late];
          if (edits.length === 0) return allThere(existing, title);
          const created = edits.map((e) => e.id);
          return stage({ label: transferLabel(mode, edits.length, title), toast: transferToast(mode, edits.length, existing.length, title), action: open?.(created), docs, cards: edits }, { created, existing }).write();
        });
      }
      return ctx.runStaged<PastedCards>(() => {
        const title = titleOf();
        if (title === undefined) return { done: nothing };
        const { go, existing: known } = pick();
        const existing = known.map((c) => c.id);
        if (go.length === 0) return { done: allThere(existing, title) };
        const s = get();
        const there = cardsOn(s.canvasCards, canvasId);
        const plan = movePlan({ go, edges: edgesOn(go[0].canvasId), canvasId, there, thereEdges: edgesOn(canvasId), point, at: Date.now(), maxWidth: writeMax });
        const canvasIds = new Set(s.canvases.map((c) => c.id));
        for (const e of plan.cardEdits) {
          const invalid = e.after ? validateCanvasCard(e.after, { canvasIds, canvasCards: there }) : [];
          if (invalid.length) {
            s.showToast(`Nicht verschoben: ${invalid[0].message}`);
            return { done: nothing };
          }
        }
        return stage(
          { label: transferLabel(mode, go.length, title), toast: transferToast(mode, go.length, existing.length, title), action: open?.(plan.ids), cards: plan.cardEdits, edges: plan.edgeEdits },
          { created: plan.ids, existing },
        );
      });
    },

    createCanvas(title) {
      return ctx.runStaged<Id | undefined>(() => {
        const name = title.trim();
        const errors = validateCanvas({ title: name });
        if (errors.length) {
          get().showToast(`Nicht angelegt: ${errors[0].message}`);
          return { done: undefined };
        }
        const at = Date.now();
        const order = get().canvases.reduce((max, c) => Math.max(max, c.order), -1) + 1;
        const canvas: Canvas = { id: newId(), title: name, order, createdAt: at, updatedAt: at };
        return stage({ label: 'Pinnwand angelegt', canvases: [{ id: canvas.id, before: null, after: canvas }] }, canvas.id);
      });
    },

    renameCanvas(id, title) {
      return ctx.runStaged<boolean>(() => {
        const canvas = get().canvases.find((c) => c.id === id);
        const name = title.trim();
        if (!canvas || name === canvas.title) return { done: false };
        const errors = validateCanvas({ title: name });
        if (errors.length) {
          get().showToast(`Nicht umbenannt: ${errors[0].message}`);
          return { done: false };
        }
        const after: Canvas = { ...canvas, title: name, updatedAt: Math.max(Date.now(), canvas.updatedAt + 1) };
        return stage({ label: 'Pinnwand umbenannt', canvases: [{ id, before: canvas, after }] }, true);
      });
    },

    deleteCanvas(id) {
      return ctx.runStaged<boolean>(() => {
        const s = get();
        const canvas = s.canvases.find((c) => c.id === id);
        if (!canvas) return { done: false };
        if (s.canvases.length === 1) {
          s.showToast(LAST_CANVAS_STAYS);
          return { done: false };
        }
        // the cards go with it (their rows in the entry: undo brings the pinboard and every card back); r13-z0: its connections too
        const cards = cardsOn(s.canvasCards, id).map((c): CardEdit => ({ id: c.id, before: c, after: null }));
        const edges = edgesOn(id).map((e): SectionEdit<CanvasEdge> => ({ id: e.id, before: e, after: null }));
        return stage({ label: 'Pinnwand gelöscht', canvases: [{ id, before: canvas, after: null }], cards, edges }, true);
      });
    },

    orphanCards(canvasId) {
      return orphanCardsOf(get().canvasCards.get(canvasId)?.values() ?? [], targetExists);
    },

    connectCards(fromCardId, toCardId) {
      return ctx.runStaged<Connected | undefined>(() => {
        const drafted = draftEdge(fromCardId, toCardId, Date.now());
        if (!drafted) return { done: undefined };
        if ('error' in drafted) {
          get().showToast(`Nicht verbunden: ${drafted.error}`);
          return { done: undefined };
        }
        // one connection per pair (either way round, canvasEdgeId): the one there is gets chosen, nothing written
        if (findEdge(drafted.id)) return { done: { edgeId: drafted.id, existing: true } };
        return stage({ label: EDGE_LABELS.created, edges: [{ id: drafted.id, before: null, after: drafted }] }, { edgeId: drafted.id, existing: false });
      });
    },

    connectToNewNote(fromCardId, x, y) {
      return ctx.runStaged<ConnectedNote | undefined>(() => {
        const s = get();
        const from = findCard(s.canvasCards, fromCardId);
        if (!from || !canvasExists(from.canvasId)) return { done: undefined };
        const at = Date.now();
        const doc: Document = { id: newId(), title: '', markdown: '', kind: 'note', createdAt: at, updatedAt: at };
        const others = cardsOn(s.canvasCards, from.canvasId);
        const card = newCard({ canvasId: from.canvasId, kind: 'note', refId: doc.id, x, y, at, others });
        const invalid = validateCanvasCard(card, { canvasIds: new Set(s.canvases.map((c) => c.id)), canvasCards: others });
        if (invalid.length) {
          s.showToast(`Nicht angelegt: ${invalid[0].message}`);
          return { done: undefined };
        }
        const edge = newEdge(from.canvasId, from.id, card.id, at);
        return stage(
          { label: EDGE_LABELS.note, docs: [doc], cards: [{ id: card.id, before: null, after: card }], edges: [{ id: edge.id, before: null, after: edge }] },
          { documentId: doc.id, cardId: card.id, edgeId: edge.id },
        );
      });
    },

    setEdgeLabel(edgeId, text) {
      const label = edgeLabelValue(text);
      return edgeChange(edgeId, (_b, a) => (a.label ? EDGE_LABELS.label : EDGE_LABELS.labelRemoved), () => ({ label }));
    },

    setEdgeEnds(edgeId, ends) {
      return edgeChange(edgeId, () => EDGE_LABELS.ends, () => ({ ends }));
    },

    reverseEdge(edgeId) {
      return edgeChange(edgeId, () => EDGE_LABELS.reversed, (e) => ({ fromCardId: e.toCardId, toCardId: e.fromCardId }));
    },

    setEdgeColor(edgeId, colorKey) {
      return edgeChange(edgeId, () => EDGE_LABELS.color, () => ({ colorKey }));
    },

    removeEdges(ids) {
      return ctx.runStaged<boolean>(() => {
        const edits: SectionEdit<CanvasEdge>[] = [];
        for (const id of new Set(ids)) {
          const e = findEdge(id);
          if (e) edits.push({ id, before: e, after: null });
        }
        if (edits.length === 0) return { done: false };
        return stage({ label: edgesRemovedLabel(edits.length), edges: edits }, true);
      });
    },
  };

  return { state: { canvases: [], canvasCards: new Map(), canvasEdges: new Map() }, actions, internals };
}

/**
 * The default pinboard when the repository holds none (C-E5 a: „Allgemein“ with its fixed id and time stamps – idempotent, every
 * device makes the same record, older than any change of the user, P17A-B1): written without an undo entry. Returns the
 * pinboards to load.
 */
export async function ensureDefaultCanvas(repo: Repository): Promise<Canvas[]> {
  const list = await repo.canvas.list();
  if (list.length > 0) return list;
  const canvas = defaultCanvas();
  await repo.applyChangeSet({ canvases: [canvas] });
  return [canvas];
}
