// Titel direkt im Kasterl bearbeiten (Design-Runde 7; r12s/p10: a single tap on the card opens it, caret at the end – N024):
// dieselbe Schrift, Größe, Zeilenhöhe und Farbe wie der Titel, kein Rahmen, keine Fläche – nur der Cursor zeigt, dass bearbeitet
// wird. Enter oder Wegklicken speichert (eine Store-Aktion mit Undo), Esc verwirft die Eingabe und beendet die Bearbeitung (die
// Auswahl bleibt); ein leerer Titel bleibt beim alten. Zeilenumbrüche gibt es nicht. Every keystroke is the draft of the item's
// title session (r14-gl4, ui/state/titleSession, N024): the details' title and the
// calendar's card show it live; a move of the caret to another place of the item saves nothing, Enter or a press elsewhere does.
// Eben angelegt (Runde 11 D6, useTitleEdit.freshId): „Neues Element“ ist vollständig markiert, Tippen ersetzt es. r12s/p10 (
// N044): an unchanged new item stays as „Neues Element“ – nothing is discarded any more (before: the store took it away again).
// Wegklicken speichert; the blur marks the press ('title', markDismissPress) – on the board a press on a card, a checkbox, „+ Element“
// or free space acts at once all the same (cardTap.consumeDismissTap/endEditForTap), in the calendar a click into the void only ends
// the edit (D6).
// Ein Fokusverlust in den ersten Augenblicken nach dem Öffnen holt den Fokus zurück, statt die Bearbeitung zu beenden – the
// compatibility mousedown after the opening touch tap focuses the card itself; a focus that moves anywhere else (the details'
// title or checkbox, another card's title) is no such rest and ends the edit.
// Reiter bleiben montiert (Runde 11): Wochenboard und Kalender zeigen dasselbe Element, die Bearbeitung (useTitleEdit) gilt
// app-weit. Ein Feld öffnet nur in der Szene, die die Bearbeitung festhält – das erste Feld nach dem Start hält seine Szene fest
// (claimScene); in jeder anderen, auch der erst mitten in der Bearbeitung montierten (lazy, erster Besuch), steht nur der Titel.
// Geschrieben wird, was in DIESEM Feld getippt wurde (Vergleich mit dem Titel beim Öffnen, nicht mit dem aktuellen) – auch dann,
// wenn ein anderes Feld die Bearbeitung übernommen hat. Verwerfen und beenden darf nur das Feld, das die Bearbeitung hat: ein
// zweites Feld für dasselbe Element schrieb beim Abbau sonst seinen veralteten Stand („Neues Element“) über den getippten Titel.
// r13-u4 (U-E8, U-E9; rules in core/layout/titlePress): the open title is first only „selected“ – every pull drags the card, also
// over the text, and Entf or Rücktaste ask for the deletion (the question at the card; the field stays open behind it and gets the
// focus back on „Abbrechen“). It „writes“ once a character is typed or pasted, an arrow, Pos1/Ende or Umschalt key is pressed, a
// double or triple click (whole title) or a further click without movement hits the text, or the item is new (fresh); then a
// press exactly on the text belongs to the text: the field publishes its line rectangles (`zone`, the same wrap as the height)
// for the card's pan, which gives up in onTouchesDown, and the mouse shows the text cursor there, the hand beside it. userSelect
// and the touch callout are set on the field itself, never through a key (L-36).
// r13-k1 (N093, K-E1): the field wraps and shows the whole title, never a
// scroll field. In a card it fills the title area, which the board lays out with the draft's lines (Board, core/layout/titleDraft:
// the same wrap as at rest, so nothing jumps at the save; natively the field reports its own lines, `onContentLines`); in a
// calendar block it grows by itself (`grow`) as an overlay over the block (DayColumn). A pasted line break becomes a space and at
// most TITLE_MAX_CHARS characters stay (titleEdit) – before, the breaks were removed and the words stuck together; the caret
// stays where the paste put it.
// r13-gk1 (N187 R9, SPEZ §8.1): a textarea scrolls in the browser by itself (overflow auto, react-native-web sets none) – one px too
// little and Windows' Chrome drew a 15-px bar, at a title's height only its two arrows (N187-5.png). The field never scrolls:
// on the web overflow hidden without a bar (NO_SCROLL), natively scrollEnabled false; in a card its height is the board's line
// count × line height (`lines`, flexShrink 0) instead of the rest of the body – a taller neighbour (the meta line with the time
// in mono was 17 px instead of 16) can no longer take a px from it.

import { use, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type GestureResponderEvent, Platform, StyleSheet, type TextLayoutEvent, type TextStyle, View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

import { shownDone } from '@/core/domain/doneFilter';
import type { Id, Item } from '@/core/domain/types';
import { stripSoftHyphens } from '@/core/layout/hyphenation';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { textWidth } from '@/core/layout/textWidth';
import { normalizeTitle } from '@/core/layout/titleDraft';
import { besideTextRects, caretAtLineEnd, caretAtPoint, drawnLineHeight, onTitleText, textKeepsPress, titleKeyAction, type TitleRect, type TitleZone } from '@/core/layout/titlePress';
import { registerTransientLayer } from '@/ui/app/transientLayers';
import type { ViewKey } from '@/ui/app/views';
import { ViewKeyContext } from '@/ui/app/viewScene';
import { PlainText, Text, TextInput } from '@/ui/common/AppText';
import { shownText, titleCaretLines, type TitleFace, titleLineWidths } from '@/ui/common/measureText';
import { NO_OUTLINE } from '@/ui/common/platformProps';
import { watchPressedPointers } from '@/ui/common/pressedPointers';
import { typedStrike } from '@/ui/common/struckText';
import { TITLE_FIELD_MAX_LENGTH, takeTitleInput } from '@/ui/common/titleFieldInput';
import { useTitleLayer } from '@/ui/common/titleLayer';
import { visibleItemElement } from '@/ui/common/useKeyboardShortcuts';
import { DOUBLE_TAP_MS } from '@/ui/common/tapSequence';
import { TITLE_SELECTION } from '@/ui/inspector/TitleField';
import { useAppStore } from '@/ui/state/appStore';
import { askItemDeleteByKey, markDismissPress, noteWritingLift, takeTitleHandOver, titleFieldHere, useItemDeleteAsk, useTitleEdit } from '@/ui/state/itemUi';
import { cancelTitleSession, claimTitle, commitTitleSession, followTitle, leaveTitle, registerTitleWriter, saveTitleNow, titleDraftOf, titleMovedOn, type TitlePlace, typeTitle, useTitleSession } from '@/ui/state/titleSession';
import { FONT, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

export interface InlineTitleProps {
  item: Item;
  theme: Theme;
  lineHeight: number;
  onDone: () => void;
  /** Schriftgröße (Standard: Kasterl-Titel); der Kalender-Block nutzt die kleinere Chip-Größe. */
  fontSize?: number;
  /** Eigener Stil, z. B. feste Höhe im Kalender-Block. */
  style?: object;
  /** Where the host's gestures read the drawn title lines while it writes (r13-u4, U-E8); none: every press is the host's. */
  zone?: TitleZoneTarget;
  /**
   * r13-k1: the field grows with its lines by itself (the calendar block's overlay, K-E1) – on the web by its content (CSS
   * field-sizing, else its scroll height), natively without a fixed height. Without it the field fills its host's title area.
   */
  grow?: boolean;
  /**
   * r13-k1, natively: the lines the field itself wraps its text `title` into (onContentSizeChange) – the host corrects the
   * layout's count with them (measureText reportMeasuredLines) and returns whether that changed it; then the draft goes out once
   * more, so the board counts the measured lines. The web counts with the browser's wrap already (measureText.web.ts).
   */
  onContentLines?: (title: string, lines: number) => boolean;
  /**
   * r13-gk1 (SPEZ §8.1 c): in a card the field's lines as the board laid the card out (Board: the draft's lines, plain) – the field
   * is exactly that tall. 0 or left out (before the board's first layout, outside a board): it fills the host's title area.
   */
  lines?: number;
  /**
   * r14-tz (E56): the element was lifted while this title was open. The writing ends (saved, the keyboard goes), but a field whose
   * press lifted the element stays mounted until the drag is over and the pointer let go (Esc ends a drag before the release,
   * R14-TZ-B1) – it holds the pointer of the drag (web: pointer capture and touch target; a field that left the page under the
   * pointer left the drag hanging or the element dead). The host sets it in the same render as the lift and takes it back then – or
   * at once on `onUnheld`: the press that lifted lay beside the field (web), nothing hangs on it.
   */
  held?: boolean;
  onUnheld?: () => void;
  /**
   * r14-kt (KE2): the title as the element draws it (soft hyphens, break marks) – while nothing is typed it is drawn over the field
   * (ui/common/titleLayer), so the text does not jump when the element is chosen. `face`: where no element says it, the field finds
   * it from its own width in this face; neither: the title as it is. `drawnStyle`: what the element's text adds to the field's style.
   */
  shown?: string;
  face?: TitleFace;
  drawnStyle?: TextStyle;
  /** r14-gl4: the place of the title session this field writes at – the item itself (default) or the calendar's detail card head. */
  place?: TitlePlace;
}

/** A field's box in its parent (layout coordinates). */
export interface FieldBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The card's (or block's) side of „Ziehen oder Text“ (r13-u4): `shared` is read by its pan in onTouchesDown – the title's line
 * rectangles while it writes (r14-tz, E56: at the touch while it is open), null otherwise. In the web the field measures where its
 * text starts in the host's gesture view (the element with data-itemid) and how wide it wraps; `native` gives the same from the
 * host's layout numbers (no DOM there; `field`: the field's measured box in its parent, once it has one).
 */
export interface TitleZoneTarget {
  shared: SharedValue<TitleZone | null>;
  native: (field?: FieldBox) => { left: number; top: number; width: number; height?: number };
  /** r14-tz (E56): the host lifts by holding (native or mobile web) – the open text keeps its presses, beside it lies the rest. */
  touch?: boolean;
  /** r14-tz: the border of the field's parent (the field's box counts from its outer edge, an absolute child from inside it). */
  border?: { left: number; top: number };
  /**
   * Natively the host's rectangle in the window (R13-U4-B3): the question the Rücktaste asks stands at the card or block (U-E9);
   * undefined when it cannot be measured (then in the middle). The web anchors at the host's DOM box (askItemDeleteByKey).
   */
  anchor?: (done: (rect?: AnchorRect) => void) => void;
}

/** The last measured lines (one entry): presses and pointer moves ask again and again for the same text and width. */
let lastLines: { key: string; widths: number[] } | undefined;

/**
 * Widths of the drawn title lines (measureText titleLineWidths, the same wrap as the card's height), remembered for the same input.
 * `drawn` (r14-kt): the title as the element draws it lies over the field – its lines, not the field's.
 */
function lineWidthsOf(text: string, width: number, fontSize: number, drawn: string | null = null): number[] {
  const key = `${fontSize}|${Math.round(width * 100)}|${drawn === null ? 'f' : 'd'}|${drawn ?? text}`;
  if (lastLines?.key !== key) lastLines = { key, widths: titleLineWidths(drawn ?? text, width, fontSize, drawn !== null) };
  return lastLines.widths;
}

/** A press moved less than this (px) is a click (the card's TAP_SLOP_PX). */
const CLICK_SLOP = 10;

/**
 * A done item's title as the card and the calendar block draw it (ink2, struck through): the field keeps that look while it is
 * edited – since every click opens it (r12s/p10), the title of a done card lost its stroke and colour at each selection (P10-B3).
 */
const DONE_TITLE = { textDecorationLine: 'line-through' } as TextStyle;

/** So lange nach dem Öffnen gilt ein Fokusverlust als Rest der öffnenden Geste (Doppelklick), nicht als Wegklicken. */
const OPEN_GUARD_MS = DOUBLE_TAP_MS;

/**
 * Feld je Element, das die Bearbeitung zuletzt übernommen hat (Fokus). Nur dieses Feld beendet beim Abbau die Bearbeitung; ein
 * anderes Feld für dasselbe Element speichert beim Abbau nur seine eigene Eingabe.
 */
const owners = new Map<Id, object>();

/** Mounted fields that can take a selection from outside (the double click's word, r12s/p10), by item. */
const selectors = new Map<Id, (start: number, end: number) => void>();
/** A selection asked for before the item's field mounted (the tap that starts the edit and the word come in one go). */
let pendingSelection: { id: Id; start: number; end: number } | undefined;

/**
 * Selects `start`…`end` (UTF-16 offsets; equal = caret) in the inline title field of `id` – now, or as soon as that field mounts
 * (r12s/p10: the double click on the text marks the word the first click hit, Robin's).
 */
export function selectInlineTitle(id: Id, start: number, end: number): void {
  const apply = selectors.get(id);
  if (apply) {
    pendingSelection = undefined;
    apply(start, end);
  } else pendingSelection = { id, start, end };
}

/**
 * r14-gl4: selects `start`…`end` in the field of `id` that mounts next – the caret moves to another place of the item (the
 * calendar's card head) while the field that wrote so far is still mounted and must not take it.
 */
export function selectInNextTitle(id: Id, start: number, end: number): void {
  const p = { id, start, end };
  pendingSelection = p;
  // no field mounted for it (the field that writes stays, R14-GF6-G1's card head): it never reaches a later field
  setTimeout(() => {
    if (pendingSelection === p) pendingSelection = undefined;
  }, 1000);
}

/** Mounted fields that save what was typed in them without ending the edit (commitInlineTitle), by item. */
const committers = new Map<Id, () => void>();

/**
 * Saves what was typed in the open title field of `id` now (one undo step), the field stays open (R13-U4-B1): the calendar's lift
 * of a block whose title is edited – the ghost shows the new title, and the field keeps the pointer capture until the drag ends.
 */
export function commitInlineTitle(id: Id): void {
  committers.get(id)?.();
}

/** Mounted fields that can give their focus up without ending the edit (releaseInlineTitle), by item. */
const releasers = new Map<Id, () => void>();

/**
 * r14-tz (E56): the calendar's lift of an element whose title is open ends the writing as a tap beside it does – what was typed is
 * saved (one undo step), the field loses its focus (the keyboard goes). It stays mounted until the drop and the release end the
 * edit: it holds the pointer of the drag (R13-U4-B1, R14-TZ-B1).
 */
export function releaseInlineTitle(id: Id): void {
  commitInlineTitle(id);
  releasers.get(id)?.();
}

/**
 * Web: after Enter or Esc the focus goes to the card or block itself (r12s/p10: „die Auswahl bleibt (dann wirken die Tastenkürzel
 * wie Entf aufs Kasterl)“ – Delete, D, H act on the focused card only, Review Runde 7); the field ended already, so the blur this
 * causes finds it finished. Without a preventScroll the board would scroll the card to the top. Also used by the details' title
 * when a tap on a card the overlay covers started the edit there (P10-B1).
 */
export function focusItemElement(id: Id): boolean {
  const el = visibleItemElement(id) as (HTMLElement & { focus(o?: { preventScroll?: boolean }): void }) | null;
  el?.focus({ preventScroll: true });
  return !!el && typeof document !== 'undefined' && document.activeElement === el;
}

/** Web: the element that receives the focus with this blur (null: none, the page). */
function focusTarget(e: unknown): Element | null {
  const related = (e as { nativeEvent?: { relatedTarget?: unknown } }).nativeEvent?.relatedTarget;
  return typeof Element !== 'undefined' && related instanceof Element ? related : null;
}

/**
 * Web: the focus this blur hands on is the rest of the gesture that opened the field – it goes nowhere (the page) or to the card or
 * block of `id` itself (the compatibility mousedown of the opening touch tap focuses the card's wrapper). Any other target – the
 * details' title, a checkbox, a chip, a button – is a deliberate move.
 */
function isOpeningRest(next: Element | null, id: Id): boolean {
  if (!next) return true;
  return next.closest('[data-itemid]')?.getAttribute('data-itemid') === id;
}

/**
 * Titelfeld im Element – nur in der Szene, die die Bearbeitung festhält. Sonst (anderer Reiter, Bearbeitung schon beendet) nur der
 * Titel in derselben Schrift, bis das Element die Bearbeitung abgibt (der Abbau des echten Felds beendet sie im nächsten Takt).
 */
export function InlineTitle(props: InlineTitleProps) {
  // fest je Szene: der Kontext ändert sich nie, ein Reiterwechsel rendert hier nichts
  const scene = use(ViewKeyContext);
  const here = useTitleEdit((st) => titleFieldHere(st, props.item.id, scene));
  // r14-gl4: the title session's draft while it runs (typed at another place of the item)
  const draft = useTitleSession((s) => (!here && s.id === props.item.id ? s.text : undefined));
  // r14-tz: held by a lift the field stays although its edit has ended (props.held)
  if (!here && !props.held) {
    const { item, theme, lineHeight, fontSize = TYPE.cardTitle } = props;
    return (
      <Text numberOfLines={1} style={[{ fontFamily: FONT.uiMedium, fontSize, lineHeight, color: shownDone(item) ? theme.c.ink2 : theme.c.ink }, shownDone(item) ? DONE_TITLE : null]}>
        {draft ?? item.title}
      </Text>
    );
  }
  return <TitleField {...props} scene={scene} />;
}

/** Web: where the field's text starts in the host's gesture view (the data-itemid element) and how wide and tall it is. */
function fieldBox(el: HTMLTextAreaElement): { left: number; top: number; width: number; height: number } | null {
  const host = el.closest('[data-itemid]') as HTMLElement | null;
  if (!host) return null;
  const a = el.getBoundingClientRect();
  const b = host.getBoundingClientRect();
  return { left: a.left - b.left, top: a.top - b.top, width: el.clientWidth, height: el.clientHeight };
}

/**
 * The still surfaces of an open title at the touch (r14-tz, E56): while it writes they lie over the field wherever no text is drawn
 * (core besideTextRects), so a finger there reaches the element and not the text input – holding lifts, and neither the system's
 * text gestures (natively the loupe, in the mobile browser the caret) nor the field's going takes the hold. A tap on one sets the
 * caret natively (the end of that line, as in a text field); in the web the caret stays where it is (r13-u4). r14-gl2 (G-E2, V651):
 * while it is only selected, one surface lies over the whole field (`over`) – holding on the text lifts the element too, and a tap
 * on the text sets the caret there itself and writes (on both platforms). `onTap`: the point in the field's coordinates.
 */
function BesideText({ at, rects, over, onTap }: { at: FieldBox; rects: readonly TitleRect[]; over: boolean; onTap?: (x: number, y: number) => void }) {
  // a tap is a release without movement (Plan §13): a finger that moved (a scroll, a pull that did not lift) sets no caret
  const down = useRef<{ x: number; y: number } | null>(null);
  return rects.map((r) => (
    <View
      key={`${r.x}|${r.y}`}
      aria-hidden
      style={[styles.beside, { left: at.x + r.x, top: at.y + r.y, width: r.width, height: r.height }]}
      {...(Platform.OS === 'web' ? (over ? OVER_MARK : BESIDE_MARK) : null)}
      {...(onTap
        ? {
            onStartShouldSetResponder: () => true,
            onResponderGrant: (e: GestureResponderEvent) => {
              down.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
            },
            onResponderRelease: (e: GestureResponderEvent) => {
              const d = down.current;
              down.current = null;
              if (d && Math.hypot(e.nativeEvent.pageX - d.x, e.nativeEvent.pageY - d.y) >= CLICK_SLOP) return;
              onTap(r.x + e.nativeEvent.locationX, r.y + e.nativeEvent.locationY);
            },
          }
        : null)}
    />
  ));
}

/** Web: `data-besidetext` on the still surfaces – '1' beside the text, 'text' over the whole field of a selected title (tests). */
const BESIDE_MARK = { dataSet: { besidetext: '1' } } as object;
const OVER_MARK = { dataSet: { besidetext: 'text' } } as object;

const sameRects = (a: readonly TitleRect[], b: readonly TitleRect[]) => a.length === b.length && a.every((r, i) => r.x === b[i].x && r.y === b[i].y && r.width === b[i].width && r.height === b[i].height);
const sameBox = (a: FieldBox, b: FieldBox) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

function TitleField({ item, theme, lineHeight, onDone, fontSize = TYPE.cardTitle, style, scene, zone, grow = false, onContentLines, lines = 0, held = false, onUnheld, shown, face, drawnStyle, place = 'item' }: InlineTitleProps & { scene: ViewKey | null }) {
  // r14-gl4: the title session's draft when it runs (typed at another place of the item), else the stored title
  const [text, setText] = useState(() => titleDraftOf(item.id) ?? item.title);
  // r14-gl4: this field's turn in the title session (claimTitle at the mount) – it ends the session only while no other place
  // of the item took the caret since
  const myTurn = useRef(0);
  // r14-kt (KE2): something was typed here (or the system marked text) – the normal field shows, never again the drawn title over it
  const [typed, setTyped] = useState(false);
  // the title drawn over the field, null: the field shows itself (the layer further down)
  const drawnOver = useRef<string | null>(null);
  const textAtRef = useRef<(clientX: number, clientY: number) => boolean>(() => false);
  // r14-tz (E56): at the touch the field's box in its parent and the rectangles beside its text, and natively the lines as drawn
  // (a hidden text of the same face and width reports them – a TextInput does not)
  const [field, setField] = useState<FieldBox | null>(null);
  const [beside, setBeside] = useState<readonly TitleRect[]>([]);
  const drawn = useRef<{ text: string; lines: string[]; widths: number[]; lineHeight: number } | null>(null);
  const textRef = useRef(text);
  // web: where the caret goes back after a cleaned paste (React writes the cleaned value, the browser puts the caret at the end)
  const caretBack = useRef<number | null>(null);
  // r13-u4 (U-E8): „selected“ until the user writes; the store holds it (Card, Calendar and the keys read it too)
  const writing = useTitleEdit((st) => st.writingId === item.id);
  const writingRef = useRef(writing);
  writingRef.current = writing;
  // native: Rücktaste in „selected“ asks – the character it deletes before onChangeText comes back (onKeyPress comes first)
  const revertNext = useRef(false);
  // Titel beim Öffnen: nur eine Abweichung davon ist eine Eingabe in diesem Feld
  const openedTitle = useRef(normalizeTitle(item.title));
  // Kennung dieses Felds in `owners`
  const token = useRef({});
  const ref = useRef<TextInput>(null);
  const finished = useRef(false);
  // r14-tz: the calendar's lift took the focus away (releaseInlineTitle) – that blur ends nothing, the drop does
  const released = useRef(false);
  // r14-tz, web: the latest press of the page began in this field or on a surface beside its text
  const pressInside = useRef(false);
  const mounted = useRef(false);
  // beim Öffnen festgehalten: stop() leert freshId, bevor Blur oder Abbau hier ankommen
  const fresh = useRef(useTitleEdit.getState().freshId === item.id);
  const openedAt = useRef(Date.now());
  // nativ: a word asked for by a double tap before the mount (r12s/p10) starts as the selection (Web: setSelectionRange beim Öffnen)
  const [selection, setSelection] = useState<{ start: number; end: number } | undefined>(() => {
    if (Platform.OS === 'web') return undefined;
    if (pendingSelection?.id === item.id) return { start: pendingSelection.start, end: pendingSelection.end };
    return undefined;
  });
  // r14-gf5 (requirement 4, N215-4
  //): natively frisch angelegt marks the whole title when the field takes the focus (UIKit's selectAll, the pattern of
  // CanvasEdgeChoice) – a selection set before the focus (the controlled `selection`, until 1.0.0) was lost: UIKit put the caret
  // at the end and the first letter was appended to „Neue Aufgabe“. The web keeps select() at the opening. Used up by the first
  // change (a focus that comes back later – „Abbrechen“ of the delete question – keeps what was typed)
  const [selectOnFocus, setSelectOnFocus] = useState(() => Platform.OS !== 'web' && fresh.current && pendingSelection?.id !== item.id);

  // Abbau ohne Blur (Zeile aus dem Fenster gescrollt, Ansicht gewechselt, Tipp daneben am Touch, the card lifted for a drag; im
  // Web gibt React das blur beim Entfernen des Felds nicht weiter): Eingabe speichern und die Bearbeitung beenden – sonst ging sie
  // verloren und der Editor öffnete beim nächsten Montieren wieder. Aufgeschoben, damit das doppelte Montieren im Strict Mode
  // (Entwicklung) nicht schon speichert. Hat ein anderes Feld die Bearbeitung übernommen, wird die eigene Eingabe trotzdem
  // gespeichert – nur beenden darf dann jenes Feld.
  useEffect(() => {
    mounted.current = true;
    // r14-gl4: this place takes the caret – the item's session moves here (nothing saved) or begins; while mounted it writes there
    myTurn.current = claimTitle(item.id, place);
    const unwrite = registerTitleWriter(item.id);
    return () => {
      unwrite();
      mounted.current = false;
      setTimeout(() => {
        if (mounted.current || finished.current) return;
        finished.current = true;
        // R14-FO-G4: a turn of the window handed the edit to the item's page (handTitleToPage) – saved without a toast. r14-gl4: gone
        // because another place of the item took the caret – nothing ends here
        const mine = end('take', takeTitleHandOver(item.id));
        if (mine) useTitleEdit.getState().stopIf(item.id);
      }, 0);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur Montieren/Abbau
  }, []);

  // r14-gf4 (requirement 6, systemanalyse Z-6): a view switch ends the edit and saves what was typed, in the switch's own step
  // (enterView closes the transient layers) – without the mark „Tipp daneben“: natively a tab bar press does not blur the field,
  // and the blur UIKit sends the field of the left view later finds it finished (before, it set the mark, and the first tap in
  // the next view was swallowed); the keyboard closes with it
  useEffect(
    () =>
      registerTransientLayer(() => {
        if (finished.current) return;
        finished.current = true;
        if (end('take')) useTitleEdit.getState().stopIf(item.id);
        ref.current?.blur();
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one closer per field; save reads refs and the store
    [],
  );

  /** Hat dieses Feld die Bearbeitung (zuletzt fokussiert – oder noch keines)? */
  function ownsEdit(): boolean {
    const owner = owners.get(item.id);
    return owner === undefined || owner === token.current;
  }

  useEffect(() => {
    // R14-TZ-B1: a lift may hold this field until its press is let go (Card, the calendar's dropGhost)
    watchPressedPointers();
    // diese Szene zeigt die Bearbeitung: ein Feld für dasselbe Element in einem anderen Reiter öffnet nicht mehr
    useTitleEdit.getState().claimScene(item.id, scene);
    const input = ref.current;
    const el = Platform.OS === 'web' ? (input as unknown as HTMLTextAreaElement | null) : null;
    // r13-k1: a growing field without field-sizing takes its height at once (one row before)
    if (el && grow && drawnOver.current === null) fitToContent(el);
    // web: without scrolling – the card was just tapped and is in view; the browser's scroll-into-view of a focus costs a layout
    // in the opening commit (r12s/p10: the field opens with every tap now)
    if (el) el.focus({ preventScroll: true });
    else input?.focus();
    openedAt.current = Date.now();
    // a selection from outside (the double click's word, r12s/p10): now and whenever it comes while this field is open
    const apply = (start: number, end: number) => {
      if (el) el.setSelectionRange?.(start, end);
      else setSelection({ start, end });
    };
    selectors.set(item.id, apply);
    // the typed title saved without ending (R13-U4-B1): from then on it is the title this field opened with. r14-gl4: the title
    // session saves it (its draft, one undo entry) and runs on; leaving the app saves it the same way (the session's own open draft,
    // r14-gf14 requirement 1, Z-2)
    const commit = () => {
      if (finished.current) return;
      saveTitleNow(item.id);
      openedTitle.current = normalizeTitle(useAppStore.getState().items[item.id]?.title ?? openedTitle.current);
    };
    committers.set(item.id, commit);
    const release = () => {
      released.current = true;
      ref.current?.blur();
    };
    releasers.set(item.id, release);
    const pending = pendingSelection?.id === item.id ? pendingSelection : undefined;
    if (pending) pendingSelection = undefined;
    // a word or caret asked for from outside is the double click's (U-E8: writing)
    if (pending) useTitleEdit.getState().write(item.id);
    if (el) {
      // frisch angelegt: alles markieren (Tippen ersetzt „Neues Element“); sonst Cursor ans Ende – die Bearbeitung beginnt dezent
      if (pending) el.setSelectionRange?.(pending.start, pending.end);
      else if (fresh.current) el.select?.();
      else el.setSelectionRange?.(textRef.current.length, textRef.current.length);
    }
    // web, touch: the tap that opened this field still sends its compatibility mousedown – at the finger, onto this field, after
    // the caret was set (measured at 1024/820 touch: caret at 0 or 1 instead of the end). A mousedown without a pointerdown of its
    // own since the field opened is that rest and is prevented; every later press (a pointerdown first) places the caret as usual
    let ownPress = false;
    const onPointerDown = (e: PointerEvent) => {
      ownPress = true;
      const t = e.target instanceof Element ? e.target : null;
      pressInside.current = !!el && !!t && (t === el || (t.parentElement === el.parentElement && t.hasAttribute('data-besidetext')));
    };
    // r13-u4 (U-E8): the press in the field – on the drawn text or beside it (then it is the card's: the caret stays)
    let press: { id: number; x: number; y: number; onText: boolean; keep: [number, number] | null } | null = null;
    const textAt = (clientX: number, clientY: number): boolean => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const widths = lineWidthsOf(el.value, el.clientWidth, fontSize, drawnOver.current);
      return onTitleText({ left: 0, top: 0, lineHeight, widths, height: el.clientHeight }, clientX - r.left, clientY - r.top);
    };
    textAtRef.current = textAt;
    const onFieldPointerDown = (e: PointerEvent) => {
      if (!el || !e.isPrimary) return;
      const onText = textAt(e.clientX, e.clientY);
      press = { id: e.pointerId, x: e.clientX, y: e.clientY, onText, keep: onText ? null : [el.selectionStart, el.selectionEnd] };
    };
    const onFieldPointerUp = (e: PointerEvent) => {
      if (!el || !press || press.id !== e.pointerId) return;
      const clicked = Math.hypot(e.clientX - press.x, e.clientY - press.y) < CLICK_SLOP;
      // a click without movement exactly on the text (the caret jumps there), or text marked by the press: writing
      if ((clicked && press.onText) || el.selectionStart !== el.selectionEnd) useTitleEdit.getState().write(item.id);
    };
    const onMouseDown = (e: MouseEvent) => {
      if (!ownPress) {
        e.preventDefault();
        return;
      }
      if (!el) return;
      // a triple click marks the whole title (U-E8; the double click marks the word, as the browser does)
      if (e.detail >= 3) {
        e.preventDefault();
        el.setSelectionRange(0, el.value.length);
        useTitleEdit.getState().write(item.id);
        return;
      }
      // beside the text the press is the card's: no caret move, no selection (the card drags from 4 px)
      if (e.detail <= 1 && !textAt(e.clientX, e.clientY)) e.preventDefault();
    };
    // the double click marks the word without the space after it (Chrome under Windows takes the space along) – as the double
    // click on a closed card does (core wordRangeAt)
    const onDblClick = () => {
      if (!el) return;
      const start = el.selectionStart;
      let end = el.selectionEnd;
      while (end > start && /\s/.test(el.value[end - 1])) end -= 1;
      if (end !== el.selectionEnd) el.setSelectionRange(start, end);
      useTitleEdit.getState().write(item.id);
    };
    // touch: a tap beside the text set the caret all the same (the system's tap) – it goes back where it was
    const onClick = () => {
      if (!el || !press || press.onText || !press.keep) return;
      el.setSelectionRange(press.keep[0], press.keep[1]);
    };
    // the keys by state (U-E9): in „selected“ Entf and Rücktaste ask, a held key acts once; arrows, Pos1/Ende, Umschalt write
    const onKeyDown = (e: KeyboardEvent) => {
      if (!el) return;
      const act = titleKeyAction(writingRef.current ? 'writing' : 'selected', e);
      if (act === 'write') useTitleEdit.getState().write(item.id);
      else if (act === 'swallow') e.preventDefault();
      else if (act === 'ask') {
        e.preventDefault();
        askItemDeleteByKey(item.id, el.closest('[data-itemid]') as HTMLElement | null, el);
      }
    };
    if (el) {
      window.addEventListener('pointerdown', onPointerDown, true);
      el.addEventListener('mousedown', onMouseDown, true);
      el.addEventListener('pointerdown', onFieldPointerDown, true);
      el.addEventListener('pointerup', onFieldPointerUp, true);
      el.addEventListener('click', onClick, true);
      el.addEventListener('dblclick', onDblClick, true);
      el.addEventListener('keydown', onKeyDown, true);
    }
    return () => {
      if (selectors.get(item.id) === apply) selectors.delete(item.id);
      if (committers.get(item.id) === commit) committers.delete(item.id);
      if (releasers.get(item.id) === release) releasers.delete(item.id);
      if (el) {
        window.removeEventListener('pointerdown', onPointerDown, true);
        el.removeEventListener('mousedown', onMouseDown, true);
        el.removeEventListener('pointerdown', onFieldPointerDown, true);
        el.removeEventListener('pointerup', onFieldPointerUp, true);
        el.removeEventListener('click', onClick, true);
        el.removeEventListener('dblclick', onDblClick, true);
        el.removeEventListener('keydown', onKeyDown, true);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur beim Öffnen
  }, []);

  // r13-u4 (U-E8): while writing, the drawn lines go to the host's pan (a press on them is the text's); the web measures the field
  // (once, and again when its size changes), natively the host's layout numbers. With the mouse the pointer shows it: the text
  // cursor over the text, the hand beside it and in „selected“. r14-tz (E56): at the touch the rest of the field lies under the
  // still surfaces (BesideText). r14-gl2 (G-E2, N214-3): only while it writes, at the touch as with the mouse (textKeepsPress);
  // selected, at the touch one still surface lies over the whole field
  const touch = !!zone?.touch;
  const textHolds = textKeepsPress(writing ? 'writing' : 'selected');
  // natively the measured box is the zone's; the web reads the field's box itself (there the state only places the surfaces)
  const nativeField = Platform.OS === 'web' ? null : field;
  const zonePublish = useRef<(() => void) | undefined>(undefined);
  // r14-gl2: the drawn lines as last published – a tap on the surface over a selected title asks whether it hit the text
  const lastZone = useRef<{ lineHeight: number; widths: number[]; width: number; height: number } | null>(null);
  useEffect(() => {
    if (!zone || held) return;
    const shared = zone.shared;
    if (!textHolds && !zone.touch) {
      shared.value = null;
      return;
    }
    const el = Platform.OS === 'web' ? (ref.current as unknown as HTMLTextAreaElement | null) : null;
    let box = el ? fieldBox(el) : zone.native(nativeField ?? undefined);
    const publish = () => {
      if (!box) return;
      const own = drawn.current;
      const widths = own && own.text === textRef.current ? own.widths : lineWidthsOf(textRef.current, box.width, fontSize, drawnOver.current);
      // R14-TZ-B3: natively as tall as drawn (the system's text size); the same for every text of this field
      const lh = own ? own.lineHeight : lineHeight;
      // selected (G-E2): every press is the element's – no zone for its gestures
      shared.value = textHolds ? { left: box.left, top: box.top, lineHeight: lh, widths, height: box.height } : null;
      if (!zone.touch) return;
      const width = el ? el.clientWidth : (nativeField?.width ?? 0);
      const height = el ? el.clientHeight : (nativeField?.height ?? 0);
      lastZone.current = { lineHeight: lh, widths, width, height };
      const next = textHolds ? besideTextRects({ lineHeight: lh, widths }, width, height) : width > 0 && height > 0 ? [{ x: 0, y: 0, width, height }] : [];
      setBeside((prev) => (sameRects(prev, next) ? prev : next));
      if (el) {
        const at = { x: el.offsetLeft, y: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight };
        setField((prev) => (prev && sameBox(prev, at) ? prev : at));
      }
    };
    publish();
    zonePublish.current = publish;
    if (!el || typeof ResizeObserver === 'undefined') return () => {
      zonePublish.current = undefined;
      shared.value = null;
    };
    const ro = new ResizeObserver(() => {
      box = fieldBox(el);
      publish();
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      zonePublish.current = undefined;
      shared.value = null;
    };
  }, [zone, textHolds, held, lineHeight, fontSize, nativeField]);

  // r14-gl4 (requirement 8; r14-gl2 requirement 4): the stored title changed (a sync, another device) – the title session follows it
  // while nothing is typed in it, a typed draft stays (core titleSession, the rule of followDrafts). The only way this field
  // follows the store; it never takes the text of another place (KP-14: the field with the caret gets only its own echo)
  useEffect(() => {
    if (finished.current) return;
    const next = followTitle(item.id, item.title);
    openedTitle.current = normalizeTitle(item.title);
    if (next === undefined || next === textRef.current) return;
    textRef.current = next;
    caretBack.current = next.length;
    setText(next);
    // natively the caret to the end with the new text (a task later: no second render inside the effect)
    if (Platform.OS !== 'web') queueMicrotask(() => setSelection({ start: next.length, end: next.length }));
    zonePublish.current?.();
  }, [item.id, item.title]);

  // r14-tz (E56): lifted with its title open – the writing ends as at a tap beside it: saved (one undo step), no focus; a field whose
  // press lifted stays until the host takes `held` back (the drag's pointer hangs on it). What it shows is the title that stands now
  useEffect(() => {
    if (!held || finished.current) return;
    finished.current = true;
    if (useTitleEdit.getState().writingId === item.id) noteWritingLift(item.id);
    setText(normalizeTitle(textRef.current) || openedTitle.current);
    if (end('take')) useTitleEdit.getState().stopIf(item.id);
    ref.current?.blur();
    if (Platform.OS === 'web' && !pressInside.current) onUnheld?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per lift; save reads refs and the store
  }, [held]);
  useEffect(() => {
    const el = Platform.OS === 'web' ? (ref.current as unknown as HTMLTextAreaElement | null) : null;
    if (!el) return;
    el.style.cursor = 'pointer';
    if (!writing) return;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.buttons !== 0) return;
      const r = el.getBoundingClientRect();
      const onText = onTitleText({ left: 0, top: 0, lineHeight, widths: lineWidthsOf(el.value, el.clientWidth, fontSize, drawnOver.current), height: el.clientHeight }, e.clientX - r.left, e.clientY - r.top);
      const cursor = onText ? 'text' : 'pointer';
      if (el.style.cursor !== cursor) el.style.cursor = cursor;
    };
    el.addEventListener('pointermove', onMove);
    return () => el.removeEventListener('pointermove', onMove);
  }, [writing, lineHeight, fontSize]);

  /**
   * Ends this field's part of the title session (r14-gl4, G-E9): `take` stores the session's draft now (Enter, a lift, a view
   * switch – one undo entry), `leave` stores it once it is clear that no other place of the item takes the caret (a blur, the field
   * going), `cancel` (Esc) gives the start back; an unchanged new item stays as it is (r12s/p10, N044). When another place of
   * the item took the caret since this field's turn, nothing ends: the session writes on there. `quiet` (R14-FO-G4): no toast.
   * Rückgabe: hatte dieses Feld die Bearbeitung (and does it still end it)?
   */
  function end(how: 'take' | 'leave' | 'cancel', quiet = false): boolean {
    const mine = ownsEdit();
    if (owners.get(item.id) === token.current) owners.delete(item.id);
    if (titleMovedOn(item.id, myTurn.current)) return false;
    if (how === 'cancel') cancelTitleSession(item.id);
    else if (how === 'leave') leaveTitle(item.id, myTurn.current, quiet);
    else commitTitleSession(item.id, quiet);
    return mine;
  }

  /**
   * This field has the caret (its focus, a key in it): a session another place took since this field's turn comes back here – the
   * field stays mounted where the day gives no field of its own (the card's head) while a tap on the block asked for the block.
   */
  const ownCaret = () => {
    if (!finished.current && titleMovedOn(item.id, myTurn.current)) myTurn.current = claimTitle(item.id, place);
  };

  const finish = (keep: boolean, leaving = false) => {
    if (finished.current) return;
    if (!leaving) ownCaret();
    finished.current = true;
    // ein anderes Feld hat übernommen, or a tap has started the edit of another card meanwhile: that edit runs on
    if (end(keep ? (leaving ? 'leave' : 'take') : 'cancel') && useTitleEdit.getState().editingId === item.id) onDone();
  };

  // r13-k1 (web): after a cleaned paste the caret goes back to where the paste put it; a growing field without field-sizing
  // follows its lines
  useLayoutEffect(() => {
    const el = Platform.OS === 'web' ? (ref.current as unknown as HTMLTextAreaElement | null) : null;
    if (!el) return;
    if (grow && drawnOver.current === null) fitToContent(el);
    const at = caretBack.current;
    if (at === null) return;
    caretBack.current = null;
    el.setSelectionRange?.(at, at);
  }, [text, grow]);

  // r14-tz (E56), natively at the touch: the lines as drawn – a hidden text of the field's face and width reports them, or (r14-kt)
  // the title drawn over the field; its soft hyphens and break marks are no characters of the title
  const takeDrawnLines = (got: readonly { text: string; width: number; y: number; height: number }[]) => {
    drawn.current = { text, lines: got.map((l) => stripSoftHyphens(l.text)), widths: got.map((l) => l.width), lineHeight: drawnLineHeight(got, lineHeight) };
    zonePublish.current?.();
  };
  const onDrawnLines = (e: TextLayoutEvent) => takeDrawnLines(e.nativeEvent.lines);
  const native = Platform.OS !== 'web';
  // natively a tap beside the text sets the caret at the end of that line (a text field's own answer; the surface takes the tap)
  const onTapBeside = (y: number) => {
    const own = drawn.current;
    const at = own && own.text === textRef.current ? caretAtLineEnd(own.lines, own.lineHeight, y) : textRef.current.length;
    setSelection({ start: at, end: at });
    layer.onSelection(at, at);
  };
  // r14-gl2 (G-E2, V651): the caret a tap at (x, y) of the field sets on its text – the lines as drawn (natively as the system
  // reported them, the web as the field or the drawn title over it wraps them) and their widths (core caretAtPoint)
  const caretAtTap = (x: number, y: number): number => {
    const text = textRef.current;
    const own = drawn.current;
    if (native && own && own.text === text) {
      // the system's text size enlarges widths as it enlarges the lines (R14-TZ-B3)
      const scale = lineHeight > 0 ? own.lineHeight / lineHeight : 1;
      return caretAtPoint(text, own.lines, own.lineHeight, x, y, (s) => textWidth(s, 'medium', fontSize) * scale);
    }
    const el = native ? null : (ref.current as unknown as HTMLTextAreaElement | null);
    const width = el ? el.clientWidth : (lastZone.current?.width ?? 0);
    const { lines, widthOf } = titleCaretLines(text, width, fontSize, el ? drawnOver.current : null);
    return caretAtPoint(text, lines, lineHeight, x, y, widthOf);
  };
  // a tap on a still surface. Writing: beside the text (natively the line's end, the web keeps its caret). Selected (r14-gl2): on
  // the text the caret goes where the finger hit and the title writes (U-E8 clickText); beside it as while writing
  const onTapSurface = (x: number, y: number) => {
    if (finished.current || held) return;
    const z = lastZone.current;
    const onText = !writingRef.current && !!z && onTitleText({ left: 0, top: 0, lineHeight: z.lineHeight, widths: z.widths, height: z.height }, x, y);
    if (!onText) {
      if (native) onTapBeside(y);
      return;
    }
    const at = caretAtTap(x, y);
    if (native) {
      setSelection({ start: at, end: at });
      layer.onSelection(at, at);
    } else {
      const el = ref.current as unknown as HTMLTextAreaElement | null;
      if (el && document.activeElement !== el) el.focus({ preventScroll: true });
      el?.setSelectionRange(at, at);
    }
    useTitleEdit.getState().write(item.id);
  };
  // r14-kt, natively: the field's box before the first paint (onLayout comes after it: the title would jump for a frame)
  useLayoutEffect(() => {
    const at = native && touch ? (ref.current as unknown as { offsetLeft?: number; offsetTop?: number; offsetWidth?: number; offsetHeight?: number } | null) : null;
    if (!at || !(Number(at.offsetWidth) > 0)) return;
    setField((prev) => prev ?? { x: Number(at.offsetLeft) + (zone?.border?.left ?? 0), y: Number(at.offsetTop) + (zone?.border?.top ?? 0), width: Number(at.offsetWidth), height: Number(at.offsetHeight) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- at the mount
  }, []);
  // the field's box counts from its parent's outer edge (natively), an absolute child from inside the parent's border
  const at = field && native ? { ...field, x: field.x - (zone?.border?.left ?? 0), y: field.y - (zone?.border?.top ?? 0) } : field;
  const done = shownDone(item);
  // R14-ZZ-B3: once typed (the field shows itself) a done title of several lines has no strike until it is saved
  const strike = !done ? null : typed && !held ? typedStrike(text) : DONE_TITLE;
  const textStyle = [{ fontFamily: FONT.uiMedium, fontSize, lineHeight, color: done ? theme.c.ink2 : theme.c.ink }, strike];
  // r14-kt (KE2): while nothing is typed the title as the element draws it, over the field. A field a lift holds (r14-tz) is one again
  const layer = useTitleLayer({
    field: ref,
    text,
    shownAt: (width) => shown ?? (face ? shownText(text, width, face) : text),
    unchanged: (!typed || held) && text === item.title,
    textStyle: [textStyle, drawnStyle],
    done,
    markColor: theme.c.accentLine,
    grow,
    marks: () => writingRef.current,
    onText: (x, y) => textAtRef.current(x, y),
    onWrite: () => useTitleEdit.getState().write(item.id),
    onLeave: () => {
      setTyped(true);
      // the board counts this card as its field wraps it from here on (Board: the live draft's card)
      useTitleSession.getState().set(item.id, textRef.current);
    },
    box: native ? at : null,
    select: (to) => setSelection({ start: to, end: to }),
    onLines: takeDrawnLines,
  });
  useLayoutEffect(() => {
    drawnOver.current = layer.on ? layer.shown : null;
    zonePublish.current?.();
    const el = Platform.OS === 'web' ? (ref.current as unknown as HTMLTextAreaElement | null) : null;
    if (el && grow && !layer.on) fitToContent(el);
  }, [layer.on, layer.shown, grow]);

  const input = (
    <TextInput
      ref={ref}
      value={text}
      multiline
      onLayout={
        native && touch
          ? (e) => {
              const { x, y, width, height } = e.nativeEvent.layout;
              const at = { x, y, width, height };
              setField((prev) => (prev && sameBox(prev, at) ? prev : at));
            }
          : undefined
      }
      // natively the limit; on the web takeTitleInput counts it after the cleaning (R13-K1-B1)
      maxLength={TITLE_FIELD_MAX_LENGTH}
      // web: one row as the start of a growing field (a textarea has two); natively numberOfLines would cap the lines
      {...(grow && Platform.OS === 'web' ? { numberOfLines: 1 } : null)}
      // r13-gk1 (SPEZ §8.1 a): never a scroll field – natively it does not scroll either (the card grows with the draft's lines)
      {...(Platform.OS === 'web' ? null : { scrollEnabled: false })}
      selection={selection}
      onSelectionChange={
        selection || (native && layer.on)
          ? (e) => {
              if (selection) setSelection(undefined);
              layer.onSelection(e.nativeEvent.selection.start, e.nativeEvent.selection.end);
            }
          : undefined
      }
      selectTextOnFocus={selectOnFocus}
      onContentSizeChange={
        Platform.OS !== 'web' && onContentLines
          ? (e) => {
              // r14-kt: the drawn title over the field has the lines, not the unseen field
              if (!normalizeTitle(textRef.current) || !(lineHeight > 0) || drawnOver.current !== null) return;
              const lines = Math.max(1, Math.round(e.nativeEvent.contentSize.height / lineHeight));
              // the lines of the text the field shows (R13-K1-B1: the board counts that text where it has more lines than the save's);
              // the host counted otherwise: the draft once more, so that the board counts the measured lines
              if (onContentLines(textRef.current, lines)) useTitleSession.getState().set(item.id, textRef.current);
            }
          : undefined
      }
      onChangeText={(v) => {
        // r13-k1: a pasted break (a run of them with the spaces around it, R13-K1-B1) becomes a space, at most TITLE_MAX_CHARS
        // characters counted after that (core/layout/titleDraft titleEdit, ui/common/titleFieldInput)
        const el = Platform.OS === 'web' ? (ref.current as unknown as HTMLTextAreaElement | null) : null;
        const next = takeTitleInput(v, textRef.current, el, caretBack);
        if (revertNext.current) {
          // native: the Rücktaste that asked deleted a character – it comes back (two commits, so the field takes the old text)
          revertNext.current = false;
          setText(next);
          setTimeout(() => setText(textRef.current), 0);
          return;
        }
        // a character typed or pasted (U-E8): writing
        if (next !== textRef.current) useTitleEdit.getState().write(item.id);
        if (next !== textRef.current) setTyped(true);
        if (selectOnFocus) setSelectOnFocus(false);
        textRef.current = next;
        setText(next);
        zonePublish.current?.();
        // r14-gl4: the draft of every place of the item (live into the details and the card, r12s/p10): only their titles
        // subscribe, nothing else renders per keystroke
        ownCaret();
        typeTitle(item.id, next, place);
      }}
      onFocus={() => {
        // dieses Feld hat jetzt die Bearbeitung (ein zweites Feld für dasselbe Element beendet beim Abbau nichts)
        if (!finished.current) owners.set(item.id, token.current);
        ownCaret();
      }}
      onBlur={(e) => {
        // r14-tz: released by a lift, the edit ends with the drop – the blur is no press beside the field
        if (finished.current || released.current) return;
        const edit = useTitleEdit.getState();
        // Rest der öffnenden Geste (the compatibility mousedown after the opening touch tap focuses the card): Fokus zurück,
        // weiter bearbeiten – but not when the focus moved elsewhere on purpose (the details' title or checkbox, r12s/p10)
        if (Date.now() - openedAt.current < OPEN_GUARD_MS && edit.editingId === item.id && isOpeningRest(focusTarget(e), item.id)) {
          setTimeout(() => {
            if (!finished.current && mounted.current) ref.current?.focus();
          }, 0);
          return;
        }
        // the question Entf asked (U-E9) takes the focus: the field stays open behind it and gets it back on „Abbrechen“
        if (useItemDeleteAsk.getState().ask?.itemId === item.id) return;
        // Wegklicken beendet nur die Bearbeitung (auf freier Fläche wählt derselbe Druck nichts aus, legt nichts an); a blur
        // because another card's edit took over is no press of its own
        if (edit.editingId === item.id || edit.editingId === undefined) markDismissPress('title');
        // r14-gl4: a blur is no end yet – the press may move the caret to another place of the item (leaveTitle decides)
        finish(true, true);
      }}
      onSubmitEditing={() => finish(true)}
      submitBehavior="blurAndSubmit"
      onKeyPress={(e) => {
        const key = e.nativeEvent.key;
        // native (the web decides in its keydown listener above): Rücktaste in „selected“ asks (U-E9) – its deletion is undone
        if (Platform.OS !== 'web' && titleKeyAction(writingRef.current ? 'writing' : 'selected', { key }) === 'ask') {
          revertNext.current = true;
          // at the card or block (its window rectangle, measured by the host), in the middle where none comes
          const ask = (anchor?: AnchorRect) => useItemDeleteAsk.getState().open(item.id, anchor, null, undefined, { byKey: true });
          if (zone?.anchor) zone.anchor(ask);
          else ask();
          return;
        }
        if (Platform.OS !== 'web' && titleKeyAction(writingRef.current ? 'writing' : 'selected', { key }) === 'write') useTitleEdit.getState().write(item.id);
        if (key === 'Enter') {
          (e as unknown as { preventDefault?: () => void }).preventDefault?.();
          finish(true);
          focusItemElement(item.id);
        } else if (key === 'Escape') {
          (e as unknown as { stopPropagation?: () => void }).stopPropagation?.();
          finish(false);
          focusItemElement(item.id);
        }
      }}
      accessibilityLabel="Titel bearbeiten"
      cursorColor={theme.c.accent}
      selectionColor={theme.c.accentLine}
      {...TITLE_SELECTION}
      {...layer.fieldProps}
      style={[grow ? [styles.grow, GROW_WEB] : lines > 0 ? [styles.fixed, { height: lines * lineHeight }] : styles.input, NO_SCROLL, NO_OUTLINE, SELECTABLE, textHolds ? CALLOUT : null, textStyle, style, layer.fieldStyle]}
    />
  );
  return (
    <>
      {input}
      {native && !held && touch && at && !layer.on ? (
        // r14-kt (R14-KT-B3): PlainText – it wraps as the field beneath does, which holds no break marks
        <PlainText aria-hidden onTextLayout={onDrawnLines} style={[styles.drawn, { left: at.x, top: at.y, width: at.width, fontFamily: FONT.uiMedium, fontSize, lineHeight }]}>
          {text}
        </PlainText>
      ) : null}
      {layer.node}
      {/* with the mouse the field judges its presses itself (mousedown, pointer); r14-tz: at the touch the surfaces beside its text,
          r14-gl2: selected, one over the whole field */}
      {touch && at ? <BesideText at={at} rects={beside} over={!textHolds} onTap={native || !textHolds ? onTapSurface : undefined} /> : null}
    </>
  );
}

/**
 * Web: the field's text is selectable although its host's gesture area sets user-select none (RNGH, L-36: set on the field, never
 * through a key); while writing, holding on the text shows the system's loupe and selection (the card's wrapper switches the touch
 * callout off, it is inherited).
 */
const SELECTABLE = (Platform.OS === 'web' ? { userSelect: 'text', WebkitUserSelect: 'text' } : {}) as object;
const CALLOUT = (Platform.OS === 'web' ? { WebkitTouchCallout: 'default' } : {}) as object;
/** r13-gk1 (N187 R9): the textarea never scrolls and never draws a bar (a browser's textarea has overflow auto by itself). */
const NO_SCROLL = (Platform.OS === 'web' ? { overflow: 'hidden', scrollbarWidth: 'none' } : {}) as object;

/** Web: does the browser size a field by its content (CSS field-sizing)? Otherwise a growing field sets its height itself. */
const FIELD_SIZING = Platform.OS === 'web' && typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('field-sizing', 'content');
/** r13-k1: the growing field's web sizing (as the details' note and the calendar's card). */
const GROW_WEB = (Platform.OS === 'web' ? { fieldSizing: 'content' } : {}) as object;

/** Web without field-sizing: the growing field as tall as its lines (one row first, then its scroll height). */
function fitToContent(el: HTMLTextAreaElement): void {
  if (FIELD_SIZING || !el.style) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

const styles = StyleSheet.create({
  // füllt die Titelfläche des Kasterls (Körper minus Meta-Zeile); r13-k1: the board lays that area out with the draft's lines
  input: { flex: 1, padding: 0, margin: 0, borderWidth: 0, backgroundColor: 'transparent', textAlignVertical: 'top', minHeight: 0 },
  // r13-gk1 (SPEZ §8.1 c): as tall as the board's lines (height set beside it), never shrunk or stretched by its neighbours
  fixed: { flexGrow: 0, flexShrink: 0, padding: 0, margin: 0, borderWidth: 0, backgroundColor: 'transparent', textAlignVertical: 'top' },
  // r13-k1: as tall as its lines (the calendar block's overlay); never shrunk by the host
  grow: { flexGrow: 0, flexShrink: 0, padding: 0, margin: 0, borderWidth: 0, backgroundColor: 'transparent', textAlignVertical: 'top' },
  // r14-tz (E56): invisible – a still surface beside the text, and natively the hidden text that reports the drawn lines
  beside: { position: 'absolute', backgroundColor: 'transparent' },
  drawn: { position: 'absolute', opacity: 0, pointerEvents: 'none' },
});
