// Kleiner UI-Zustand rund um ein einzelnes Element (Design-Runde 7): das Kontextmenü (Rechtsklick) und die Titel-Bearbeitung
// direkt im Kasterl (r12s/p10: a single tap opens it, before the double click) with its live mirror for the details
// (useTitleDraft). Getrennt vom App-Store, damit nur das betroffene Kasterl neu rendert.

import { create } from 'zustand';

import type { Id } from '@/core/domain/types';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import type { MoveSheetAnchor } from '@/core/layout/moveSheet';
import type { ViewKey } from '@/ui/app/views';
import { whenNoDrag } from '@/ui/drag/dragBusy';

export interface ItemMenuRequest {
  itemId: Id;
  /** Fensterposition des Zeigers. */
  x: number;
  y: number;
  /** Der Titel lässt sich hier direkt bearbeiten (Board-Kasterl); sonst führt „Bearbeiten“ in den Inspector. */
  inlineEdit: boolean;
  /**
   * r14-mt (E26, E24): the element's window rectangle when a hold at the touch opened the menu – it stands under, over or beside
   * the element, never on it (ContextMenu anchor `element`); without it at the pointer (x, y) as for the right click.
   */
  rect?: AnchorRect;
}

interface ItemMenuState {
  request?: ItemMenuRequest;
  show(request: ItemMenuRequest): void;
  hide(): void;
}

export const useItemMenu = create<ItemMenuState>((set) => ({
  request: undefined,
  show: (request) => set({ request }),
  hide: () => set({ request: undefined }),
}));

interface TitleEditState {
  /** Titel wird direkt im Element bearbeitet (Kasterl, Kalender-Block). */
  editingId?: Id;
  /**
   * Eben angelegtes Element (Runde 11 D6): sein Titel „Neues Element“ startet vollständig markiert (Tippen ersetzt ihn) – im
   * Element (with editingId) or in the details (with panelId). r12s/p10 (Robin N044): an unchanged new item is never discarded any
   * more – it stays as „Neues Element“; the mark only says „open the title fully selected“.
   */
  freshId?: Id;
  /**
   * The title of the details opens for editing (r12s/p10): a new item on the phone (route), or a tap on a card the overlay will lie
   * over (core/layout/titleEdit) – caret at the end, or fully selected when the item is fresh. Cleared when that edit ends.
   */
  panelId?: Id;
  /**
   * Reiter (Szene), in dem die laufende Bearbeitung ihr Titelfeld zeigt (Runde 11, Reiter bleiben montiert): Wochenboard und
   * Kalender zeigen dasselbe Element, editingId gilt app-weit. Das erste Feld nach start() hält seine Szene fest (claimScene);
   * ein Feld für dasselbe Element in einer anderen Szene – etwa im erst mitten in der Bearbeitung montierten Reiter (lazy,
   * erster Besuch) – öffnet nicht. undefined: noch kein Feld; null: Feld außerhalb einer Reiter-Szene.
   */
  scene?: ViewKey | null;
  /**
   * The title being edited is „writing“ (r13-u4, U-E8; core/layout/titlePress): a character was typed or pasted, an arrow, Pos1/Ende
   * or Umschalt key pressed, a double or triple click or a further click hit the text, or the item is new or duplicated (`fresh`).
   * Without it the title is only „selected“: every pull drags the card, Entf and Rücktaste ask for the deletion (U-E9).
   */
  writingId?: Id;
  /** Starts the inline edit of `id`: selected (caret at the end), or writing for a new item (`fresh`) or with `writing`. */
  start(id: Id, fresh?: boolean, writing?: boolean): void;
  /** The running inline edit of `id` now writes (U-E8); nothing when another item is edited. */
  write(id: Id): void;
  stop(): void;
  /**
   * Ends the inline edit only if it still belongs to `id` (r12s/p10): an ending field must not end the edit a tap has just
   * started in another card (before, every ending field called stop() and could end its successor's edit).
   */
  stopIf(id: Id): void;
  /** Frisch angelegt, Titel in den Details bearbeiten (keine Bearbeitung im Element), vollständig markiert. */
  markFresh(id: Id): void;
  /** Edit the title in the details, caret at the end (r12s/p10: the overlay will cover the tapped card). */
  startInPanel(id: Id): void;
  /** Frisch-Markierung aufheben (nur, wenn sie noch für diese Id gilt; ohne Id immer). */
  clearFresh(id?: Id): void;
  /** The details' title edit of `id` has ended: neither panelId nor the fresh mark apply any more. */
  endPanelEdit(id: Id): void;
  /** Das Titelfeld in `scene` zeigt die Bearbeitung von `id` (nur, solange sie läuft und noch keine Szene festhält). */
  claimScene(id: Id, scene: ViewKey | null): void;
}

export const useTitleEdit = create<TitleEditState>((set, get) => ({
  editingId: undefined,
  freshId: undefined,
  writingId: undefined,
  panelId: undefined,
  scene: undefined,
  // jeder Start gibt die Szene frei – auch für dasselbe Element: das Feld der Szene, in der neu gestartet wurde, hält sie fest
  start: (id, fresh, writing) => set({ editingId: id, freshId: fresh ? id : undefined, writingId: fresh || writing ? id : undefined, panelId: undefined, scene: undefined }),
  write: (id) => {
    const s = get();
    if (s.editingId === id && s.writingId !== id) set({ writingId: id });
  },
  stop: () => set({ editingId: undefined, freshId: undefined, writingId: undefined, scene: undefined }),
  stopIf: (id) => {
    if (get().editingId === id) set({ editingId: undefined, freshId: undefined, writingId: undefined, scene: undefined });
  },
  markFresh: (id) => set({ editingId: undefined, freshId: id, writingId: undefined, panelId: id, scene: undefined }),
  startInPanel: (id) => set({ editingId: undefined, freshId: undefined, writingId: undefined, panelId: id, scene: undefined }),
  clearFresh: (id) => {
    if (id === undefined || get().freshId === id) set({ freshId: undefined });
  },
  endPanelEdit: (id) => {
    const s = get();
    if (s.panelId === id || (s.freshId === id && s.editingId !== id)) set({ panelId: s.panelId === id ? undefined : s.panelId, freshId: s.freshId === id && s.editingId !== id ? undefined : s.freshId });
  },
  claimScene: (id, scene) => {
    const s = get();
    if (s.editingId === id && s.scene === undefined) set({ scene });
  },
}));

/**
 * Darf das Titelfeld von `id` in `scene` die Bearbeitung zeigen? Nur, solange sie läuft und keine andere Szene sie festhält.
 * Selektor-tauglich (useTitleEdit((st) => titleFieldHere(st, id, scene))): für jedes andere Element bleibt das Ergebnis false.
 */
export function titleFieldHere(st: Pick<TitleEditState, 'editingId' | 'scene'>, id: Id, scene: ViewKey | null): boolean {
  return st.editingId === id && (st.scene === undefined || st.scene === scene);
}

/** How long a hand-over waits for the card's field to take it (its unmount saves a frame later). */
const HAND_OVER_MS = 2000;
/** Items whose title edit went from the card to the details' page at a turn of the window, with the time of the hand-over. */
const handedToPage = new Map<Id, number>();

/**
 * R14-FO-G4 (r14-fo, AS-47; Auftrag Anf. 4 „Kein Entwurf geht verloren“): the window turns to the phone's operation while the title
 * of `id` is typed in its card or block – the edit goes on in the title of the item's page (caret at the end, as the iPad's details
 * title goes on there), and the card's field, which leaves with the wide form, saves what was typed without a toast: a turn of
 * the window is no action of the user's („Titel geändert · Rückgängig“ stood over the board after the way back). Undo keeps it.
 */
export function handTitleToPage(id: Id): void {
  if (useTitleEdit.getState().editingId !== id) return;
  handedToPage.set(id, Date.now());
  useTitleEdit.getState().startInPanel(id);
}

/** The card's field of `id` saves now: true once when its edit was handed to the page (handTitleToPage) a moment ago. */
export function takeTitleHandOver(id: Id, now: number = Date.now()): boolean {
  const at = handedToPage.get(id);
  handedToPage.delete(id);
  return at !== undefined && now - at <= HAND_OVER_MS;
}

interface TitleDraftState {
  /** Item whose title is being typed in its card or block (undefined: no inline edit runs). */
  id?: Id;
  /** What the field shows now – mirrored live into the details (r12s/p10: „das wird live gesynkt seitlich in die Leiste“). */
  text: string;
  set(id: Id, text: string): void;
  /** The field of `id` ends: no mirror any more (only while it is still that item's draft). */
  clear(id: Id): void;
}

/**
 * The live mirror of an inline title edit (r12s/p10, Robin N024): the card's field writes every keystroke here, the details title
 * reads it (one small subscriber; the board and the cards never read it – no render beyond the details' title per keystroke).
 */
export const useTitleDraft = create<TitleDraftState>((set, get) => ({
  id: undefined,
  text: '',
  set: (id, text) => set({ id, text }),
  clear: (id) => {
    if (get().id === id) set({ id: undefined, text: '' });
  },
}));

/**
 * „Tipp daneben beendet nur“ (Runde 11 D6/D10): ein Druck, der eine Bearbeitung beendet oder einen Modus verlässt (Titel im
 * Kasterl, Spaltenname, Spalten-Bearbeitungsmodus), wirkt nicht zusätzlich am Ziel – er wählt kein Kasterl aus und legt nichts
 * an. Gesetzt beim Beenden, verbraucht vom ersten Tipp-Handler (takeDismissKind); der nächste pointerdown setzt ihn zurück.
 * r12s/p10: the kind says which edit ended – 'title' (the title in a card or block) or 'other' (column name, column edit mode).
 * Since a tap on a card starts a title edit, almost every next press ends one; a press on a card, a checkbox or „+ Element“
 * then acts at once (cardTap.consumeDismissTap with `acts`), only free space keeps „ends only“.
 */
export type DismissKind = 'title' | 'other';
let dismissPress: DismissKind | undefined;
let dismissReset: (() => void) | null = null;

/**
 * r14-gf5 (requirement 6, Systemanalyse zustand, probe probe-dismiss.mjs): natively there is no `document` and no pointerdown that
 * resets the mark – a blur without a tap of its own (the iPad's key „hide keyboard“, a blur that came after its tap's handler) left
 * it standing, and the next tap much later was swallowed: a tap into the empty calendar created nothing, a tap on a card did not
 * choose it. Natively the mark lapses at the next touch start at the app's root (noteRootTouchStart, before that touch's own
 * handlers) or after this long – the tap that ended the edit has had its turn by then.
 */
export const DISMISS_MARK_MS = 400;
let dismissLapse: ReturnType<typeof setTimeout> | null = null;

function lapseDismissMark(): void {
  dismissPress = undefined;
  if (dismissLapse) clearTimeout(dismissLapse);
  dismissLapse = null;
}

/** Natively: a touch starts at the app's root (capture phase, `_layout.tsx`) – a mark of an earlier press is stale. */
export function noteRootTouchStart(): void {
  if (dismissPress !== undefined || dismissLapse) lapseDismissMark();
}

export function markDismissPress(kind: DismissKind = 'other'): void {
  // an 'other' mark of the same press wins: leaving a mode stays „ends only“ everywhere
  dismissPress = dismissPress === 'other' ? 'other' : kind;
  if (typeof document === 'undefined') {
    // natively (no document): the mark lapses after DISMISS_MARK_MS or at the next touch start (noteRootTouchStart)
    if (dismissLapse) clearTimeout(dismissLapse);
    dismissLapse = setTimeout(lapseDismissMark, DISMISS_MARK_MS);
    return;
  }
  if (dismissReset) return;
  // erst den NÄCHSTEN Druck abwarten: der laufende hat die Bearbeitung beendet (sein pointerdown ist schon durch)
  const arm = () => {
    const onDown = () => {
      dismissPress = undefined;
      document.removeEventListener('pointerdown', onDown, true);
      dismissReset = null;
    };
    document.addEventListener('pointerdown', onDown, true);
    dismissReset = () => document.removeEventListener('pointerdown', onDown, true);
  };
  setTimeout(arm, 0);
  dismissReset = () => undefined;
}

/** Which edit the running press has ended (undefined: none). Consumes the mark. */
export function takeDismissKind(): DismissKind | undefined {
  const was = dismissPress;
  dismissPress = undefined;
  if (dismissLapse) {
    clearTimeout(dismissLapse);
    dismissLapse = null;
  }
  return was;
}

interface ColumnMenuRequest {
  columnId: Id;
  x: number;
  y: number;
}

interface ColumnMenuState {
  request?: ColumnMenuRequest;
  show(request: ColumnMenuRequest): void;
  hide(): void;
}

/** Kontextmenü eines Spaltenkopfs (Rechtsklick): Ausblenden erst nach Wahl, nicht schon beim Klick. */
export const useColumnMenu = create<ColumnMenuState>((set) => ({
  request: undefined,
  show: (request) => set({ request }),
  hide: () => set({ request: undefined }),
}));

/**
 * r14-mt (E26, Robin N235): an element held at the touch until it lifted and let go without moving – its menu at its window
 * rectangle `rect` (the drag controllers of the board, the phone and the calendar call it from the release, once per release).
 * The same menu as the right click there: ItemMenuHost shows it, and for a routine day of the calendar its day's menu. While its
 * title is being written, holding stays as it was (no menu, E26).
 */
export function requestHoldMenu(itemId: Id, rect: AnchorRect, inlineEdit: boolean): void {
  if (useTitleEdit.getState().writingId === itemId || writingLift === itemId) return;
  useColumnMenu.getState().hide();
  useItemMenu.getState().show({ itemId, x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, inlineEdit, rect });
}

/** The element whose writing its lift ended (noteWritingLift), until that drag is over. */
let writingLift: Id | undefined;

/**
 * r14-tz (E56): `id` was lifted while its title was being written, and the lift ended the writing. Let go in place it still opens no
 * menu (E26: while writing, holding opens none) – the text is taken over, nothing more. Forgotten once the drag is over (asked a
 * task later: the drag's flag stands only after the lift's own effects).
 */
export function noteWritingLift(id: Id): void {
  writingLift = id;
  setTimeout(() => {
    whenNoDrag(() => {
      if (writingLift === id) writingLift = undefined;
    });
  }, 0);
}

interface ColumnEditState {
  editingId?: Id;
  start(id: Id): void;
  stop(): void;
}

/** Spaltenname direkt im Kopf bearbeiten (Doppelklick, Doppeltipp oder Spalten-Menü „Umbenennen“). */
export const useColumnEdit = create<ColumnEditState>((set) => ({
  editingId: undefined,
  start: (id) => set({ editingId: id }),
  stop: () => set({ editingId: undefined }),
}));

interface HandlesOnlyState {
  id?: Id;
  set(id?: Id): void;
}

/**
 * Touch im Kalender: der erste Tipp auf einen Zeit-Block wählt nur aus und zeigt die Griffe zum Ändern der Dauer – die Details
 * (Overlay, Leiste) öffnen erst mit dem zweiten Tipp. Sonst läge das Overlay am iPad schon über den Griffen (Audit KAL-04).
 */
export const useHandlesOnly = create<HandlesOnlyState>((set) => ({
  id: undefined,
  set: (id) => set({ id }),
}));

interface ColumnsEditorState {
  active: boolean;
  /** Spalte, deren Namensfeld nach dem Anlegen sofort den Fokus bekommt (und beim Fokussieren zurückgesetzt wird). */
  focusId?: Id;
  setActive(active: boolean): void;
  toggle(): void;
  focus(id?: Id): void;
}

/**
 * Spalten-Bearbeitungsmodus (Design-Runde 10; seit r12s/p06 der Knopf „Bearbeiten“ ganz rechts im Reiter der Kopfzeile): die
 * Spaltenköpfe sind dann Eingabefelder, und zwischen den Köpfen stehen schmale „+“-Felder zum Einfügen. Verlassen: „Fertig“,
 * Esc, Klick außerhalb der Köpfe, Ansichtswechsel.
 */
export const useColumnsEditor = create<ColumnsEditorState>((set) => ({
  active: false,
  focusId: undefined,
  setActive: (active) => set(active ? { active } : { active: false, focusId: undefined }),
  toggle: () => set((s) => (s.active ? { active: false, focusId: undefined } : { active: true })),
  focus: (id) => set({ focusId: id }),
}));

/**
 * A popup of a column in the edit mode (r12s/p12): the palette of the colour dot or the confirmation of the X; r12s/p13 the
 * compartments of the column (`slots`, opened by a cell's „Fächer“ field); r13-fk1 (FK1-E2) its categories (`labels`) – each part
 * its own window, opened by its half of the row under the heads.
 */
interface ColumnPopoverRequest {
  kind: 'color' | 'remove' | 'slots' | 'labels';
  columnId: Id;
  /** The trigger's rectangle in the window: the popup stands below it (core/layout/menuPlacement). */
  anchor: AnchorRect;
  /** Web: the trigger, which gets the focus back when the popup closes. */
  returnTo: HTMLElement | null;
}

interface ColumnPopoverState {
  request?: ColumnPopoverRequest;
  show(request: ColumnPopoverRequest): void;
  hide(): void;
}

/** At most one popup at a time; it closes with the edit mode (ColumnHeader). */
export const useColumnPopover = create<ColumnPopoverState>((set) => ({
  request: undefined,
  show: (request) => set({ request }),
  hide: () => set({ request: undefined }),
}));

/**
 * r14-mw (E25, Auftrag runde14-1.0.2-teil-c Paket MW): the sheet „Verschieben nach“ – which item it moves, where it opens from (the
 * element under, over or beside which it stands: E24) and, in the web, where the focus goes back when it closes (what opened the
 * menu: the card, the block, the chip, the pinboard card's „⋯“).
 */
export interface MoveSheetRequest {
  itemId: Id;
  anchor?: MoveSheetAnchor;
  returnTo?: HTMLElement | null;
}

interface MoveSheetState {
  request?: MoveSheetRequest;
  open(request: MoveSheetRequest): void;
  close(): void;
}

export const useMoveSheet = create<MoveSheetState>((set) => ({
  request: undefined,
  open: (request) => set({ request }),
  close: () => set({ request: undefined }),
}));

interface MoveWeekAskState {
  /** The item the dialog „Andere …“ (Verschieben nach … › Woche) moves; undefined = closed. */
  itemId?: Id;
  /** r13-u12: the chosen cards the bar moves together (`itemId` is the last chosen); absent = the item alone. */
  ids?: readonly Id[];
  /** r13-g28 (web): where the focus goes when the dialog closes – what opened the menu (the card, the details' week, the bar's button). */
  returnTo?: HTMLElement | null;
  open(itemId: Id, ids?: readonly Id[], returnTo?: HTMLElement | null): void;
  close(): void;
}

/**
 * The dialog behind „Verschieben nach … › Woche › Andere …“ (r12c/p18, ItemDialogs; since r13-g28 the date picker in week mode).
 */
export const useMoveWeekAsk = create<MoveWeekAskState>((set) => ({
  itemId: undefined,
  open: (itemId, ids, returnTo) => set({ itemId, ids, returnTo }),
  close: () => set({ itemId: undefined, ids: undefined, returnTo: undefined }),
}));

interface RangeRemoveAskState {
  /** The time range to delete and how many items lie in it; undefined = closed. `onDone` runs after the deletion (not on cancel). */
  ask?: { rangeId: Id; count: number; onDone?: () => void };
  open(rangeId: Id, count: number, onDone?: () => void): void;
  close(): void;
}

/** The question before a time range with items is deleted (r12c/p18, V068: it names the number of items that fall back to their day). */
export const useRangeRemoveAsk = create<RangeRemoveAskState>((set) => ({
  ask: undefined,
  open: (rangeId, count, onDone) => set({ ask: { rangeId, count, onDone } }),
  close: () => set({ ask: undefined }),
}));

interface ItemDeleteAskState {
  /**
   * The item whose deletion the details' bin asks about (r12fs/fs8 Anf. 2, Robin N056 point 11), the bin's rectangle in the
   * window (the question stands right-aligned below it) and, in the web, the bin itself (the focus goes back to it on „Abbrechen“).
   * undefined = closed. `owner`: the bin that asked (its useId) – the question goes with it (closeOf).
   * r13-u4 (U-E9): Entf and Rücktaste ask the same question at the card or block (`byKey`: a second Entf confirms); `choices`
   * are the question's choice rows (Los W, U12), none today.
   */
  ask?: { itemId: Id; anchor?: AnchorRect; returnTo: HTMLElement | null; owner?: string; byKey?: boolean; choices?: readonly DeleteChoice[]; many?: readonly Id[] };
  /**
   * r13-u12 (`many`): the chosen cards of the multiple choice – „3 Elemente löschen?“ once for all, a routine's week item for its
   * week only, never the three ways (`itemId` is the last chosen).
   */
  open(itemId: Id, anchor: AnchorRect | undefined, returnTo: HTMLElement | null, owner?: string, more?: { byKey?: boolean; choices?: readonly DeleteChoice[]; many?: readonly Id[] }): void;
  close(): void;
  /**
   * Closes the question only if `owner` asked it (FS8-DETAILS-LEISTE-B1): a bin that leaves – the phone route going back, the
   * details closing – takes its question along, a question another bin asked stays.
   */
  closeOf(owner: string): void;
}

/** A choice row of the delete question (ConfirmDialog's ConfirmChoice). */
export interface DeleteChoice {
  key: string;
  label: string;
  hint?: string;
}

/**
 * The question „„<Titel>“ löschen?“ (ItemDialogs, ConfirmDialog; G7): Entf and Rücktaste on a card or block (r13-u4, U-E9,
 * askItemDeleteByKey), the bin and the menu at a week item of a series; the bin of a single item, the menu's „Löschen“ and the
 * delete zone never ask (r14-ru, E30).
 */
export const useItemDeleteAsk = create<ItemDeleteAskState>((set, get) => ({
  ask: undefined,
  open: (itemId, anchor, returnTo, owner, more) => set({ ask: { itemId, anchor, returnTo, owner, ...more } }),
  close: () => set({ ask: undefined }),
  closeOf: (owner) => {
    if (get().ask?.owner === owner) set({ ask: undefined });
  },
}));

/**
 * Entf or Rücktaste on a card, a block or the calendar's detail card (r13-u4, U-E9): the bin's question at that element – `el`
 * anchors it (right-aligned below, above where there is no room) and gets the focus back on „Abbrechen“ unless `returnTo` names
 * another one (the open title field); a second Entf confirms. Web only (the keys); `el` null: in the middle of the window.
 */
export function askItemDeleteByKey(itemId: Id, el: HTMLElement | null, returnTo?: HTMLElement | null): void {
  const r = el?.getBoundingClientRect?.();
  const anchor = r ? { x: r.left, y: r.top, width: r.width, height: r.height } : undefined;
  useItemDeleteAsk.getState().open(itemId, anchor, returnTo === undefined ? el : returnTo, undefined, { byKey: true });
}

interface TimeFieldRequestState {
  /** Item whose „Von“ field in the details takes the focus once it stands („Uhrzeit …“ of the detail card's time chip); undefined = none. */
  itemId?: Id;
  request(itemId: Id): void;
  clear(itemId: Id): void;
}

/** One-shot request „open the time field“ (r12c/p18): the details answer it as soon as the item has a clock time and the field stands. */
export const useTimeFieldRequest = create<TimeFieldRequestState>((set, get) => ({
  itemId: undefined,
  request: (itemId) => set({ itemId }),
  clear: (itemId) => {
    if (get().itemId === itemId) set({ itemId: undefined });
  },
}));

/** r13-kd7: the same one-shot request for the details' own duration field (the card's „Dauer › Eigene …“, DurationChips). */
export const useDurationFieldRequest = create<TimeFieldRequestState>((set, get) => ({
  itemId: undefined,
  request: (itemId) => set({ itemId }),
  clear: (itemId) => {
    if (get().itemId === itemId) set({ itemId: undefined });
  },
}));

/**
 * r14-kf (E32): the same one-shot request for the field of „+ Kategorie“ in the details (the menus' „Neue Kategorie …“, LabelChips
 * `answer`): it opens with the focus once the details stand – at 12 categories the details show the shut chip with its hint instead.
 */
export const useLabelFieldRequest = create<TimeFieldRequestState>((set, get) => ({
  itemId: undefined,
  request: (itemId) => set({ itemId }),
  clear: (itemId) => {
    if (get().itemId === itemId) set({ itemId: undefined });
  },
}));
