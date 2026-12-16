// UI state of the pinboard (r12c/p17b requirements 5 to 8): which cards are chosen, the touch mode „Auswählen“, what is being
// edited in a card (a note's text in place, an item card's title), the list instead of the surface, the documents shown whole,
// the phone's „Größe ändern“, the cards copied with Strg/Cmd+C and the card menu's request. Device-local memory only (nothing is
// stored, nothing synced). A small zustand store of its own, so a choice renders the surface's cards that change and the panel,
// never the board or the calendar.
// The primary card (the last one chosen) is what the details panel shows (useRoutedSelection, source 'card'); a Shift+click or
// the mode „Auswählen“ adds further cards that are moved and removed together. r13-u3 (U-E4): from 768 px the address ?card=
// carries it only while the panel is wanted (`panelOpen`) – a tap chooses without the panel.
// r13-z0 (Z-E3, Z-E4): a chosen connection (`edge`, never together with chosen cards), the one whose label is written, the target
// mode of „Verbinden mit …“ (`connecting`) and the connection menu's request.
// r13-gk4 (N187, SPEZ §6.4): the tool („Auswählen“ or „Pfeil“), the card touched last in the tool and the source of a pull –
// together with the hover they name the ONE card with points (core/canvas/arrowTool pointsCard).

import { create } from 'zustand';

import type { MenuAnchor } from '@/ui/common/ContextMenu';
import type { CanvasTool } from '@/core/canvas/arrowTool';
import type { TransferMode } from '@/core/canvas/transfer';
import type { CanvasCard, Id } from '@/core/domain/types';
import type { MoveSheetAnchor } from '@/core/layout/moveSheet';

/** What is written in a card: a note's text, a document's text (r13-u3), an item card's title. */
export type CardEditKind = 'note' | 'doc' | 'title';

/** The text of a note or a document is written in the card (its gestures rest meanwhile; the title of an item keeps them). */
export function writesText(kind: CardEditKind | undefined): boolean {
  return kind === 'note' || kind === 'doc';
}

export interface CardEditing {
  id: Id;
  /** 'note' / 'doc': the text in place (DocumentEditor `card`); 'title': an item card's title in the card. */
  kind: CardEditKind;
  /** The caret at this offset (where the card was clicked a second time or double-clicked) or at the end. */
  caret?: number;
  /** r13-u3 (U-E8 „Doppelklick (Wort)“): the word around `caret` is marked, not just the caret set. */
  word?: boolean;
  /**
   * r13-u3: the writing began with a tap on the card at this page point and time – the second press of a double click that follows
   * at once belongs to it (it marks the word at `caret`, CanvasCardFace), whatever the writer now shows under the pointer.
   */
  tap?: { x: number; y: number; at: number };
  /**
   * r14-gl6 (G-E15, PW-2): the tap the writing began with hit the drawn text (noteHitAt) – only then does the second press of a
   * double click mark the word there; a tap beside or below the text puts the caret, never a word.
   */
  exact?: boolean;
  /** R13-U3-B7 (U-E8): an item's title writes at once (the double action: Doppelklick, Enter, „Bearbeiten“), else it is „gewählt“. */
  writes?: boolean;
  /** Raised to ask the editor for writing again (a second double click on the same note). */
  request: number;
  /**
   * r13-g1 (G1-E1): the card's height in the frame before this writing began (world units) – the card is never lower while it is
   * written; undefined for a card written from its birth. Kept by a further request of the same writing.
   */
  from?: number;
  /** r13-g1: one number per writing (a further request keeps it) – the writer's height is measured under its own key each time. */
  session: number;
}

/**
 * How a writing starts (startEdit): the word around the caret marked, the tap it began with, an item's title writing at once, the
 * card's height before (r13-g1).
 */
export interface CardEditStart {
  word?: boolean;
  tap?: { x: number; y: number; at: number };
  /** r14-gl6: the tap hit the drawn text (CardEditing.exact). */
  exact?: boolean;
  writes?: boolean;
  from?: number;
}

/** r13-g1: the number of the last writing begun (CardEditing.session). */
let sessions = 0;

export interface CardMenuRequest {
  cardIds: readonly Id[];
  anchor: MenuAnchor;
  /**
   * Where it was opened: on the card or the list (all entries) or in a details head / a route („Bearbeiten“ and „Öffnen“ go);
   * r13-u3 'fields': the small window at an item card (Erledigt, Woche, Tag, Zeitbereich, Spalte, Dokumente; requirement 3).
   */
  from: 'card' | 'details' | 'fields';
  /** r14-pt (E26, E61): a finger's hold on the card opened it – no row takes the focus (no key came). */
  held?: boolean;
}

/** r14-pt (E61): the sheet with the pinboards – which cards go, how, and where the sheet opens (where the card menu stood). */
export interface TransferRequest {
  cardIds: readonly Id[];
  mode: TransferMode;
  anchor: MoveSheetAnchor;
  /** Web: gets the focus back when the sheet closes. */
  returnTo?: HTMLElement | null;
}

interface CanvasUiState {
  /** Chosen cards in the order they were chosen; the last one is the primary (?card=, the panel). */
  selected: readonly Id[];
  /** Touch „Auswählen“: every tap adds or takes out a card (requirement 6). */
  selectMode: boolean;
  editing: CardEditing | undefined;
  /** „Liste“: the cards as a list in reading order instead of the surface (requirement 8). */
  listMode: boolean;
  /** Documents shown whole instead of the 480-px preview („Ganz zeigen“). */
  shownWhole: ReadonlySet<Id>;
  /** Phone: the card whose size grips „Größe ändern“ showed (a tap then chooses instead of opening the route). */
  sizing: Id | undefined;
  /** Strg/Cmd+C: copies of the copied cards (pasteCards). */
  copied: readonly CanvasCard[];
  menu: CardMenuRequest | undefined;
  /** The card the keyboard focus is on (roving focus of the surface). */
  focusId: Id | undefined;
  /**
   * r13-u3 (U-E4): the details panel is wanted – opened by „⋯ › Details“, the key I or an address with ?card=; from 768 px a tap
   * chooses without it. It shows while this holds AND a card is chosen, and follows the choice; letting go of the choice ends it.
   */
  panelOpen: boolean;
  /** r13-z0 (Z-E4): the chosen connection – choosing cards lets go of it, choosing it lets go of the cards. */
  edge: Id | undefined;
  /** r13-z0 (Z-E4): the connection whose label is being written (the field at its middle). */
  labelEdit: Id | undefined;
  /** r13-z0 (Z-E3 „Verbinden mit …“): the target mode – the card a click or tap on another card connects from. */
  connecting: Id | undefined;
  /** r13-z0: the connection menu's request (its „⋯“, a right click, Umschalt+F10). */
  edgeMenu: EdgeMenuRequest | undefined;
  /**
   * r13-gk2 (N187, SPEZ §6.1): a menu of the page – the pinboards (the island at the top left, on the phone the bar's chip), the
   * zoom (the island's value) or the page's menu „Ansicht“ (the bar); the buttons ask, CanvasTabActions shows it. r14-pt (E61):
   * also the menu of the free area (a finger's hold or a right click there).
   */
  pageMenu: PageMenuRequest | undefined;
  /** r14-pt (E61): the sheet „Auf Pinnwand kopieren“ / „Auf Pinnwand verschieben“. */
  transfer: TransferRequest | undefined;
  /** r13-gk4 (SPEZ §6.4): the tool – „Pfeil“ shows the points of one card and pulls connections from a card's body. */
  tool: CanvasTool;
  /** r13-gk4: at the touch, the card touched last in the tool (its points show; there is no hover). */
  touched: Id | undefined;
  /** r13-gk4: the card a pull runs from – it keeps its points until the release. */
  pulling: Id | undefined;

  select(ids: readonly Id[]): void;
  setSelectMode(on: boolean): void;
  startEdit(id: Id, kind: CardEditKind, caret?: number, start?: CardEditStart): void;
  stopEdit(id?: Id): void;
  setListMode(on: boolean): void;
  toggleWhole(id: Id): void;
  setSizing(id: Id | undefined): void;
  setCopied(cards: readonly CanvasCard[]): void;
  showMenu(request: CardMenuRequest): void;
  hideMenu(): void;
  setFocusId(id: Id | undefined): void;
  setPanelOpen(on: boolean): void;
  chooseEdge(id: Id | undefined): void;
  editEdgeLabel(id: Id | undefined): void;
  setConnecting(id: Id | undefined): void;
  showEdgeMenu(request: EdgeMenuRequest | undefined): void;
  showPageMenu(request: PageMenuRequest | undefined): void;
  showTransfer(request: TransferRequest | undefined): void;
  /** Sets the tool (canvasActions chooseTool reckons it and lets go of the choice first). Leaving the arrow forgets its card. */
  setTool(tool: CanvasTool): void;
  setTouched(id: Id | undefined): void;
  setPulling(id: Id | undefined): void;
}

/** r13-z0: where the connection menu opens. */
export interface EdgeMenuRequest {
  edgeId: Id;
  anchor: MenuAnchor;
}

/** r13-gk2: which menu of the page opens where. */
export interface PageMenuRequest {
  kind: 'canvas' | 'zoom' | 'view' | 'free';
  anchor: MenuAnchor;
  /** r14-pt (E26): a finger's hold opened it – no row takes the focus. */
  held?: boolean;
}

const NONE: readonly Id[] = [];

export const useCanvasUi = create<CanvasUiState>((set, get) => ({
  selected: NONE,
  selectMode: false,
  editing: undefined,
  listMode: false,
  shownWhole: new Set(),
  sizing: undefined,
  copied: [],
  menu: undefined,
  focusId: undefined,
  panelOpen: false,
  edge: undefined,
  labelEdit: undefined,
  connecting: undefined,
  edgeMenu: undefined,
  pageMenu: undefined,
  transfer: undefined,
  tool: 'select',
  touched: undefined,
  pulling: undefined,

  select(ids) {
    const cur = get().selected;
    if (cur.length === ids.length && cur.every((id, i) => id === ids[i])) return;
    const editing = get().editing;
    // a different choice ends an edit of a card that is no longer chosen; no choice ends the wish for the panel (r13-u3)
    // r13-z0: choosing cards lets go of a chosen connection (the marquee chooses cards only, Z-E4)
    set({
      selected: ids.length ? [...ids] : NONE,
      editing: editing && ids.includes(editing.id) ? editing : undefined,
      sizing: ids.length === 1 && ids[0] === get().sizing ? get().sizing : undefined,
      panelOpen: ids.length ? get().panelOpen : false,
      ...(ids.length && get().edge ? { edge: undefined, labelEdit: undefined } : {}),
    });
  },
  setSelectMode(on) {
    if (get().selectMode !== on) set({ selectMode: on });
  },
  startEdit(id, kind, caret, start) {
    const cur = get().editing;
    // r13-g1: a further request of the same writing (the word of a double click) keeps its session and its height before
    const same = cur !== undefined && cur.id === id && cur.kind === kind;
    const from = start?.from ?? (same ? cur.from : undefined);
    set({ editing: { id, kind, caret, word: start?.word, tap: start?.tap, exact: start?.exact, writes: start?.writes, request: (cur?.request ?? 0) + 1, from, session: same ? cur.session : ++sessions } });
  },
  stopEdit(id) {
    const cur = get().editing;
    if (cur && (id === undefined || cur.id === id)) set({ editing: undefined });
  },
  setListMode(on) {
    if (get().listMode !== on) set({ listMode: on, editing: undefined });
  },
  toggleWhole(id) {
    const next = new Set(get().shownWhole);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    set({ shownWhole: next });
  },
  setSizing(id) {
    if (get().sizing !== id) set({ sizing: id });
  },
  setCopied(cards) {
    set({ copied: cards });
  },
  showMenu(request) {
    set({ menu: request });
  },
  hideMenu() {
    if (get().menu) set({ menu: undefined });
  },
  setFocusId(id) {
    if (get().focusId !== id) set({ focusId: id });
  },
  setPanelOpen(on) {
    if (get().panelOpen !== on) set({ panelOpen: on });
  },
  chooseEdge(id) {
    const s = get();
    if (s.edge === id && (!id || s.selected.length === 0)) return;
    // a connection chosen: no card is (the ring, the panel and an edit of a card end); none: its label field closes too
    if (id) set({ edge: id, labelEdit: s.labelEdit === id ? id : undefined, selected: NONE, editing: undefined, sizing: undefined, panelOpen: false });
    else set({ edge: undefined, labelEdit: undefined });
  },
  editEdgeLabel(id) {
    if (get().labelEdit === id) return;
    set(id ? { labelEdit: id, edge: id, selected: NONE, editing: undefined, panelOpen: false } : { labelEdit: undefined });
  },
  setConnecting(id) {
    if (get().connecting !== id) set({ connecting: id });
  },
  showEdgeMenu(request) {
    if (get().edgeMenu !== request) set({ edgeMenu: request });
  },
  showPageMenu(request) {
    if (get().pageMenu !== request) set({ pageMenu: request });
  },
  showTransfer(request) {
    if (get().transfer !== request) set({ transfer: request });
  },
  setTool(tool) {
    if (get().tool === tool) return;
    set(tool === 'arrow' ? { tool, selectMode: false, connecting: undefined } : { tool, touched: undefined, pulling: undefined });
  },
  setTouched(id) {
    if (get().touched !== id) set({ touched: id });
  },
  setPulling(id) {
    if (get().pulling !== id) set({ pulling: id });
  },
}));

/** The primary chosen card (?card=, the details panel). */
export function primaryCard(selected: readonly Id[]): Id | undefined {
  return selected.length ? selected[selected.length - 1] : undefined;
}
