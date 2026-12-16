// Tipp auf ein Kasterl. r12s/p10 (N024, E-06 A): ONE tap selects, opens the details (in the same commit, r12s/p08) and starts
// the title edit in the card with the caret at the end –
//. Before (Design-Runde 10, Runde 11 D4/D12), the first tap
// only selected and a second tap within 350 ms edited the title. The double click stays as the „PC-Variante“: the second click
// on the text marks the word at the click (or puts the caret there) – where the card still lies under the pointer, the browser
// does that in the field itself; where the board glided away with the opening panel (in-flow, 1440 px), the second tap belongs to
// the first card all the same (tapSequence, secondTapGuard.web.ts) and the word comes from the offset the FIRST click hit.
// The overlay (768–1327 px) would lie over a card at its edge – since r13-g5 (N083/V408, G5-E4) on the right, before in the
// first column: such a card is edited in the details' title instead (core/layout/titleEdit). Below 768 px the details are a route: the tap opens it, nothing is edited (the keyboard would cover the
// page on every open).
// r13-u12 (U-E14): a Strg/Cmd- or Umschalt-click, and every tap in the touch mode „Auswählen“, chooses instead (chooseByTap).
// r14-et (N310, answer A; N111): at the touch from 768 px the first
// tap writes as the mouse's click does, in the board as in the calendar (blockTap.ts). Between r14-al1 and r14-et (E40 (2)) it only
// chose there and a second tap wrote – overtaken by N310.
// Läuft gerade eine Bearbeitung (Spaltenname, Spalten-Bearbeitungsmodus), beendet ein Tipp nur sie (D6). A running TITLE edit is
// saved and the tap acts at once – on a card, a checkbox, „+ Element“ and on the board's free space, which closes the details as
// it always did (D11) – r12s/p10: with one-tap editing almost every press ends an edit (
// N024). Only the calendar keeps (a click there creates).

import { Dimensions, Platform } from 'react-native';

import type { Id } from '@/core/domain/types';
import { inspectorPlacement, selectionPlacement } from '@/core/layout/breakpoints';
import { type CardSpan, overlaySpan, titleEditPlace, wordRangeAt } from '@/core/layout/titleEdit';
import { TextInput } from '@/ui/common/AppText';
import { caretAt } from '@/ui/common/clickToWrite';
import { DOUBLE_TAP_MS, peekSecondTap, registerTap, takeSecondTap } from '@/ui/common/tapSequence';
import { keepItemFocus } from '@/ui/common/useKeyboardShortcuts';
import { chooseAtPress } from '@/ui/drag/modifierKeys';
import { useAppStore } from '@/ui/state/appStore';
import { useBoardSelection } from '@/ui/state/boardSelection';
import { panelWidthNow } from '@/ui/inspector/useSidePanel';
import { hasFinePointer } from '@/ui/state/density';
import { type DismissKind, noteRootTouchStart, takeDismissKind, useTitleEdit } from '@/ui/state/itemUi';
import { claimTitle, takeOrphanTitle, titleDraftOf, titleSessionOf, useTitleSession } from '@/ui/state/titleSession';
import { selectionEdgeNow } from '@/ui/state/panelSidePref';

import { clearArea } from './addFieldReveal';
import { selectInlineTitle, selectInNextTitle } from './InlineTitle';

/** The second tap is judged by its event time (secondTapGuard.web.ts); its handling may come this much later. */
const FIRST_TAP_GRACE_MS = 400;

/** Details als Vollbild-Route (unter 768 px, r12s/p10; vorher 1024; r14-fo E11: auch unter 500 px Höhe): ein Tipp öffnet sie sofort. */
export function detailsAsRoute(): boolean {
  const win = Dimensions.get('window');
  return inspectorPlacement(win.width, win.height) === 'route';
}

/** Fokus des offenen Textfelds abgeben – dessen onBlur speichert und beendet die Bearbeitung. */
function blurFocusedInput(): void {
  if (Platform.OS === 'web') {
    (globalThis.document?.activeElement as HTMLElement | null)?.blur?.();
    return;
  }
  const input = TextInput.State.currentlyFocusedInput();
  if (input) TextInput.State.blurTextInput(input);
}

/**
 * r14-gl2 (requirement 4, Robin's text loss at the touch): a field that still holds the focus when a tap opens the title of `id` –
 * the details' title, whose blur comes only after the touch's tap – gives it up first: its save runs before the tapped title opens
 * (that field took the title from before the save, wrote it back later and the details' words were lost). And a title edit that
 * begins without a focused field holds its first keys until its field comes (GL9, holdTypedKeys). Never the running title of `id`
 * itself (a tap on its card's border keeps its caret); in the web only a field, not a focused card or button. r14-gl4 (G-E9): when
 * that field writes the title of `id` too (the details' title, the calendar's card head), the tap moves the caret – the item's title
 * session moves to the item first, so the field's blur saves nothing (one session, one undo entry).
 */
export function blurFieldBeforeTitle(id: Id): void {
  if (useTitleEdit.getState().editingId === id) return;
  // also from the item itself: a blur of its field that waits (leaveTitle) does not take the session this tap goes on with
  if (titleSessionOf(id)) claimTitle(id, 'item');
  if (Platform.OS === 'web') {
    const el = globalThis.document?.activeElement as HTMLElement | null;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) el.blur();
    return;
  }
  blurFocusedInput();
}

/**
 * Which edit this tap ends (undefined: none): one that has marked it already as „Tipp daneben“ (Maus: der Fokuswechsel beim
 * mousedown kommt vor dem Tipp), or a title edit that still runs (Touch: der Tipp endet beim pointerup vor den
 * Kompatibilitäts-Ereignissen) – dann gibt er ihren Fokus ab, and its field saves.
 */
export function endEditForTap(): DismissKind | undefined {
  const kind = takeDismissKind();
  if (kind !== undefined) return kind;
  if (!useTitleEdit.getState().editingId) return undefined;
  // erst beenden, dann den Fokus abgeben: so gilt der Blur als gewolltes Ende, nicht als Rest der öffnenden Geste
  useTitleEdit.getState().stop();
  blurFocusedInput();
  takeDismissKind(); // der Blur eben markiert ebenfalls – er gehört zu diesem Tipp
  return 'title';
}

/**
 * true, wenn dieser Tipp nur eine Bearbeitung beendet (dann nichts auswählen, nichts anlegen – D6). `acts` (r12s/p10): the tap
 * acts at its target after ending a TITLE edit (a card, a checkbox, „+ Element“) – that edit is saved and false comes back; only
 * the end of a column edit or of the column edit mode still swallows it.
 */
export function consumeDismissTap(acts = false): boolean {
  const kind = endEditForTap();
  return kind !== undefined && (!acts || kind === 'other');
}

/**
 * The props of the app's root view (src/app/_layout.tsx; r14-gf5 requirement 6): natively every touch start passes the root first
 * (capture phase) – the mark „Tipp daneben“ of an earlier press lapses there (itemUi noteRootTouchStart), as the web's next
 * pointerdown resets it. Here, not in the route file, so that a rendered test wires the same props (anlegenTouch.test.tsx).
 * r14-gl4 (R14-GL4-B1): a title session no field writes any more is taken there too (titleSession takeOrphanTitle).
 */
function onRootTouchStart(): void {
  noteRootTouchStart();
  takeOrphanTitle();
}
export const ROOT_TOUCH_PROPS = (Platform.OS === 'web' ? {} : { onTouchStartCapture: onRootTouchStart }) as object;

/**
 * Character offset of the card title under the window point (x, y) – web only, read at the FIRST tap before anything moves (the
 * card's title is still plain text then). undefined when the point is not on this card's title text.
 */
function titleOffsetAt(id: Id, x: number, y: number): number | undefined {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return undefined;
  const el = document.elementFromPoint(x, y)?.closest?.('[data-cardtitle]');
  if (!el || el.closest('[data-itemid]')?.getAttribute('data-itemid') !== id) return undefined;
  // r14-kt: in the plain title – a hyphenated one counts its soft hyphens nowhere
  return caretAt(el, x, y);
}

/**
 * Offset the first tap hit in its card's title (for the word a double click marks), with the card it belongs to and when – only a
 * second tap within the double-tap window uses it (the same item also has a block in the calendar, double-tapped later there).
 */
let firstTapOffset: { id: Id; offset: number | undefined; at: number } | undefined;

/**
 * Starts the title edit a tap on `id` asks for: in the card (caret at the end), in the details' title when the overlay will cover
 * the card (`card` = its left and right edge in the window; the overlay's side as the device chose it at this moment – r13-g5
 * G5-E4, r13-kl1: the board's default is the left), or nothing below 768 px (route).
 */
function startTapEdit(id: Id, card: CardSpan | undefined): void {
  const { width: windowWidth, height: windowHeight } = Dimensions.get('window');
  // r14-sl1 (E19): the board's details stand beside it from 768 px on – the card writes its own title (the overlay's span stays for
  // the rule's sake: selectionPlacement never says 'overlay' for the board)
  const overlay = overlaySpan(selectionEdgeNow('board'), windowWidth, panelWidthNow('board'));
  const place = titleEditPlace(selectionPlacement('board', windowWidth, windowHeight), card, overlay);
  const edit = useTitleEdit.getState();
  if (place === 'panel') edit.startInPanel(id);
  // already editing this card (a tap on its border while the field is open): the field keeps its caret
  else if (place === 'card' && edit.editingId !== id) edit.start(id);
}

/**
 * A choosing tap (r13-u12, U12 requirements 1 and 2): Strg/Cmd- or Umschalt-click with the mouse, every tap in the mode „Auswählen“
 * – the card goes into the choice or out of it. The first such click takes the card chosen alone so far along (its details close:
 * they show one item only, requirement 3); a running title edit is saved first, the end of the column edit mode only ends that (D6).
 * Any other tap lets the choice go – a plain click chooses one again. true = the tap was a choosing one.
 */
export function chooseByTap(id: Id): boolean {
  const sel = useBoardSelection.getState();
  if (!sel.mode && !(hasFinePointer() && chooseAtPress())) {
    sel.clear();
    return false;
  }
  if (consumeDismissTap(true)) return true;
  const s = useAppStore.getState();
  const single = s.selectedItemId;
  sel.toggle(id, single !== undefined && s.items[single] ? single : undefined);
  if (single !== undefined) s.selectSynced(undefined);
  return true;
}

/**
 * Ein erkannter Tipp (Loslassen ohne Bewegung, Dauer egal – D4) auf das Kasterl `id` an Fensterposition (x, y); `card` sind die
 * linke und die rechte Kante des Kasterls im Fenster (r13-g5). r12s/p10: selects and starts the title edit in one go.
 * r14-gl4 (G-E9 requirement 3): while the details' title writes the item, the tap moves the caret into the card, where it hit the
 * card's text (web: the character under the pointer; natively `textAt`, caretAtTextPoint on the card's lines) – else at the end.
 */
export function handleCardTap(id: Id, x: number, y: number, onSelect: (id: Id) => void, card?: CardSpan, textAt?: () => number | undefined): void {
  // a tap on a card lets the chosen area go (r14-al1, E47 „Ein Tipp … auf ein Element … hebt die Wahl auf“; r13-u0 at the touch)
  clearArea();
  if (chooseByTap(id)) return;
  const route = detailsAsRoute();
  // the second tap of a double tap whose first tap opened a title edit that still runs (touch, native: no blur came first, the
  // board may have moved a neighbour under the finger): it continues that edit – ending it first would leave a dead field
  const continued = route ? undefined : peekSecondTap(x, y);
  if (continued !== undefined && useTitleEdit.getState().editingId === continued) {
    takeSecondTap(x, y);
    takeDismissKind();
    editFirstTapped(continued);
    return;
  }
  if (consumeDismissTap(true)) return;
  if (route) {
    onSelect(id);
    return;
  }
  const tap = registerTap(id, x, y);
  if (tap.double) {
    // the first tap selected it and opened its title; the second marks the word at the first tap's place (the PC variant)
    editFirstTapped(tap.id);
    return;
  }
  firstTapOffset = { id, offset: titleOffsetAt(id, x, y), at: Date.now() };
  const moving = titleSessionOf(tap.id) !== undefined && useTitleEdit.getState().editingId !== tap.id;
  const at = moving ? (firstTapOffset.offset ?? textAt?.()) : undefined;
  blurFieldBeforeTitle(tap.id);
  onSelect(tap.id);
  startTapEdit(tap.id, card);
  // the caret where the tap hit the draft the card shows (U-E8: writing on), for the card's field that mounts now
  const text = titleDraftOf(tap.id);
  if (at !== undefined && text !== undefined && useTitleEdit.getState().editingId === tap.id) selectInNextTitle(tap.id, Math.min(at, text.length), Math.min(at, text.length));
}

/**
 * The second tap of a double tap on `id`'s card – on the card itself, on free space or anywhere the board glided under the
 * pointer (secondTapGuard.web.ts, WeekRow, the native shield in the details): the title edit runs (or starts) in the card, and
 * on its text the word the first tap hit is marked, or the caret stands there (N024
 *). `whole` (r13-u4, R13-U4-B2): the third press of a triple tap – the whole title is marked
 * (U-E8). Returns false when the item is gone.
 */
export function editFirstTapped(id: Id, whole = false): boolean {
  const item = useAppStore.getState().items[id];
  if (!item) return false;
  const edit = useTitleEdit.getState();
  // the overlay lies over this card: its edit runs in the details – the double tap changes nothing there
  if (edit.panelId === id && edit.editingId !== id) return true;
  // a double click means writing (U-E8, BM-01): the word it marks, or the caret it sets, belongs to the text from now on
  if (edit.editingId !== id) edit.start(id, false, true);
  else edit.write(id);
  if (whole) {
    firstTapOffset = undefined;
    // what the field shows (the live draft while it is open), else the stored title
    const draft = useTitleSession.getState();
    selectInlineTitle(id, 0, draft.id === id ? draft.text.length : item.title.length);
    return true;
  }
  const offset = firstTapOffset?.id === id && Date.now() - firstTapOffset.at < DOUBLE_TAP_MS + FIRST_TAP_GRACE_MS ? firstTapOffset.offset : undefined;
  firstTapOffset = undefined;
  if (offset !== undefined) {
    const range = wordRangeAt(item.title, offset);
    selectInlineTitle(id, range.start, range.end);
  }
  return true;
}

/**
 * A tap on free space of the board (cell background): the second tap of a double tap whose first tap opened the details and let
 * the board glide away under the pointer (r12s/p08). Returns true when it belonged to the first-tapped card – the free tap then
 * neither clears the selection nor ends anything.
 */
export function freeTapCompletesDoubleTap(x: number, y: number): boolean {
  if (detailsAsRoute()) return false;
  const first = takeSecondTap(x, y);
  if (!first || !editFirstTapped(first)) return false;
  // a blur that this press caused belongs to it (the edit runs again)
  takeDismissKind();
  return true;
}

/**
 * Press on the checkbox of a card, block or chip (r12s/p04): toggles done with an undo toast, selects nothing and counts no
 * double tap – a running title edit ends (saving it) and the press toggles all the same (r12s/p10: every tap on a card starts an
 * edit, its own checkbox must not need a second press); leaving the column edit mode still only ends that (D6). From the keyboard
 * (Space, Enter) the focus stays in the board when „Erledigte ausblenden“ takes the card away: to the neighbour, as with the D
 * key (P04-B4).
 */
export function toggleDoneFromView(id: Id): void {
  if (consumeDismissTap(true)) return;
  const restoreFocus = keepItemFocus(id);
  void useAppStore.getState().toggleItemDone(id);
  restoreFocus();
}

/** r13-u8 (U8 requirement 2): the arrow of a project card – into the next stage, as the checkbox's press (the same guards). */
export function advanceStageFromView(id: Id): void {
  if (consumeDismissTap(true)) return;
  const restoreFocus = keepItemFocus(id);
  void useAppStore.getState().advanceStage(id);
  restoreFocus();
}

/**
 * Gehoben und ohne Bewegung losgelassen (langer Tipp, D4): wählt aus und bearbeitet wie ein Tipp, ohne Doppeltipp-Zählung;
 * `card` = linke und rechte Kante des Kasterls im Fenster beim Heben (r13-g5). Seit r14-gf3 nur mit der Maus – am Touch ist
 * Loslassen ohne Ziel nach dem Heben ein Abbruch (E1, N215-3; core/physics/liftRelease).
 */
export function handleLongTap(id: Id, onSelect: (id: Id) => void, card?: CardSpan): void {
  // R13-GK2-B2 (a): the card whose title is open in it keeps that edit – the second press of a double click with a little jitter
  // beside the text (the mouse lifts from 4 px, the release without travel is a long tap; r13-gk1 left the field only as tall as
  // its lines, so the card's middle lies beside it) ended the edit and opened it again in the same commit: a field without focus.
  // As a tap on the card's border while its field is open (startTapEdit): the field keeps its caret.
  const edit = useTitleEdit.getState();
  if (edit.editingId === id && edit.panelId !== id && !detailsAsRoute()) {
    takeDismissKind();
    return;
  }
  if (consumeDismissTap(true)) return;
  onSelect(id);
  if (!detailsAsRoute()) startTapEdit(id, card);
}
