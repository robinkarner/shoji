// Spaltenköpfe (Plan §6.2, Design-Runden 5/6/10): fixierte Kopfzeile; oben ein 8-px-Streifen Tisch (ground), in den der Reiter der
// Kopfzeile mündet, darunter je Spalte das obere Ende der Lane-Bahn (44 px) – dieselbe Fläche, eckig wie die Bahn darunter,
// Kanten in laneEdge, durchgehende Hairline zum Inhalt. Die Lanes laufen so als Bahnen bis
// unter die Kopfzeile; scrollt Inhalt darunter weg, legt sich ein weicher Schatten unter die Köpfe (wie Googles fixierte
// Tageszeile) statt eines gerundeten Reiters über abgeschnittenen Kasterln. Kategorie als 8-px-Quadrat wie in den Filter-Chips. Name in Space Grotesk, Zähler offener
// Elemente. Rechtsklick öffnet das Spalten-Menü (Umbenennen, Ausblenden, Spalten bearbeiten, verwalten) –
// nur im Web mit feinem Zeiger. Doppelklick bzw. Doppeltipp benennt den Namen direkt im Kopf um.
// Spalten-Bearbeitungsmodus (Knopf „Bearbeiten“ in der Kopfzeile, useColumnsEditor): alle Köpfe sind Eingabefelder (ein Klick
// genügt, Tab springt weiter), zwischen den Köpfen und an beiden Enden stehen schmale „+“-Felder zum Einfügen einer Spalte an
// dieser Stelle – seit r12s/p06 der einzige Weg im Board, Spalten anzulegen (N038 Punkt 4
//). Verlassen: „Fertig“, Esc (außerhalb eines Feldes), Klick außerhalb der Köpfe, Ansichtswechsel.
// Ecke oben links (r12s/p06, CurrentWeekCorner): „WOCHE“, solange die aktuelle Woche im Bild ist, sonst „Aktuelle KW ↑/↓“.
// Runde 11: Wegtippen beendet nur den Modus bzw. das Umbenennen (kein Auswählen am Ziel, D6); „+“-Felder am Touch 44 px breit
// (D7); bei acht Spalten meldet der Store „Höchstens 8 Spalten“ erst beim Versuch (D16); langes Halten auf den Kopf öffnet am
// Touch das Spalten-Menü (D10).
// r12s/p12 (N025, N024 färben und umsortieren, N022
//): in the edit mode a head reads [colour dot] [name field] [X]. The dot opens the palette (ColumnColorPalette), the
// X the confirmation (ColumnRemoveDialog); the last column shows a lock instead of the X. No eye any more – hiding stays in the
// top bar's list, the column menu (right click, long press outside the mode) and the key H. A head is dragged to reorder (mouse
// from 4 px, touch after holding 250 ms), also by its name field while that is not focused (a click there puts the cursor in, a
// pull moves the column); the other heads and lanes spring out of the way (columnMotion: SharedValues per column, no render per
// frame), Esc cancels. Entering and leaving the mode moves no head and no lane: the „+“ fields lie over the margins and the heads'
// edges (the touch heads keep that edge free), no reserve narrows the columns any more.
// Nachbesserung after Prüfung 1: the corner reads „Spalten bearbeiten“ instead of „WOCHE“ (P12-B1); a head lifted and let go
// without travel is a tap on the dot, the X or the name (tap rule D4, P12-B2) – the gesture acts itself, the browser's click after
// a long press is not relied on.
// r12s/p11 (N025, sideways scroll): in the web the heads lie in the board's scroll area as its sticky top strip (Board), so
// they move with the lanes in the same frame. While the board scrolls sideways (`frozen`) the corner forms the frozen pane of the
// KW column: sticky at the left edge, opaque over the KW column's width and above the heads and the „+“ fields, which slide under
// it. Rest of the package: no „+“ field begins under the pane (P11-B4), outside the edit mode a swipe on a head scrolls the board
// at the touch (P11-B1), and a head dragged against the pane or the right edge scrolls the board sideways (Rand-Verweilen, the
// card drag's band) – the head stays under the hand.
// r12fs/fs4 (N056 point 6
// point 8; FS-E6):
// in the mode the strip gets a second line under the names – per column a button for its compartments (HeadSlotsRow), hanging
// under its head, the window opening under it at the top; the KW column names the row „Fächer“ (in the frozen pane while the
// board scrolls sideways). The legend in the KW column („Ziehen sortiert · X entfernt · Punkt färbt“, P12-B1/P11-B5) is gone.
// Natively (Nachbesserung, P11-B9: the iPad app scrolls sideways too) the heads stay above the board's scroll view as before; there
// is no sticky, so the heads and „+“ fields slide by −scrollX on the UI thread (NativeHeadSlide) and the corner stands above them
// as the frozen pane; a head held at the edge scrolls the horizontal view inside the board's scroll view (SPLIT_AXES).
// r13-kb1 (KB1-E2, P12-B4 rest): at the touch the head's square and name (in the mode: dot, field, X) glide 16 px into place
// when the mode begins or ends, instead of jumping (ColumnNameGlide); with the mouse nothing moves.

import { Lock, Plus, X } from 'lucide-react-native';
import { memo, type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector, MouseButton } from 'react-native-gesture-handler';
import Animated, {
  type AnimatedRef,
  type FrameInfo,
  measure,
  scrollTo,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

// the lock's hint (r12s/p12, req. 1: „Hinweis statt X“) – one rule and one text for board and manager (P12-B5)
import { canRemoveColumn, LAST_COLUMN_REMOVE_HINT } from '@/core/domain/columns';
import { byOrderThenId } from '@/core/domain/order';
import type { Column, Id, IsoWeek } from '@/core/domain/types';
import { maxScrollX, scrollStep, sideAutoScrollVelocity, type SideScroll } from '@/core/layout/boardScroll';
import { editHeadControls, editHeadPadding, editNameStart, farthestTravel, HEAD_NAME_START, type HeadControl, headControlAt, type HeadControlSpans, insertSlotRects, liftReleaseIsTap, SLOTS_ROW_H_MOUSE, SLOTS_ROW_H_TOUCH } from '@/core/layout/columnEditor';
import { clampColumnDrag, columnDropIndex, columnShiftFor, columnStep } from '@/core/layout/columnReorder';
import { CURRENT_WEEK_FADE_MS } from '@/core/layout/currentWeekCue';
import { KW_NARROW_BELOW } from '@/core/layout/kwLabel';
import { AUTO_SCROLL, autoScrollStep } from '@/core/physics/autoScroll';
import { GESTURE, MENU_HOLD_MS, SPRINGS, TAP_ANY_DURATION_MS } from '@/core/physics/springs';
import { clampVelocity } from '@/core/physics/tilt';
import { tunedReflowSpring } from '@/dev/tuning';
import { haptics } from '@/platform/haptics';
import { registerTransientLayer } from '@/ui/app/transientLayers';
import { Text, TextInput } from '@/ui/common/AppText';
import { NO_OUTLINE } from '@/ui/common/platformProps';
import { useGestureKeyLock } from '@/ui/common/useKeyboardShortcuts';
import { useDragShared } from '@/ui/drag/DragContext';
import { liftAfterHold } from '@/ui/drag/holdGesture';
import { SPLIT_AXES, TAP_SLOP_PX } from '@/ui/drag/useBoardDrag';
import { useAppStore } from '@/ui/state/appStore';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { markDismissPress, useColumnEdit, useColumnMenu, useColumnPopover, useColumnsEditor } from '@/ui/state/itemUi';
import { registerOpenDraft } from '@/ui/state/openDrafts';
import { CATEGORY, FONT, LINE, RADIUS, TRACKING, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';
import { WEB_TRANSITION_MS, webTransition } from '@/ui/theme/webTransition';

import { ColumnColorPalette } from './ColumnColorPalette';
import { ColumnNameGlide, type NameGlideMemo } from './ColumnNameGlide';
import { ColumnRemoveDialog } from './ColumnRemoveDialog';
import { registerColumnHead } from './columnHeadViews';
import { ColumnSlotsDialog } from './ColumnSlotsDialog';
import { anchorOf } from './popupFocus';
import { type ColumnMotion, columnDragBusy, noteColumnDrag } from './columnMotion';
import { CurrentWeekCorner } from './CurrentWeekButton';
import { HeadSlotsButton, SlotsRowBand, SlotsRowLabel } from './HeadSlotsRow';
import { PAN_BOTH } from './boardTouch';
import { COLUMN_HEAD_H } from './WeekRow';

/** Zustand der RN-Web-Pressables (hovered, focused); nativ fehlen beide. */
type HoverState = PressableStateCallbackType & { hovered?: boolean; focused?: boolean };

/**
 * r13-gk3 (N187; SPEZ §2.8): the heads start right under the topbar's
 * hairline – no table strip above them and no top edge of their own (the hairline is the edge). Überholt durch N187: der
 * Tisch-Streifen von 8 px, in den der Reiter der Kopfzeile nahtlos überging (r13-kz1).
 */
const HEAD_GAP = 0;
const HEAD_H = COLUMN_HEAD_H;
export const COLUMN_HEADER_H = HEAD_GAP + HEAD_H;
/** Web: der Schatten-Streifen fängt keine Klicks ab (pointerEvents als Stil, RNW). */
const NO_POINTER = { pointerEvents: 'none' } as const;
/** Köpfe gleiten mit den Lanes (Detail-Leiste, Fenster; nur Web). */
const HEAD_SLIDE = webTransition('left, width');
/** Felder des Bearbeitungsmodus blenden weich ein (nur Web). */
const FIELD_FADE = webTransition('border-color, background-color, box-shadow');
/** The name field's visible frame in the edit mode (at the touch its 44-px input stands over it, R14-GF3S-B1). */
const NAME_FIELD_H = 30;
/**
 * Sammelrunde Los 1.0.2-A (R14-GF3S-B1): one height for the edit mode's head row – dot, name field and X – 30 with the mouse (the
 * field's frame; the dot's and the X's 24-px widths stay), a whole 44-px target at the touch (the field's frame stays 30 behind it).
 */
function headRowHeight(touch: boolean): number {
  return touch ? TOUCH_TARGET_MIN : NAME_FIELD_H;
}
/**
 * The „+“ fields glide with the heads (left, width) and fade out while a column is dragged and back after it (opacity, ≤ 160 ms
 * like every fade of the mode; r12s/p12) – one transition list, two styles with transitionProperty would override each other.
 */
const SLOT_MOTION = (Object.keys(HEAD_SLIDE).length > 0 ? { ...HEAD_SLIDE, transitionProperty: 'left, width, opacity', transitionDuration: `${WEB_TRANSITION_MS}ms, ${WEB_TRANSITION_MS}ms, ${CURRENT_WEEK_FADE_MS}ms` } : {}) as object;
/** Langes Halten auf einen Kopf (Touch) öffnet das Spalten-Menü (r14-gf17: die eine Zeit „Halten bis zum Menü“). */
const HEAD_LONG_PRESS_MS = MENU_HOLD_MS;
// edit mode: the dot's and the X's hit areas (24 px with the mouse, 44 px at the touch) and the name field's inset – core
// columnEditor editHeadControls (P12-B3/B4)
/** Web: grab cursor over a head in the edit mode, grabbing while it is lifted. */
const GRAB = (Platform.OS === 'web' ? { cursor: 'grab' } : {}) as object;
const GRABBING = (Platform.OS === 'web' ? { cursor: 'grabbing' } : {}) as object;

// the „+“ fields and the heads' padding beside them: core/layout/columnEditor (insertSlotRects, editHeadPadding)

export interface ColumnHeaderProps {
  columns: Column[];
  counts: Record<string, number>;
  cellX: number[];
  columnWidth: number;
  /** Breite der KW-Spalte und Seitenrand des Boards (schmales Board: 56/8, D8). */
  kwWidth: number;
  margin: number;
  /** Touch-Bedienung (kein feiner Zeiger): Menü per langem Halten, 44-px-„+“-Felder. */
  touch: boolean;
  theme: Theme;
  /** Corner "WOCHE" / "Aktuelle KW" (r12s/p06): visible height of the scroll area, current week's row, its label, jump. */
  scrollAreaH: SharedValue<number>;
  currentRow: number;
  currentLabel: string;
  onCurrentWeek: () => void;
  /** Web: the current week's KW label as focus target when the button fades out under the keyboard focus (P06-B3). */
  currentWeekFocus?: () => HTMLElement | null;
  /** r14-hw (E43): the corner's „WOCHE“ opens the week picker – the week in view (when it opens) and the picked week. */
  weekInView?: () => IsoWeek;
  onPickWeek?: (week: IsoWeek) => void;
  /** Room below the last row (touch board, r13-u0): part of the largest scroll offset the corner's align button reckons with (r13-g13). */
  scrollEndReserve: number;
  /** Column motion of the edit mode (r12s/p12, owned by the board). */
  motion: ColumnMotion;
  /** A dragged column has settled in slot `to` among the shown columns `shownIds`: the board commits the new order. */
  onColumnDrop: (id: Id, to: number, shownIds: readonly Id[]) => void;
  /** The board scrolls sideways (r12s/p11): the corner (and the compartments row's label) stay at the left edge as the KW column's frozen pane. */
  frozen: boolean;
  /**
   * The board's scroll area, its sideways scroll (null: everything fits) and the width of its client box (r12s/p11): a head
   * dragged against the frozen pane or the right edge scrolls the board sideways.
   */
  scrollRef: AnimatedRef<Animated.ScrollView>;
  /** The view that scrolls sideways: natively the horizontal one inside the board's scroll view (SPLIT_AXES), in the web = scrollRef. */
  scrollRefX: AnimatedRef<Animated.ScrollView>;
  side: SideScroll | null;
  viewW: number;
  /**
   * r14-gl3 part E (DS-1): web only – the room the head takes below its strip while the compartments row stands (the mode „Spalten
   * bearbeiten“ and its fade-out), 0 otherwise; the board adds it where it reckons the rows' place in the window (drag, the bar's lane,
   * a document's drop). Natively the head stands above the scroll view, which only gets shorter.
   */
  headRoom?: SharedValue<number>;
}

/**
 * Web, sideways scroll (r12s/p11): the frozen corner – held at the scroll area's left edge by the browser, above the heads (a
 * lifted one reaches 4) and the „+“ fields (3). Exactly as wide as the KW column: the first „+“ field in the margin stays free.
 */
const FROZEN_CORNER = (Platform.OS === 'web' ? { position: 'sticky', left: 0, zIndex: 5, alignSelf: 'stretch' } : {}) as object;
/** r14-gl3 (DS-1): the compartments row's room – `data-headroom` in the web (specs), a test id natively. */
const ROOM_MARK = (Platform.OS === 'web' ? { dataSet: { headroom: '1' } } : { testID: 'column-head-room' }) as object;

/**
 * Natively (r12s/p11, P11-B9 – no sticky there): the heads and the „+“ fields slide by −scrollX on the UI thread, together with
 * the lanes in the board's horizontal scroll view below them; the corner stays where it is (the frozen pane above them). As wide as
 * the content, so that a head scrolled into view still takes touches on Android (a touch reaches only children inside their
 * parent's bounds); 'box-none': the strip itself takes none (the corner below it stays a target). Mounted only natively – in the
 * web scrollX changes in every frame of a sideways scroll, a mapper there would run in each of them.
 */
function NativeHeadSlide({ width, children }: { width: number; children: ReactNode }) {
  const { scrollX } = useDragShared();
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: -scrollX.value }] }));
  return <Animated.View style={[styles.slide, { width }, style]}>{children}</Animated.View>;
}

/** Web: Markierung der Namensfelder, damit Esc und Klick-außerhalb sie erkennen. */
const FIELD_MARK = (Platform.OS === 'web' ? { dataSet: { colinput: '1' } } : {}) as object;
/** Web: the dot and the X open a dialog (RN knows no aria-haspopup prop; RN-Web passes it through, natively it stays off). */
const HAS_POPUP_DIALOG = (Platform.OS === 'web' ? { 'aria-haspopup': 'dialog' } : {}) as object;
/** Web: marks a head with its column id for tests and measurements (r12s/p12). */
const headMark = (id: Id): object => (Platform.OS === 'web' ? { dataSet: { colhead: id } } : {});

/** What the head may do with its name field from outside (P12-B2). */
interface NameFieldHandle {
  focusAtEnd(): void;
}

/**
 * Spaltenname bearbeiten: gleiche Schrift wie der Name. Einmalig (Doppelklick, Menü): ohne Rahmen, Enter oder Wegklicken
 * speichert (leer bleibt beim alten Namen), Esc verwirft, danach geht der Kopf zurück in die Anzeige. Dauerhaft (Bearbeitungsmodus):
 * als Feld mit Rahmen, Wegklicken oder Enter speichert und das Feld bleibt, Esc setzt nur dieses Feld zurück.
 * r12s/p12 (web, edit mode): the field is also a handle of its head – while it is not focused, a press on it neither focuses it
 * nor starts a text selection (mousedown prevented); a click without travel focuses it with the cursor at the end, a pull moves
 * the column. Once focused it is an ordinary field: a press inside it selects text and never starts a drag (`fieldPress`).
 * `handle`: the head focuses the field the same way after a lifted press let go without travel (P12-B2, D4).
 */
function ColumnNameInput({
  column,
  theme,
  persistent,
  takeFocus,
  fieldPress,
  handle,
  onLayout,
  textInset,
  face,
}: {
  column: Column;
  theme: Theme;
  persistent?: boolean;
  takeFocus?: boolean;
  fieldPress?: SharedValue<number>;
  handle?: RefObject<NameFieldHandle | null>;
  onLayout?: (e: LayoutChangeEvent) => void;
  /** Edit mode: left padding of the field – the colour dot lies inside its frame (core editHeadControls, P12-B3/B4). */
  textInset?: number;
  /**
   * Edit mode at the touch (Sammelrunde Los 1.0.2-A, R14-GF3S-B1): where the field's frame stands in its row (from the row's left
   * and right edge) – the input is a whole 44-px target, as high as the dot's and the X's beside it, and its visible frame stays
   * 30 px high behind it (FieldFace): a 44-px frame filled the 43 px of the head and lay under the compartments row below.
   */
  face?: { left: number; right: number };
}) {
  const [text, setText] = useState(column.name);
  const textRef = useRef(column.name);
  const done = useRef(false);
  const ref = useRef<TextInput>(null);
  const [focused, setFocused] = useState(false);

  // focus with the cursor at the end of the name (a click or a long tap on the field; nothing if it has the focus already)
  const focusAtEnd = useCallback(() => {
    const input = ref.current;
    if (!input) return;
    if (Platform.OS === 'web') {
      const el = input as unknown as HTMLInputElement;
      if (document.activeElement === el) return;
      el.focus();
      const end = el.value.length;
      el.setSelectionRange?.(end, end);
      return;
    }
    if (input.isFocused()) return;
    input.focus();
    const end = textRef.current.length;
    input.setSelection(end, end);
  }, []);
  useLayoutEffect(() => {
    if (!handle) return;
    handle.current = { focusAtEnd };
    return () => {
      handle.current = null;
    };
  }, [handle, focusAtEnd]);

  const save = () => {
    const name = textRef.current.replace(/\s+/g, ' ').trim();
    const cur = useAppStore.getState().columns.find((c) => c.id === column.id);
    if (cur && name && name !== cur.name) {
      void useAppStore.getState().putColumn({ ...cur, name, updatedAt: Date.now() });
      useAppStore.getState().showToast(`Spalte umbenannt: ${name}`);
    }
  };
  const finish = (keep: boolean) => {
    if (done.current) return;
    done.current = true;
    if (keep) save();
    useColumnEdit.getState().stop();
  };

  useEffect(() => {
    if (persistent && !takeFocus) return;
    ref.current?.focus();
    if (Platform.OS === 'web') (ref.current as unknown as HTMLInputElement | null)?.select?.();
    if (takeFocus) useColumnsEditor.getState().focus(undefined);
    if (persistent) return;
    return () => finish(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur beim Öffnen und Abbau
  }, []);

  // r14-gf4 (requirement 6, systemanalyse Z-6): a view switch ends the rename and saves it in the switch's own step (enterView
  // closes the transient layers) – without the mark „Tipp daneben“: natively a tab bar press does not blur the field, the field
  // stayed open in the left view, and the blur UIKit sent it later set the mark ('other' swallows the next tap on a card). The
  // field of the columns mode saves what was typed while it has the focus (the mode is parked, its fields go).
  const focusedRef = useRef(false);
  useEffect(
    () =>
      registerTransientLayer(() => {
        if (persistent) {
          if (!focusedRef.current) return;
          save();
          ref.current?.blur();
          return;
        }
        if (done.current) return;
        done.current = true;
        save();
        useColumnEdit.getState().stop();
        ref.current?.blur();
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- save reads the ref and the store at the switch
    [persistent],
  );

  // r14-gf14 (GF14 requirement 1, Z-2): leaving the app saves the typed name, the field stays open – the one-time field while it
  // is open, the field of the columns mode while it has the focus (save compares with the store: a second call writes nothing)
  useEffect(
    () =>
      registerOpenDraft(() => {
        if (persistent ? !focusedRef.current : done.current) return;
        save();
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- save reads the ref and the store when the app leaves
    [persistent],
  );

  // Dauerhaftes Feld: ein von außen geänderter Name (Rückgängig, anderer Weg) zieht nach, solange nicht getippt wird
  useEffect(() => {
    if (!persistent || focused) return;
    textRef.current = column.name;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Entwurf folgt dem gespeicherten Namen, solange das Feld ruht
    setText(column.name);
  }, [persistent, focused, column.name]);

  // the field as a handle of its head (r12s/p12, web): see the comment above
  useEffect(() => {
    if (!persistent || Platform.OS !== 'web') return;
    const el = ref.current as unknown as HTMLInputElement | null;
    if (!el || typeof el.addEventListener !== 'function') return;
    let downAt: { x: number; y: number } | null = null;
    const onPointerDown = (e: PointerEvent) => {
      const inField = document.activeElement === el;
      if (fieldPress) fieldPress.value = inField ? 1 : 0;
      downAt = inField ? null : { x: e.clientX, y: e.clientY };
    };
    const onMouseDown = (e: MouseEvent) => {
      // also when the press began outside the focus (`downAt`): after a long tap at the touch the gesture focuses the field at its
      // release and the browser's compatibility mousedown follows ≈ 13 ms later – unprevented it put the caret under the finger
      // instead of at the end (P12-B8); a press inside the focused field places the caret as usual
      if (document.activeElement !== el || downAt) e.preventDefault();
    };
    const onClick = (e: MouseEvent) => {
      const start = downAt;
      downAt = null;
      // after a lift the gesture itself focused the field (or the column moved): this click belongs to the release
      if (!start || document.activeElement === el || columnDragBusy()) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) >= TAP_SLOP_PX) return;
      focusAtEnd();
    };
    el.addEventListener('pointerdown', onPointerDown, true);
    el.addEventListener('mousedown', onMouseDown);
    el.addEventListener('click', onClick);
    return () => {
      el.removeEventListener('pointerdown', onPointerDown, true);
      el.removeEventListener('mousedown', onMouseDown);
      el.removeEventListener('click', onClick);
    };
  }, [persistent, fieldPress, focusAtEnd]);

  const webRing = Platform.OS === 'web' && persistent ? ({ boxShadow: focused ? `0 0 0 3px ${theme.c.accentSoft}` : undefined } as object) : null;
  // r13-gk1 (N187, SPEZ §8.3): a name longer than its field ends in „…“ at rest; with the focus the text scrolls in the field
  const webCut = Platform.OS === 'web' && !focused ? NAME_ELLIPSIS : null;
  // the field's frame: on the input itself, or (touch, `face`) on the view behind the 44-px input
  const frame = persistent ? [FIELD_FADE, { borderColor: focused ? theme.c.accent : theme.c.controlEdge, backgroundColor: theme.c.surface }, webRing] : null;
  const input = (
    <TextInput
      ref={ref}
      value={text}
      maxLength={40}
      onChangeText={(v) => {
        textRef.current = v;
        setText(v);
      }}
      onFocus={() => {
        focusedRef.current = true;
        setFocused(true);
      }}
      onBlur={() => {
        focusedRef.current = false;
        setFocused(false);
        if (persistent) save();
        else {
          // Wegtippen beendet nur das Umbenennen: derselbe Druck wählt kein Kasterl aus (D6)
          if (!done.current) markDismissPress();
          finish(true);
        }
      }}
      onSubmitEditing={() => (persistent ? ref.current?.blur() : finish(true))}
      onKeyPress={(e) => {
        if (e.nativeEvent.key !== 'Escape') return;
        if (persistent) {
          textRef.current = column.name;
          setText(column.name);
          ref.current?.blur();
        } else finish(false);
      }}
      accessibilityLabel={persistent ? `Spaltenname ${column.name}` : `Spalte ${column.name} umbenennen`}
      onLayout={onLayout}
      selectionColor={theme.c.accentLine}
      {...FIELD_MARK}
      style={[
        styles.name,
        styles.nameInput,
        NO_OUTLINE,
        persistent ? [styles.nameField, face ? styles.nameFieldTouch : frame, textInset === undefined ? null : { paddingLeft: textInset }] : null,
        { fontFamily: FONT.display, color: theme.c.ink },
        webCut,
      ]}
    />
  );
  if (!face) return input;
  return (
    <>
      <View style={[styles.faceRow, { left: face.left, right: face.right }]}>
        <View style={[styles.nameFace, frame]} />
      </View>
      {input}
    </>
  );
}

/** Web: the name field at rest ends a name that does not fit in „…“ (Chrome draws text-overflow in an unfocused input). */
const NAME_ELLIPSIS = { textOverflow: 'ellipsis' } as object;


/** The colour dot's action: the palette under the dot (a press, or a lifted press let go without travel – P12-B2). */
function openColorPalette(columnId: Id, dot: View | null): void {
  anchorOf(dot, (anchor, returnTo) => useColumnPopover.getState().show({ kind: 'color', columnId, anchor, returnTo }));
}

/** The X's action: the confirmation under the X – or, for the last visible column (lock), the hint why it stays. */
function pressRemove(columnId: Id, button: View | null, canRemove: boolean): void {
  if (!canRemove) {
    useAppStore.getState().showToast(LAST_COLUMN_REMOVE_HINT);
    return;
  }
  anchorOf(button, (anchor, returnTo) => useColumnPopover.getState().show({ kind: 'remove', columnId, anchor, returnTo }));
}

/** Edit mode: the colour dot as a button – it opens the palette (r12s/p12, req. 3; N024). */
function ColorDot({ column, theme, touch, hit, viewRef, onLayout }: { column: Column; theme: Theme; touch: boolean; hit: number; viewRef: RefObject<View | null>; onLayout: (e: LayoutChangeEvent) => void }) {
  const open = useColumnPopover((s) => s.request?.kind === 'color' && s.request.columnId === column.id);
  const onPress = () => {
    // the hand let go over the dot after a lift: the gesture acted already (a move, or the long tap opened the palette)
    if (columnDragBusy()) return;
    openColorPalette(column.id, viewRef.current);
  };
  return (
    <Pressable
      ref={viewRef}
      onPress={onPress}
      onLayout={onLayout}
      accessibilityRole="button"
      accessibilityLabel={`Farbe von „${column.name}“ ändern, jetzt ${CATEGORY[column.colorKey].label}`}
      {...HAS_POPUP_DIALOG}
      aria-expanded={open}
      // inside the name field's frame at its left (P12-B3/B4): the field starts where this area starts (negative margin), the area
      // lies over it; at the touch the face stands at the left of its 44 px, the rest of the area over the field's first text;
      // R14-GF3S-B1: as high as the field (one height in the head's row: 30 with the mouse, 44 at the touch)
      style={[styles.headButton, styles.overField, { width: hit, height: headRowHeight(touch), marginRight: -hit }, touch ? styles.faceStart : null]}
    >
      {({ hovered, pressed }: HoverState) => (
        <View style={[styles.dotFace, { backgroundColor: pressed ? theme.c.controlPressed : hovered || open ? theme.c.controlHover : 'transparent' }]}>
          <View style={[styles.dot, { backgroundColor: theme.cat(column.colorKey) }]} />
        </View>
      )}
    </Pressable>
  );
}

/**
 * Edit mode: X removes the column after a confirmation (ColumnRemoveDialog; r12s/p12, req. 1; N025
 *). The last visible column cannot be removed: a lock instead of the X, a press tells why.
 */
function RemoveButton({ column, theme, touch, canRemove, hit, overlap, viewRef, onLayout }: { column: Column; theme: Theme; touch: boolean; canRemove: boolean; hit: number; overlap: number; viewRef: RefObject<View | null>; onLayout: (e: LayoutChangeEvent) => void }) {
  const open = useColumnPopover((s) => s.request?.kind === 'remove' && s.request.columnId === column.id);
  // RN-Web 0.21 does not pass `title` through Pressable: a tooltip for the mouse on the element itself (like CalendarNav)
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = viewRef.current as unknown as HTMLElement | null;
    if (el) el.title = canRemove ? 'Spalte entfernen' : 'Letzte Spalte – bleibt';
  }, [canRemove, viewRef]);
  const onPress = () => {
    if (columnDragBusy()) return; // see ColorDot
    pressRemove(column.id, viewRef.current, canRemove);
  };
  return (
    <Pressable
      ref={viewRef}
      onPress={onPress}
      onLayout={onLayout}
      accessibilityRole="button"
      accessibilityLabel={canRemove ? `Spalte „${column.name}“ entfernen` : `Spalte „${column.name}“ ist die letzte und bleibt`}
      {...(canRemove ? HAS_POPUP_DIALOG : null)}
      aria-expanded={canRemove ? open : undefined}
      // at the touch the 44-px area reaches back over the field's right end (P12-B3), its face stands at the right; with the mouse
      // 4 px after the field; R14-GF3S-B1: as high as the field (30 with the mouse, 44 at the touch)
      style={[styles.headButton, styles.overField, { width: hit, height: headRowHeight(touch), marginLeft: touch ? -overlap : 4 }, touch ? styles.faceEnd : null]}
    >
      {({ hovered, pressed }: HoverState) => (
        <View style={[styles.removeFace, { backgroundColor: canRemove && (hovered || pressed || open) ? theme.c.badSoft : 'transparent' }]}>
          {canRemove ? <X size={14} color={hovered || pressed || open ? theme.c.bad : theme.c.muted} strokeWidth={2.2} /> : <Lock size={12} color={theme.c.muted} strokeWidth={2.2} />}
        </View>
      )}
    </Pressable>
  );
}

/** Keeps a control's span inside the head's inner view (onLayout) for the long tap's hit test (P12-B2). */
function noteSpan(spans: RefObject<HeadControlSpans>, key: HeadControl, e: LayoutChangeEvent): void {
  const { x, width } = e.nativeEvent.layout;
  spans.current = { ...spans.current, [key]: { x, width } };
}

interface HeadCellProps {
  column: Column;
  count: number;
  /** Slot among the shown columns, their number and the step between two slots (r12s/p12). */
  index: number;
  shownCount: number;
  left: number;
  width: number;
  theme: Theme;
  touch: boolean;
  editor: boolean;
  takeFocus: boolean;
  /** Inner padding in the edit mode: the part of the head that the „+“ fields beside it cover (editHeadPadding). */
  padLeft: number;
  padRight: number;
  /** The board scrolls sideways (r12s/p11): outside the edit mode a swipe on the head scrolls the board (touch-action). */
  sideways: boolean;
  /** The board's scroll area, its sideways scroll and client width – the edge band of a dragged head (r12s/p11). */
  scrollRef: AnimatedRef<Animated.ScrollView>;
  scrollRefX: AnimatedRef<Animated.ScrollView>;
  side: SideScroll | null;
  viewW: number;
  canRemove: boolean;
  /** This column's motion values and the drag's slots (columnMotion) – single SharedValues for the worklets. */
  shift: SharedValue<number>;
  lift: SharedValue<number>;
  from: SharedValue<number>;
  to: SharedValue<number>;
  cancelled: SharedValue<number>;
  /** This head is the one lifted (grabbing cursor in the web). */
  lifted: boolean;
  onLift: (id: Id) => void;
  /** The hand let go (also after Esc): a click right after it belongs to the drag. */
  onRelease: () => void;
  onDrop: (id: Id, from: number, to: number) => void;
  onRest: (id: Id) => void;
  /** The compartments row of the edit mode (r12fs/fs4): its height, fades and whether it takes presses; null = not shown. */
  slotsRow: SlotsRowProps | null;
}

/** What a head needs for its button in the compartments row (HeadSlotsButton). */
interface SlotsRowProps {
  height: number;
  modeFade: SharedValue<number>;
  liftFade: SharedValue<number>;
  interactive: boolean;
}

function HeadCell({ column, count, index, shownCount, left, width, theme, touch, editor, takeFocus, padLeft, padRight, sideways, scrollRef, scrollRefX, side, viewW, canRemove, shift, lift, from, to, cancelled, lifted, onLift, onRelease, onDrop, onRest, slotsRow }: HeadCellProps) {
  // Rechtsklick nur im Web mit feinem Zeiger: mouseButton filtert nur im Web/Android – auf iOS (iPad) feuerte der Tap bei
  // jedem Fingertipp und blendete die Spalte aus. `touch` ist genau die Negation von „Web && feiner Zeiger“.
  const rightClickEnabled = !touch;
  // Doppelklick bzw. Doppeltipp auf den Kopf: Namen direkt hier umbenennen (Design-Runde 9); im Bearbeitungsmodus sind die Köpfe
  // ohnehin Felder
  const editing = useColumnEdit((st) => st.editingId === column.id);
  const gesturesOff = editing || editor;
  const id = column.id;
  const step = columnStep(width);
  // r12s/p12: 1 = the press began inside the focused name field (web) – the pan fails, the field selects text
  const fieldPress = useSharedValue(0);
  // the target this head last sprang to while another column is dragged (no spring restarted for the same target)
  const target = useSharedValue(0);
  // P12-B2 (D4): the press point (window, and x inside the head's inner view) and the farthest travel from it – a lift let go on
  // its slot within TAP_SLOP_PX is a tap on the control under the finger
  const pressX = useSharedValue(0);
  const pressY = useSharedValue(0);
  const pressAt = useSharedValue(Number.NaN);
  const travel = useSharedValue(0);

  // r12s/p11 (requirement 1 „Rand-Verweilen auch waagrecht“, N025
  //): a lifted head held against the frozen KW pane or the right edge scrolls the board sideways with the card drag's
  // band (the same cubic zone, speed and start delay). The head stays under the hand – its offset is the hand's travel plus the
  // scroll since the lift – and the target follows. Single SharedValues; the frame callback runs only while this head is lifted.
  const { scrollX, scrollY } = useDragShared();
  /** The hand (page x), the scroll area's page x and the sideways offset at the lift, the hand's last travel, band entered at. */
  const handX = useSharedValue(0);
  const areaX = useSharedValue(0);
  const baseX = useSharedValue(0);
  const lastTx = useSharedValue(0);
  const edgeAt = useSharedValue(-1);
  /** 1 from the lift until the hand lets go (only on a board that scrolls sideways). */
  const edgeOn = useSharedValue(0);
  // r14-gf3 (requirement 6): one stable function – Reanimated unregisters a frame callback and registers it anew whenever the
  // function changes, and a head renders with every change of its column
  const onEdgeFrame = useCallback(
    (frame: FrameInfo) => {
      'worklet';
      if (edgeOn.value !== 1 || cancelled.value === 1 || from.value !== index || !side) return;
      const zone = touch ? AUTO_SCROLL.zoneTouch : AUTO_SCROLL.zoneMouse;
      const vmax = touch ? AUTO_SCROLL.vmaxTouch : AUTO_SCROLL.vmaxMouse;
      const v = sideAutoScrollVelocity(handX.value - areaX.value, side, viewW, zone, vmax);
      const st = autoScrollStep(edgeAt.value, v, frame.timestamp, AUTO_SCROLL.startDelayMs);
      if (st.enteredAt !== edgeAt.value) edgeAt.value = st.enteredAt;
      if (!st.active) return;
      const next = scrollStep(scrollX.value, v, frame.timeSincePreviousFrame ?? 16, maxScrollX(side, viewW));
      if (next === scrollX.value) return;
      scrollX.value = next;
      // natively the horizontal view inside the board's scroll view takes the sideways offset (SPLIT_AXES, P11-B9)
      if (SPLIT_AXES) scrollTo(scrollRefX, next, 0, false);
      else scrollTo(scrollRef, next, scrollY.value, false);
      const dx = clampColumnDrag(index, lastTx.value + next - baseX.value, shownCount, step);
      shift.value = dx;
      const t = columnDropIndex(index, dx, shownCount, step, to.value);
      if (t !== to.value) to.value = t;
    },
    [edgeOn, cancelled, from, index, side, touch, handX, areaX, viewW, edgeAt, scrollX, scrollY, scrollRef, scrollRefX, lastTx, baseX, shownCount, step, shift, to],
  );
  const edgeScroll = useFrameCallback(onEdgeFrame, false);
  const setEdgeActive = edgeScroll.setActive;
  useAnimatedReaction(
    () => edgeOn.value,
    (on, prev) => {
      if (prev !== null && on !== prev) scheduleOnRN(setEdgeActive, on === 1);
    },
    [setEdgeActive],
  );

  // the controls of the edit mode: refs for the popups' anchors, their spans inside the head for the long tap (onLayout)
  const dotRef = useRef<View>(null);
  const removeRef = useRef<View>(null);
  const fieldHandle = useRef<NameFieldHandle | null>(null);
  const spans = useRef<HeadControlSpans>({});
  const onDotLayout = useCallback((e: LayoutChangeEvent) => noteSpan(spans, 'dot', e), []);
  const onFieldLayout = useCallback((e: LayoutChangeEvent) => noteSpan(spans, 'field', e), []);
  const onRemoveLayout = useCallback((e: LayoutChangeEvent) => noteSpan(spans, 'remove', e), []);
  // a lifted press let go without travel (touch: held ≥ 250 ms; mouse: wobbled 4–9 px): what a tap there does – the browser's
  // own click after such a press is not relied on (Safari often sends none after a long press) and is dropped as a duplicate
  // (columnDragBusy)
  const longTapRef = useRef<(x: number) => void>(() => {});
  useLayoutEffect(() => {
    longTapRef.current = (x: number) => {
      const hit = headControlAt(x, spans.current);
      if (hit === 'dot') openColorPalette(column.id, dotRef.current);
      else if (hit === 'remove') pressRemove(column.id, removeRef.current, canRemove);
      else if (hit === 'field') fieldHandle.current?.focusAtEnd();
    };
  });
  const onLongTap = useCallback((x: number) => longTapRef.current(x), []);

  const doubleTap = useMemo(
    () =>
      Gesture.Tap()
        .enabled(!gesturesOff)
        // r14-gf5 (requirement 8): the hold is the limit – at the touch holding HEAD_LONG_PRESS_MS opens the column menu (longPress
        // below), a press that long is no part of a double tap
        .maxDuration(HEAD_LONG_PRESS_MS)
        .numberOfTaps(2)
        // echte Doppelklicks und Doppeltipps liegen oft über 300 ms auseinander (Systemwert 400–500 ms)
        .maxDelay(450)
        .maxDistance(24)
        .runOnJS(true)
        .onEnd((_e, ok) => {
          if (ok) useColumnEdit.getState().start(id);
        }),
    [id, gesturesOff],
  );
  const rightClick = useMemo(
    () =>
      Gesture.Tap()
        // während der Bearbeitung aus: Enter im Feld lief sonst über die Tastaturbehandlung von RNGH als Tap ein und öffnete
        // das Spalten-Menü (gemessen)
        .enabled(rightClickEnabled && !gesturesOff)
        .mouseButton(MouseButton.RIGHT)
        // r14-gf5 (requirement 8): no time limit – no hold competes with the right button (the long press is the touch's)
        .maxDuration(TAP_ANY_DURATION_MS)
        .runOnJS(true)
        .onEnd((e, ok) => {
          // Rechtsklick öffnet das Spalten-Menü (ausblenden erst nach Wahl – ein Fehlklick ließ sonst Spalten verschwinden)
          if (ok) useColumnMenu.getState().show({ columnId: id, x: e.absoluteX, y: e.absoluteY });
        }),
    [id, rightClickEnabled, gesturesOff],
  );
  // Touch: langes Halten öffnet das Spalten-Menü (Ausblenden erst nach Wahl – D10: nie durch das Halten selbst)
  const longPress = useMemo(
    () =>
      Gesture.LongPress()
        .enabled(touch && !gesturesOff)
        .minDuration(HEAD_LONG_PRESS_MS)
        .maxDistance(10)
        .runOnJS(true)
        .onStart((e) => {
          haptics.light();
          useColumnMenu.getState().show({ columnId: id, x: e.absoluteX, y: e.absoluteY });
        }),
    [id, touch, gesturesOff],
  );
  // r12s/p12: drag the head to reorder (edit mode only): mouse from 4 px, touch after holding 250 ms. The hand's offset and the
  // target slot live in SharedValues (no render per frame); the drop is the last target of onUpdate, never onEnd's position.
  const pan = useMemo(() => {
    const g = Gesture.Pan().enabled(editor && shownCount > 1);
    // the hold comes last (r14-gf2: liftAfterHold – natively the shared hold gesture, in the web Gesture Handler's own)
    if (!touch) g.minDistance(GESTURE.mouseMinDistance);
    const built = g
      .onTouchesDown((_e, manager) => {
        'worklet';
        // text selection in the focused field, or another column already lifted (second finger)
        if (fieldPress.value === 1 || from.value >= 0) manager.fail();
      })
      .onBegin((e) => {
        'worklet';
        pressX.value = e.absoluteX;
        pressY.value = e.absoluteY;
        pressAt.value = e.x;
        travel.value = 0;
      })
      .onStart(() => {
        'worklet';
        cancelled.value = 0;
        target.value = 0;
        from.value = index;
        to.value = index;
        lift.value = 1;
        // the edge band (r12s/p11): where the scroll area lies and how far it was scrolled when the head was lifted
        baseX.value = scrollX.value;
        handX.value = pressX.value;
        lastTx.value = 0;
        edgeAt.value = -1;
        if (side) {
          const m = measure(scrollRef);
          areaX.value = m ? m.pageX : 0;
          edgeOn.value = 1;
        }
        scheduleOnRN(onLift, id);
      })
      .onUpdate((e) => {
        'worklet';
        if (cancelled.value === 1 || from.value !== index) return;
        // from the press point (translationX counts from the activation in the web)
        travel.value = farthestTravel(travel.value, e.absoluteX - pressX.value, e.absoluteY - pressY.value);
        // the hand's travel plus what the board scrolled under it since the lift (r12s/p11; 0 without sideways scroll)
        handX.value = e.absoluteX;
        lastTx.value = e.translationX;
        const dx = clampColumnDrag(index, e.translationX + scrollX.value - baseX.value, shownCount, step);
        shift.value = dx;
        const t = columnDropIndex(index, dx, shownCount, step, to.value);
        if (t !== to.value) to.value = t;
      })
      .onEnd((e, success) => {
        'worklet';
        edgeOn.value = 0;
        scheduleOnRN(onRelease);
        if (cancelled.value === 1 || from.value !== index) return;
        // cancelled by the system (no success): back to the source, the others spring back with it
        const t = success ? to.value : index;
        // D4 (P12-B2): lifted and let go on its slot without travel is a tap – it springs home and acts like one
        const tap = success && liftReleaseIsTap(travel.value, index, t, TAP_SLOP_PX);
        if (t !== to.value) to.value = t;
        if (tap) scheduleOnRN(onLongTap, pressAt.value);
        shift.value = withSpring((t - index) * step, { ...SPRINGS.drop, velocity: clampVelocity(e.velocityX) }, (finished) => {
          'worklet';
          if (!finished) return;
          if (t === index) {
            lift.value = 0;
            from.value = -1;
            to.value = -1;
            scheduleOnRN(onRest, id);
          } else scheduleOnRN(onDrop, id, index, t);
        });
      })
      .onFinalize(() => {
        'worklet';
        // a press inside the focused field blocked only this gesture – the next press elsewhere on the head drags again
        fieldPress.value = 0;
        edgeOn.value = 0;
      });
    // r14-gf2 (GF2 requirement 2): at touch the hold lifts the head (its menu's long press waits longer and loses the race)
    return touch ? liftAfterHold(built, GESTURE.holdMs, 'column-head') : built;
  }, [editor, shownCount, touch, fieldPress, from, to, cancelled, target, lift, shift, pressX, pressY, pressAt, travel, index, step, id, onLift, onRelease, onDrop, onRest, onLongTap, scrollRef, side, scrollX, handX, areaX, baseX, lastTx, edgeAt, edgeOn]);
  const gesture = useMemo(() => Gesture.Race(pan, rightClick, doubleTap, longPress), [pan, rightClick, doubleTap, longPress]);

  // the others move out of the way (r12s/p12): each head springs its own column to its offset for the current target – one
  // reaction per head, inputs `from` and `to` only (they change on lift, on a new target and at the end, never per frame)
  useAnimatedReaction(
    () => (from.value < 0 ? -1 : from.value * 64 + to.value),
    (code, prev) => {
      if (code === prev) return;
      if (code < 0) {
        target.value = 0;
        return;
      }
      const f = Math.floor(code / 64);
      if (f === index) return;
      const next = columnShiftFor(index, f, code % 64, step);
      if (next === target.value) return;
      target.value = next;
      shift.value = withSpring(next, tunedReflowSpring());
    },
    [index, step],
  );

  // lifted: above the other heads, a soft shadow, edges in accent like the cells below (colours as strings, not the theme)
  const restEdge = theme.c.laneEdge;
  const liftEdge = theme.c.accent;
  const placeStyle = useAnimatedStyle(() => ({
    zIndex: lift.value === 1 ? 4 : 0,
    borderLeftColor: lift.value === 1 ? liftEdge : restEdge,
    borderRightColor: lift.value === 1 ? liftEdge : restEdge,
    borderTopColor: lift.value === 1 ? liftEdge : restEdge,
    transform: [{ translateX: shift.value }],
  }));
  const shadowStyle = useAnimatedStyle(() => ({ opacity: lift.value }));
  const pad = editor ? { left: padLeft, right: padRight } : null;
  const ctl = editHeadControls(touch, padLeft);
  const headTouch = sideways && !editor ? PAN_BOTH : 'none';
  // r13-kb1 Nachbesserung (R13-KB1-B1): the name's start and its glide live here – the key below remounts the content (and the
  // glide in it) when the mode switches on a sideways board
  const nameStart = editor ? editNameStart(touch, padLeft) : HEAD_NAME_START;
  const nameGlide = useRef<NameGlideMemo>({ start: nameStart, glide: null });
  const headRef = useCallback((node: View | null) => registerColumnHead(id, node), [id]);
  return (
    <Animated.View style={[styles.col, HEAD_SLIDE, { left, width, backgroundColor: theme.c.lane, borderBottomColor: theme.c.border }, placeStyle]} {...headMark(id)}>
      <Animated.View style={[styles.liftShadow, NO_POINTER, { boxShadow: theme.c.shadow2 }, shadowStyle]} />
      {/* r14-kg1 (ME15): the head's rectangle for the windows the column menu opens under it (columnHeadViews) */}
      <View ref={headRef} style={[StyleSheet.absoluteFill, NO_POINTER]} />
      {/* web touch (r12s/p11, P11-B1): outside the edit mode a swipe on the head scrolls the board in both axes – its long press
          (menu) and double tap (rename) stay, the browser takes the pan; in the mode the head is held to be dragged (none). Keyed
          by it: RNGH writes the touch-action into the view only when its handlers start */}
      <GestureDetector key={headTouch} gesture={gesture} enableContextMenu={false} userSelect="none" touchAction={headTouch}>
        {/* Pressable nur für den Hover-Zustand, kein eigener Tab-Halt: der Kopf selbst tut nichts – im Web tabIndex -1 */}
        <Pressable
          style={[styles.colInner, pad ? styles.colInnerEdit : null, editor ? (lifted ? GRABBING : GRAB) : null, { backgroundColor: theme.c.lane }]}
          accessibilityLabel={`Spalte ${column.name}, ${count} offen`}
          tabIndex={Platform.OS === 'web' ? -1 : undefined}
        >
          {/* r13-kb1 (KB1-E2): the row glides into place when the name's start changes – at the touch 16 px between the mode and
              outside it; it fills the head in the mode, so the spans of dot, field and X (onLayout) stay in the head's coordinates */}
          <ColumnNameGlide
            start={nameStart}
            touch={touch}
            memoRef={nameGlide}
            style={[styles.nameRow, pad ? { paddingLeft: pad.left, paddingRight: pad.right, gap: 0 } : null]}
            // the count gives the name room in the edit mode (the confirmation of the X names it)
            trailing={editor ? undefined : <Text style={[styles.count, { fontFamily: FONT.mono, color: theme.c.muted }]}>{count}</Text>}
          >
            {editor ? <ColorDot column={column} theme={theme} touch={touch} hit={ctl.dotHit} viewRef={dotRef} onLayout={onDotLayout} /> : <View style={[styles.square, { backgroundColor: theme.cat(column.colorKey) }]} />}
            {editor ? (
              <ColumnNameInput
                column={column}
                theme={theme}
                persistent
                takeFocus={takeFocus}
                fieldPress={fieldPress}
                handle={fieldHandle}
                onLayout={onFieldLayout}
                textInset={ctl.textInset}
                // R14-GF3S-B1: at the touch the frame from the field's start (the dot's area) to the X's visible slot
                face={touch && pad ? { left: pad.left, right: pad.right + ctl.removeHit - ctl.removeOverlap } : undefined}
              />
            ) : editing ? (
              <ColumnNameInput column={column} theme={theme} />
            ) : (
              <Text numberOfLines={1} style={[styles.name, { fontFamily: FONT.display, color: theme.c.ink }]}>
                {column.name}
              </Text>
            )}
            {editor ? <RemoveButton column={column} theme={theme} touch={touch} canRemove={canRemove} hit={ctl.removeHit} overlap={ctl.removeOverlap} viewRef={removeRef} onLayout={onRemoveLayout} /> : null}
          </ColumnNameGlide>
        </Pressable>
      </GestureDetector>
      {/* the compartments row (r12fs/fs4): this column's button right under the head – it rides with the column, Tab reaches it
          after the X; outside the head's gesture (a press on it neither drags nor renames the column) */}
      {slotsRow ? (
        <HeadSlotsButton
          column={column}
          theme={theme}
          width={width}
          height={slotsRow.height}
          top={HEAD_H - 1}
          modeFade={slotsRow.modeFade}
          liftFade={slotsRow.liftFade}
          colLift={lift}
          interactive={slotsRow.interactive}
        />
      ) : null}
    </Animated.View>
  );
}

/**
 * Schmales hohes „+“-Feld im Bearbeitungsmodus: legt an dieser Stelle eine Spalte an (gestrichelt wie „+ Element“); am Touch 44 px.
 * r12s/p12: it fades out while a column is dragged (from ≥ 0; its mapper runs at the lift and at the end only) and takes no
 * pointer then.
 */
function InsertSlot({ left, width, theme, label, from, dragging, onPress }: { left: number; width: number; theme: Theme; label: string; from: SharedValue<number>; dragging: boolean; onPress: () => void }) {
  const fadeStyle = useAnimatedStyle(() => ({ opacity: from.value >= 0 ? 0 : 1 }));
  return (
    <Animated.View style={[styles.slotPlace, SLOT_MOTION, { left, width, pointerEvents: dragging ? 'none' : 'auto' }, fadeStyle]}>
      <Pressable
        onPress={onPress}
        hitSlop={{ left: 4, right: 4, top: 6, bottom: 6 }}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={({ hovered, pressed, focused }: HoverState) => [
          styles.slot,
          FIELD_FADE,
          {
            borderColor: hovered || focused ? theme.c.accent : theme.c.controlEdge,
            backgroundColor: pressed ? theme.c.accentSoft : hovered ? theme.c.controlHover : theme.c.surface,
          },
        ]}
      >
        {({ hovered }: HoverState) => <Plus size={14} color={hovered ? theme.c.accent : theme.c.ink2} strokeWidth={2.2} />}
      </Pressable>
    </Animated.View>
  );
}

/**
 * Spalte an Position `visibleIndex` (unter den gezeigten) einfügen: die neue Spalte steht vor der gezeigten Spalte dort. Bei acht
 * Spalten legt der Store nichts an und meldet „Höchstens 8 Spalten“ (D16); sonst bekommt das neue Feld den Fokus.
 */
function insertColumn(visibleColumns: Column[], visibleIndex: number): void {
  const s = useAppStore.getState();
  const sorted = [...s.columns].sort(byOrderThenId);
  const before = visibleColumns[visibleIndex];
  // hinter die letzte gezeigte Spalte (nicht hinter ausgeblendete, die dahinter in der Reihenfolge stehen)
  const lastShown = visibleColumns[visibleColumns.length - 1];
  const at = before ? sorted.findIndex((c) => c.id === before.id) : lastShown ? sorted.findIndex((c) => c.id === lastShown.id) + 1 : sorted.length;
  s.addColumn(at < 0 ? sorted.length : at);
}

function ColumnHeaderImpl({ columns, counts, cellX, columnWidth, kwWidth, margin, touch, theme, scrollAreaH, currentRow, currentLabel, onCurrentWeek, currentWeekFocus, weekInView, onPickWeek, scrollEndReserve, motion, onColumnDrop, frozen, scrollRef, scrollRefX, side, viewW, headRoom }: ColumnHeaderProps) {
  // nur den einen SharedValue fangen (CLAUDE.md Regel 3): Schatten, sobald das Board nicht mehr ganz oben steht
  const { scrollY } = useDragShared();
  const shadowStyle = useAnimatedStyle(() => ({ opacity: scrollY.value > 2 ? 1 : 0 }));
  const editor = useColumnsEditor((s) => s.active);
  const focusId = useColumnsEditor((s) => s.focusId);

  // ── the compartments row (r12fs/fs4, HeadSlotsRow) ──
  // it fades in and out with the mode (opacity only, nothing moves) and stays mounted while it fades out (`lingering`, adjusted
  // during the render that sees the mode end); the lift's fade is written by the band while it is mounted
  const modeFade = useSharedValue(0);
  const liftFade = useSharedValue(1);
  const [seenEditor, setSeenEditor] = useState(editor);
  const [lingering, setLingering] = useState(false);
  if (seenEditor !== editor) {
    setSeenEditor(editor);
    setLingering(!editor);
  }
  useEffect(() => {
    modeFade.value = withTiming(editor ? 1 : 0, { duration: CURRENT_WEEK_FADE_MS });
  }, [editor, modeFade]);
  useEffect(() => {
    if (!lingering) return;
    const t = setTimeout(() => setLingering(false), CURRENT_WEEK_FADE_MS);
    return () => clearTimeout(t);
  }, [lingering]);
  const rowH = touch ? SLOTS_ROW_H_TOUCH : SLOTS_ROW_H_MOUSE;
  const slotsRow = useMemo(() => (editor || lingering ? { height: rowH, modeFade, liftFade, interactive: editor } : null), [editor, lingering, rowH, modeFade, liftFade]);
  // r14-gl3 part E (DS-1, mock-up wochenboard-Z5): the row takes room below the strip (`room`, a spacer after it) – the board moves
  // down by its height, so „KW“ and every title of the first week stay whole; before, the row lay over the first week. The room
  // comes with the mode and goes when the row has faded out (a jump each, no glide: nothing moves while the row fades)
  const room = slotsRow ? rowH : 0;
  useLayoutEffect(() => {
    if (headRoom) headRoom.value = room;
  }, [headRoom, room]);
  // the last visible column cannot be removed (r12s/p12, req. 1) – counted over the store, not the shown ones
  const visibleCount = useAppStore((s) => s.columns.filter((c) => !s.settings.hiddenColumnIds.includes(c.id)).length);
  const columnCount = useAppStore((s) => s.columns.length);

  // Bearbeitungsmodus verlassen: Esc (außerhalb eines Feldes – im Feld setzt Esc nur das Feld zurück) und Klick außerhalb der
  // Köpfe (nur Web); beim Abbau des Boards (Ansichtswechsel) endet er ebenfalls.
  useEffect(() => {
    if (!editor || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if ((document.activeElement as HTMLElement | null)?.dataset?.colinput) return; // das Feld verwirft nur seine Eingabe
      e.stopPropagation();
      e.preventDefault();
      useColumnsEditor.getState().setActive(false);
    };
    const leave = () => {
      // das offene Feld zuerst verlassen: sein onBlur speichert den Namen, bevor die Felder abgebaut werden
      (document.activeElement as HTMLElement | null)?.blur?.();
      useColumnsEditor.getState().setActive(false);
      // Wegtippen beendet nur den Modus – derselbe Druck öffnet keine Details (Befund ipad-hoch-stift-wegtippen-oeffnet-details)
      markDismissPress();
    };
    // touch (r12s/p11, N025): a press outside that becomes a
    // swipe scrolls the board and keeps the mode – only a tap outside leaves it, decided when the finger lets go (the browser
    // cancels the pointer of a press it scrolls with; a press that travelled TAP_SLOP_PX is no tap either). The mouse leaves at
    // the press, as before.
    let touchPress: { id: number; x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      touchPress = null;
      const target = e.target as HTMLElement | null;
      // heads, „+“ fields, the button „Bearbeiten“, the undo buttons, the palette and the confirmation belong to the mode; so does
      // the toast (its „Rückgängig“ after removing or moving a column); r12fs/fs5 (Anf. 7, W7): the view track of the topbar
      // (`data-viewswitch`) – a switch parks the mode with the board and brings it back (viewMemory.ts), it does not end it
      if (target?.closest?.('[data-coleditor], [data-viewswitch], [role="alert"]')) return;
      // a press on a scroll bar (r12s/p11: the board's, sideways to the last column and its „+ am Ende“) is no click outside:
      // the bar lies beyond the client box of an element that scrolls
      const scrolls = !!target && (target.scrollWidth > target.clientWidth || target.scrollHeight > target.clientHeight);
      if (target && scrolls && (e.offsetX >= target.clientWidth || e.offsetY >= target.clientHeight)) return;
      if (e.pointerType === 'touch') {
        touchPress = { id: e.pointerId, x: e.clientX, y: e.clientY };
        return;
      }
      leave();
    };
    const onUp = (e: PointerEvent) => {
      const press = touchPress;
      touchPress = null;
      if (!press || press.id !== e.pointerId) return;
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) >= TAP_SLOP_PX) return;
      leave();
    };
    const onCancel = (e: PointerEvent) => {
      if (touchPress?.id === e.pointerId) touchPress = null;
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
    };
  }, [editor]);
  useEffect(() => () => useColumnsEditor.getState().setActive(false), []);
  // the palette and the confirmation close with the mode
  useEffect(() => {
    if (!editor) useColumnPopover.getState().hide();
  }, [editor]);

  // ── column drag (r12s/p12) ──
  const [dragging, setDragging] = useState<Id | null>(null);
  /** The dragged column (written in the callbacks only) and the shown ids for the drop (written after each commit). */
  const draggingRef = useRef<Id | null>(null);
  const shownRef = useRef<Id[]>([]);
  useLayoutEffect(() => {
    shownRef.current = columns.map((c) => c.id);
  });
  const onLift = useCallback((id: Id) => {
    draggingRef.current = id;
    setDragging(id);
    noteColumnDrag('lift');
    useColumnPopover.getState().hide();
    haptics.light();
  }, []);
  const onRest = useCallback(() => {
    draggingRef.current = null;
    setDragging(null);
    noteColumnDrag('rest');
  }, []);
  const onRelease = useCallback(() => noteColumnDrag('release'), []);
  const onDrop = useCallback(
    (id: Id, _from: number, to: number) => {
      onRest();
      haptics.light();
      onColumnDrop(id, to, shownRef.current);
    },
    [onColumnDrop, onRest],
  );
  // Esc while dragging: back to the source – the dragged column springs home, the others follow `to` back to their places
  const cancelDrag = useCallback(() => {
    const id = draggingRef.current;
    if (!id) return;
    const { shift, lift } = motion.of(id);
    const { from, to, cancelled } = motion;
    cancelled.value = 1;
    to.value = from.value;
    shift.value = withSpring(0, { ...SPRINGS.drop, velocity: 0 }, (finished) => {
      'worklet';
      if (!finished) return;
      lift.value = 0;
      from.value = -1;
      to.value = -1;
      scheduleOnRN(onRest);
    });
  }, [motion, onRest]);
  // while a head is lifted: Esc cancels, the other shortcuts rest (like a card drag)
  useGestureKeyLock(dragging !== null, cancelDrag);

  const webMark = (Platform.OS === 'web' ? { dataSet: { coleditor: '1' } } : {}) as object;
  // r12s/p11: no field begins under the frozen KW pane (P11-B4)
  // r14-bf (P09): the last field ends where the content does for the eye, not under the scroll bar's lane
  const slots = editor ? insertSlotRects(touch, margin, cellX, columnWidth, frozen ? kwWidth : 0, frozen ? undefined : viewW) : [];
  // corner: "WOCHE" while the current week is in view, otherwise the button "Aktuelle KW ↑/↓" (r12s/p06); in view but not aligned
  // the small button „ausrichten“ (r13-g13); in the edit mode the mode's name. Frozen (r12s/p11) only the KW column's width: the
  // margin beside it scrolls with the first „+“ field.
  const corner = (
    <CurrentWeekCorner
      theme={theme}
      kwWidth={kwWidth}
      margin={frozen ? 0 : margin}
      top={HEAD_GAP}
      height={HEAD_H}
      scrollAreaH={scrollAreaH}
      currentRow={currentRow}
      currentLabel={currentLabel}
      touch={touch}
      editing={editor}
      onPress={onCurrentWeek}
      focusAfterHide={currentWeekFocus}
      endReserve={scrollEndReserve}
      weekInView={weekInView}
      onPickWeek={onPickWeek}
    />
  );
  // the compartments row (r12fs/fs4): the band behind the buttons, and its name „Fächer“ in the KW column – in the frozen pane while
  // the board scrolls sideways (the buttons slide under it like the heads under the corner), else beside the band's start
  const band = slotsRow ? <SlotsRowBand theme={theme} top={COLUMN_HEADER_H} height={rowH} modeFade={modeFade} liftFade={liftFade} interactive={editor} /> : null;
  const rowLabel = slotsRow ? <SlotsRowLabel theme={theme} top={COLUMN_HEADER_H} width={kwWidth} height={rowH} narrow={kwWidth < KW_NARROW_BELOW} modeFade={modeFade} liftFade={liftFade} interactive={editor} /> : null;
  const heads = columns.map((col, i) => {
    const v = motion.of(col.id);
    const pad = editHeadPadding(touch, i, cellX, columnWidth, slots);
    return (
      <HeadCell
        key={col.id}
        column={col}
        count={counts[col.id] ?? 0}
        index={i}
        shownCount={columns.length}
        left={cellX[i]}
        width={columnWidth}
        theme={theme}
        touch={touch}
        editor={editor}
        takeFocus={focusId === col.id}
        padLeft={pad.left}
        padRight={pad.right}
        sideways={frozen}
        scrollRef={scrollRef}
        scrollRefX={scrollRefX}
        side={side}
        viewW={viewW}
        canRemove={canRemoveColumn(false, visibleCount, columnCount)}
        shift={v.shift}
        lift={v.lift}
        from={motion.from}
        to={motion.to}
        cancelled={motion.cancelled}
        lifted={dragging === col.id}
        onLift={onLift}
        onRelease={onRelease}
        onDrop={onDrop}
        onRest={onRest}
        slotsRow={slotsRow}
      />
    );
  });
  const insertSlots =
    editor && columns.length > 0 ? (
      <>
        {columns.map((col, i) => (
          <InsertSlot
            key={`slot-${col.id}`}
            left={slots[i].left}
            width={slots[i].width}
            theme={theme}
            label={`Spalte einfügen vor ${col.name}`}
            from={motion.from}
            dragging={dragging !== null}
            onPress={() => insertColumn(columns, i)}
          />
        ))}
        <InsertSlot
          key="slot-end"
          left={slots[columns.length].left}
          width={slots[columns.length].width}
          theme={theme}
          label="Spalte am Ende einfügen"
          from={motion.from}
          dragging={dragging !== null}
          onPress={() => insertColumn(columns, columns.length)}
        />
      </>
    ) : null;
  return (
    <>
      <View style={[styles.wrap, { backgroundColor: theme.c.ground }]} {...webMark}>
        <Animated.View style={[styles.shadow, NO_POINTER, { boxShadow: theme.c.stickyShadow }, room > 0 ? { bottom: -room } : null, shadowStyle]} />
        {frozen && !SPLIT_AXES ? (
          <View style={[FROZEN_CORNER, { width: kwWidth, backgroundColor: theme.c.ground }]}>
            {corner}
            {rowLabel}
          </View>
        ) : frozen ? null : (
          corner
        )}
        {band}
        {frozen ? null : rowLabel}
        {SPLIT_AXES ? (
          // natively the heads and „+“ fields slide with the lanes by −scrollX (P11-B9); one stable strip, sideways or not
          <NativeHeadSlide width={Math.max(viewW, side?.contentWidth ?? 0)}>
            {heads}
            {insertSlots}
          </NativeHeadSlide>
        ) : (
          <>
            {heads}
            {insertSlots}
          </>
        )}
        {/* natively, while the board scrolls sideways: the corner as the frozen pane above the sliding heads, opaque, the KW column's width */}
        {frozen && SPLIT_AXES ? (
          <View style={[styles.nativeCorner, { width: kwWidth, backgroundColor: theme.c.ground }]}>
            {corner}
            {rowLabel}
          </View>
        ) : null}
        {editor ? <ColumnColorPalette /> : null}
        {editor ? <ColumnRemoveDialog /> : null}
        {editor ? <ColumnSlotsDialog /> : null}
      </View>
      {/* r14-gl3 part E (DS-1): the compartments row's room – the row itself lies over it from the strip above (zIndex 2) */}
      {room > 0 ? <View style={[styles.room, { height: room, backgroundColor: theme.c.ground }]} {...ROOM_MARK} /> : null}
    </>
  );
}

/** memo: beim Heben eines Kasterls rendert das Board neu (Ghost-Zustand) – die Köpfe bleiben dabei unberührt. */
export const ColumnHeader = memo(ColumnHeaderImpl);

const styles = StyleSheet.create({
  // zIndex: der Schatten liegt über dem Inhalt darunter
  wrap: { height: COLUMN_HEADER_H, flexDirection: 'row', alignItems: 'center', zIndex: 2 },
  // r14-gl3 part E (DS-1): the compartments row's room under the strip (its band and buttons lie over it)
  room: { alignSelf: 'stretch', zIndex: 1 },
  // Streifen höher als 2 × |Spread| des stickyShadow (−8 px), sonst zeichnet boxShadow nichts (12 px ergaben −4 px Form)
  shadow: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 24 },
  // the head's box: lane paper with its edges, placed and moved as one (r12s/p12: offset, lift)
  col: { position: 'absolute', top: HEAD_GAP, bottom: 0, borderTopWidth: 0, borderLeftWidth: 1, borderRightWidth: 1, borderBottomWidth: 1 },
  colInner: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingRight: 6, gap: 8 },
  // edit mode: the gliding row carries the padding beside the „+“ fields (editHeadPadding)
  colInnerEdit: { paddingRight: 0, gap: 0 },
  // the square and the name (in the mode: dot, field, X) – the part that glides (r13-kb1); the count stays outside it
  nameRow: { flex: 1, minWidth: 0, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', paddingLeft: 12, gap: 8 },
  liftShadow: { position: 'absolute', left: -1, right: -1, top: -1, bottom: -1 },
  square: { width: 8, height: 8, borderRadius: RADIUS.part },
  name: { fontSize: TYPE.control, lineHeight: LINE.control, letterSpacing: TRACKING.display, flexShrink: 1 },
  nameInput: { flex: 1, minWidth: 0, padding: 0, margin: 0, borderWidth: 0, backgroundColor: 'transparent' },
  // Bearbeitungsmodus: eindeutig ein Feld – Rand, Fläche, 30 px hoch
  nameField: { height: NAME_FIELD_H, paddingHorizontal: 8, borderWidth: 1, borderRadius: RADIUS.control },
  // R14-GF3S-B1: at the touch the input is the whole 44-px target without a frame of its own (its border stays, transparent, so
  // the text keeps its place); the frame is the face behind it, 30 px high and centred in the head. Positioned (web): an input
  // without a position is painted before the positioned face, which hid the name
  nameFieldTouch: { height: TOUCH_TARGET_MIN, borderColor: 'transparent', position: 'relative' },
  faceRow: { position: 'absolute', top: 0, bottom: 0, justifyContent: 'center', pointerEvents: 'none' },
  nameFace: { height: NAME_FIELD_H, borderWidth: 1, borderRadius: RADIUS.control },
  count: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, fontVariant: ['tabular-nums'], marginLeft: 'auto' },
  headButton: { alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  // edit mode (P12-B3/B4): the dot's and the X's hit areas lie over the name field, above it
  overField: { zIndex: 2 },
  faceStart: { alignItems: 'flex-start', paddingLeft: 2 },
  faceEnd: { alignItems: 'flex-end', paddingRight: 4 },
  // r14-fm1 (DURCHSICHT §3 Widerspruch 8): the dot's face stays a circle – as a square it would cover the field's left edge
  dotFace: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 10, height: 10, borderRadius: RADIUS.part },
  // Widerspruch 9: the X stands beside the field, not in it – a control's corner
  removeFace: { width: 22, height: 22, borderRadius: RADIUS.control, alignItems: 'center', justifyContent: 'center' },
  slotPlace: { position: 'absolute', top: HEAD_GAP, height: HEAD_H, zIndex: 3 },
  slot: { flex: 1, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderStyle: 'dashed', borderRadius: RADIUS.control },
  // natively (r12s/p11): the strip of heads and „+“ fields that slides sideways, and the frozen corner above it
  slide: { position: 'absolute', left: 0, top: 0, bottom: 0, pointerEvents: 'box-none' },
  nativeCorner: { position: 'absolute', left: 0, top: 0, bottom: 0, zIndex: 5 },
});
