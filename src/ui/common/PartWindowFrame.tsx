// The frame of the windows that stand beside what opened them (r14-ko, taken out of ColumnPartWindow.tsx so the time ranges' window
// has the very same build; Auftrag runde14-1.1-marke-1 Paket KO, KE4 „Es öffnet den vorhandenen Editor daneben … Keine neue Bauart“):
// the title row, a list that scrolls under a fixed head, the footer „Fertig“, the sheet at the phone, the place beside the details or
// the calendar's tray, the on-screen keyboard, the toast over the scrim. What it holds – compartments, categories (ColumnPartWindow)
// or time ranges (TimeRangeWindow) – comes as `children`, built from the frame's head, scroll and footer.
// - under its trigger (`anchor`, the board's edit mode), placed with its measured height (P13-B8), moved up as far as needed in a low
//   window (R13-U10-B1); footer „Fertig“;
// - a sheet at the bottom edge over the full width (`sheet`, the phone), with „Schließen“ in its title row, the page dimmed behind it;
//   it rises over the on-screen keyboard while a field has the focus – natively whenever the keyboard is up (it comes only for a field
//   of this modal, R13-FK1-B1), and natively its list scrolls the focused field back into view when the risen sheet's list gets lower
//   or a new entry lengthens it (sheetRevealY; the web's focus does that itself);
// - beside a panel (`element`, r14-kf E33): by the menus' rule at the panel's rectangle. It moves up as it grows, its list scrolls only
//   once it fills the room from the head to the bottom edge (R14-KR2-G1), and its toast stands over it.
// Keyboard and focus as the other popups (popupFocus): Esc closes – a field reverts its draft first –, the trigger gets the focus back;
// `useEscape` is the escape stack of the place (the app's or the settings'). Natively Android's back button closes it.
// `embedded` (r14-ko, the sheet „Verschieben nach“): inside another window's Modal – no Modal and no dimming of its own, so natively
// no second modal is presented over the first.

import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { type LayoutChangeEvent, Modal, type NativeScrollEvent, type NativeSyntheticEvent, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text, TextInput } from '@/ui/common/AppText';
import { SCROLL_AREA } from '@/ui/common/scrollArea';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { partWindowAtElement, partWindowReserve, sheetRevealY } from '@/core/layout/columnEditor';
import { type AnchorRect, type ElementRoom, MENU_EDGE, placeMenuAtAnchor, sheetSpan } from '@/core/layout/menuPlacement';
import { toastBesideSheet } from '@/core/layout/moveSheet';
import { topbarHeight } from '@/core/layout/topbarFit';
import { usePopupFocus } from '@/ui/board/popupFocus';
import { Chip } from '@/ui/common/Chip';
import { useScrimGuard } from '@/ui/common/ghostClickShield';
import { isTouchPointer } from '@/ui/common/IconButton';
import { useKeyboardInset } from '@/ui/common/keyboardInset';
import { ALL_ORIENTATIONS } from '@/ui/common/platformProps';
import { Scrim } from '@/ui/common/Scrim';
import { TOAST_DEFAULT_BOTTOM, toastBox, WindowToast } from '@/ui/common/ToastCard';
import { useHeightChange } from '@/ui/common/useHeightChange';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';

/** The window's width beside what opened it (the compartments and categories; the time ranges choose theirs). */
export const PART_WINDOW_WIDTH = 380;
/**
 * Height for the placement before the panel is measured (title, a few rows, the chips). Measured, the panel is placed again before
 * the paint (P13-B8: placed above its field by the estimate, it covered the field that opened it); grown past the room below its
 * button it moves up as far as needed, and at its maxHeight its list scrolls under the head and the footer.
 */
const HEIGHT = 300;
/** The sheet: its distance from the screen's sides and bottom, and the strip of the page left above it. */
const SHEET_INSET = 8;
const SHEET_TOP_GAP = 48;
/** Web: the sheet's mark for the tests. */
const SHEET_MARK = (Platform.OS === 'web' ? { dataSet: { partsheet: '1' } } : {}) as object;

/**
 * Where the window stands: under its trigger (`anchor`, the board's edit mode), as the phone's sheet (`sheet`), or – r14-kf (E33),
 * the details' links – at the details' rectangle by the menus' rule (`element`: under, over, beside them, never on them). `at` (r14-ko):
 * in the place of a sheet that steps aside (its left and top edge; `top`: the room begins there, under the head bar).
 */
export type PartPlacement = { kind: 'anchor'; anchor: AnchorRect } | { kind: 'sheet' } | { kind: 'element'; element: AnchorRect; room?: ElementRoom; near?: AnchorRect } | { kind: 'at'; place: AnchorRect; top: number };

/** What the frame gives its content to build from. */
export interface PartFrameParts {
  /** The title row and, under it, the content's own head (its „+“). */
  head: (add: ReactNode) => ReactNode;
  /** The list that scrolls under the head. */
  scroll: (body: ReactNode) => ReactNode;
  /** „Fertig“ (not in the sheet) with the dangerous action at its left. */
  footer: (danger: ReactNode) => ReactNode;
}

export interface PartWindowFrameProps {
  /** The heading; it names the dialog. */
  title: string;
  titleId: string;
  /** What the press beside closes („Kategorien“): the native name of that layer. */
  scrimName: string;
  /** Accessible name of the sheet's „Schließen“. */
  closeName: string;
  placement: PartPlacement;
  /** Web: the trigger, which gets the focus back when the window closes. */
  returnTo: HTMLElement | null;
  onClose: () => void;
  /** The escape-layer hook of the place (stable for the component's life). */
  useEscape: (active: boolean, onEscape: () => void) => void;
  /** Beside its trigger: as wide as this (default PART_WINDOW_WIDTH). */
  width?: number;
  /** Web: what takes the first focus (a selector inside the window). */
  initial: string;
  /** Web: marks on the window and the layer beside it (the edit mode's EDITOR_MARK). */
  mark?: object;
  /** Inside another window's Modal (see the file's head). */
  embedded?: boolean;
  /** Not drawn yet (its place is measured again in a moment); it has its focus already. */
  settling?: boolean;
  children: (parts: PartFrameParts) => ReactNode;
}

/** Web: is the focus in a text field inside `panel`? (the sheet then rises over the on-screen keyboard) */
function useTypingIn(panelRef: { current: unknown }, active: boolean): boolean {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const el = panelRef.current as HTMLElement | null;
    if (!active || Platform.OS !== 'web' || !el?.addEventListener) return;
    const update = () => {
      const a = document.activeElement as HTMLElement | null;
      setTyping(!!a && el.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA'));
    };
    el.addEventListener('focusin', update);
    el.addEventListener('focusout', update);
    return () => {
      el.removeEventListener('focusin', update);
      el.removeEventListener('focusout', update);
    };
  }, [panelRef, active]);
  return typing;
}

/**
 * Natively (R13-FK1-B1): the sheet's list keeps the focused field in view – when the list gets lower (the sheet rose over the
 * keyboard) or its content grows (a new entry at the end takes the focus). The scroll position is kept in a ref (no render per
 * scroll frame); the field is measured in the list's content (measureLayout) and scrolled to by the core (sheetRevealY). The web
 * needs none of it: a focused field scrolls itself into view there.
 */
function useRevealFocused(active: boolean) {
  const scrollRef = useRef<ScrollView>(null);
  const view = useRef({ y: 0, h: 0 });
  const reveal = useCallback(() => {
    const scroll = scrollRef.current;
    const field = TextInput.State.currentlyFocusedInput?.();
    // the list's content view (RN's ScrollView has the method; its types name only getInnerViewNode, a node handle)
    const content = (scroll as unknown as { getInnerViewRef?: () => unknown } | null)?.getInnerViewRef?.();
    if (!scroll || !field || !content) return;
    field.measureLayout(
      content as Parameters<typeof field.measureLayout>[0],
      (_x, top, _w, height) => {
        const y = sheetRevealY(top, height, view.current.y, view.current.h);
        if (y === null) return;
        view.current.y = y;
        scroll.scrollTo({ y, animated: true });
      },
      () => undefined,
    );
  }, []);
  if (!active) return { scrollRef, listProps: NO_LIST_PROPS };
  const listProps = {
    onLayout: (e: LayoutChangeEvent) => {
      const h = e.nativeEvent.layout.height;
      const lower = h < view.current.h - 0.5;
      view.current.h = h;
      if (lower) reveal();
    },
    onContentSizeChange: () => reveal(),
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      view.current.y = e.nativeEvent.contentOffset.y;
    },
    scrollEventThrottle: 16,
  };
  return { scrollRef, listProps };
}

const NO_LIST_PROPS = {};

export function PartWindowFrame({ title, titleId, scrimName, closeName, placement, returnTo, onClose, useEscape, width = PART_WINDOW_WIDTH, initial, mark, embedded, settling, children }: PartWindowFrameProps) {
  const theme = useTheme();
  const { width: vw, height: vh } = useWindowDimensions();
  const safe = useSafeAreaInsets();
  const panelRef = useRef<View>(null);
  const sheet = placement.kind === 'sheet';
  useEscape(true, onClose);
  usePopupFocus(true, panelRef, { initial, returnTo, trapTab: embedded });
  // R14-KO-B1: a press beside first leaves the window's field – its blur keeps what was typed. At the touch the web's scrim closes on
  // the release, before the browser moves the focus: the name typed was lost („Neuer Bereich“, „Neue Kategorie“). Esc still discards.
  const closeBeside = useCallback(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const panel = panelRef.current as unknown as HTMLElement | null;
      const active = document.activeElement as HTMLElement | null;
      if (panel && active && panel.contains(active)) active.blur();
    }
    onClose();
  }, [onClose]);
  const closeFromScrim = useScrimGuard(true, closeBeside);
  const typing = useTypingIn(panelRef, sheet);
  // R13-FK1-B1: natively the keyboard comes up only for a field of this modal (it covers the app) – its inset counts whenever it is
  // up (0 without it); the web knows the focus (a pinch zoom shrinks the visual viewport too)
  // Nachbesserung r14-kr2 (R14-KR2-G1): beside the tray or the details the window ends over the keyboard too – a new category's name
  // low in the window lay under it (natively; in the web the browser brings the field into view)
  const beside = placement.kind === 'element' || placement.kind === 'at';
  const keyboard = useKeyboardInset(Platform.OS !== 'web' ? sheet || beside : sheet && typing);
  const { scrollRef, listProps } = useRevealFocused(Platform.OS !== 'web' && (sheet || beside));
  // the panel's real height (P13-B8), web on every change of its size before the paint (useHeightChange), natively from onLayout;
  // only a height that differs sets the state, so the pictures' loop never renders it (R13-U10-B1). `most`: the tallest so far, from
  // the opening on with the room for three more rows (partWindowAtElement `held`, R14-KR2-B3)
  const [size, setSize] = useState<{ now?: number; most: number }>({ most: 0 });
  const reserve = partWindowReserve(isTouchPointer());
  const onPanelHeight = useCallback((h: number) => setSize((m) => (m.now !== undefined && Math.abs(h - m.now) < 1 ? m : { now: h, most: Math.max(m.most, m.now === undefined ? h + reserve : h) })), [reserve]);
  useHeightChange(panelRef, sheet ? undefined : onPanelHeight);
  const onPanelLayout = (e: LayoutChangeEvent) => {
    if (Platform.OS !== 'web' && !sheet) onPanelHeight(e.nativeEvent.layout.height);
  };

  // R13-FK1-B7: iOS reports the keyboard's end frame down to the screen's edge, the strip below the home bar included – the larger of
  // the two, as the date picker's sheet (datePickerFrame); Android reports it without the navigation bar, the web from the visual
  // viewport: there the sum
  const below = Platform.OS === 'ios' ? Math.max(safe.bottom, keyboard) : safe.bottom + keyboard;
  const frameStyle =
    placement.kind === 'sheet'
      ? sheetFrame(vw, vh, below, safe)
      : placement.kind === 'element'
        ? elementFrame(placement, width, vw, vh - keyboard, size.now, size.most)
        : placement.kind === 'at'
          ? placeFrame(placement, width, vw, vh - keyboard, size.now)
          : anchorFrame(placement.anchor, width, vw, vh, size.now);
  const toastAbove = beside ? toastOverWindow(frameStyle as ElementFrame, size.now, vw, vh, safe) : undefined;
  const head = (add: ReactNode) => (
    <>
      <View style={styles.titleRow}>
        <Text nativeID={titleId} style={[styles.title, { fontFamily: FONT.uiSemibold, color: theme.c.ink }]}>
          {title}
        </Text>
        {sheet ? <Chip label="Schließen" accessibilityLabel={closeName} theme={theme} size="s" variant="ghost" webData={SKIP_INITIAL} onPress={onClose} /> : null}
      </View>
      {add ? <View style={styles.head}>{add}</View> : null}
    </>
  );
  const scroll = (body: ReactNode) => (
    <ScrollView ref={scrollRef} {...SCROLL_AREA} style={styles.body} contentContainerStyle={styles.bodyContent} keyboardShouldPersistTaps="handled" {...listProps}>
      {body}
    </ScrollView>
  );
  const footer = (danger: ReactNode) =>
    danger || !sheet ? (
      <View style={styles.buttons}>
        {danger ? <View style={styles.danger}>{danger}</View> : null}
        {sheet ? null : <Chip label="Fertig" theme={theme} onPress={onClose} />}
      </View>
    ) : null;

  const content = (
    <>
      {sheet && !embedded ? <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.c.scrim, pointerEvents: 'none' }]} /> : null}
      <Scrim onPress={closeFromScrim} label={`${scrimName} schließen`} mark={mark} />
      <View
        ref={panelRef}
        role="dialog"
        aria-modal
        aria-labelledby={titleId}
        {...mark}
        {...(sheet ? SHEET_MARK : {})}
        onLayout={onPanelLayout}
        style={[styles.panel, frameStyle, { backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow2 }, settling && styles.settling]}
      >
        {children({ head, scroll, footer })}
      </View>
      {/* R13-U11-B2: the toast of its actions above the scrim – „Rückgängig“ takes the click, the window stays open */}
      <WindowToast above={toastAbove} />
    </>
  );
  if (embedded) return content;
  return (
    // web: no onRequestClose – RN-Web's modal closes on every Esc keyup, past the escape layers (P13-B7); the layer closes it.
    // Natively it is Android's back button
    <Modal visible transparent animationType="none" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={Platform.OS === 'web' ? undefined : onClose}>
      {content}
    </Modal>
  );
}

/** Web: „Schließen“ and the head's „+“ are no first focus (the window's first focus stays where it was). */
const SKIP_INITIAL = { skipinitial: '1' } as const;

/** The window under its trigger (the board): placed with its measured height, at most the window's height − 32. */
function anchorFrame(anchor: AnchorRect, wide: number, vw: number, vh: number, measured: number | undefined) {
  const width = Math.min(wide, vw - 16);
  const maxHeight = Math.max(200, vh - 32);
  const { left, top } = placeMenuAtAnchor(anchor, { width, height: Math.min(measured ?? HEIGHT, maxHeight) }, { width: vw, height: vh });
  return { left, top, width, maxHeight };
}

/**
 * r14-kf (E33): the window at the details (their links „Fächer …“, „Kategorien …“) – the menus' rule with the details' rectangle as
 * the element (partWindowAtElement), placed with its measured height; it covers the details only where nothing else fits (clamped).
 */
function elementFrame(at: { element: AnchorRect; room?: ElementRoom; near?: AnchorRect }, wide: number, vw: number, vh: number, measured: number | undefined, most: number) {
  const { left, top, width, maxHeight } = partWindowAtElement(at.element, Math.min(wide, vw - 16), measured, HEIGHT, { width: vw, height: vh }, at.room, at.near, most);
  // web: the window's frame lies on whole pixels (a centred top falls between them – the text would blur)
  return { left: Math.round(left), top: Math.round(top), width, maxHeight: Math.floor(maxHeight) };
}
type ElementFrame = ReturnType<typeof elementFrame>;

/** r14-ko: the window in the place of a sheet that steps aside – its left and top edge, kept whole in the room. */
function placeFrame(at: { place: AnchorRect; top: number }, wide: number, vw: number, vh: number, measured: number | undefined): ElementFrame {
  const width = Math.min(wide, vw - 2 * MENU_EDGE);
  const lo = at.top + MENU_EDGE;
  const maxHeight = Math.floor(vh - MENU_EDGE - lo);
  const height = Math.min(measured ?? HEIGHT, maxHeight);
  const left = Math.max(MENU_EDGE, Math.min(at.place.x, vw - MENU_EDGE - width));
  return { left: Math.round(left), top: Math.round(Math.max(lo, Math.min(at.place.y, vh - MENU_EDGE - height))), width, maxHeight };
}

/**
 * Nachbesserung r14-kr2 (R14-KR2-G1): the toast of a change never on the window beside the tray or the details – it covered „Fertig“ of
 * a window down to the edge; over it as over the sheet „Verschieben nach“ (toastBesideSheet, R14-MW-G3), else in its place.
 */
function toastOverWindow(frame: ElementFrame, measured: number | undefined, vw: number, vh: number, safe: { top: number; bottom: number }): number {
  const box = { left: frame.left, top: frame.top, width: frame.width, height: Math.min(measured ?? HEIGHT, frame.maxHeight) };
  const least = toastBox(vw);
  return toastBesideSheet(box, { width: vw, height: vh }, { width: least.width, height: least.height + TOAST_CLEAR, bottom: TOAST_DEFAULT_BOTTOM + safe.bottom }, safe.top + topbarHeight(isTouchPointer(), false));
}

/** A toast's one line is 3 px higher than its least height (47), and it keeps 8 px to the window under or over it. */
const TOAST_CLEAR = 3 + 8;

/**
 * The sheet (the phone): at the bottom edge over the full width; `below` = what covers the screen from below (safe area, keyboard).
 * R14-FO-B1: between the safe area's sides – across, the notch takes 47 px on each side (sheetSpan).
 */
function sheetFrame(vw: number, vh: number, below: number, safe: { left: number; right: number }) {
  const bottom = SHEET_INSET + below;
  return { ...sheetSpan(vw, SHEET_INSET, safe), bottom, maxHeight: Math.max(200, vh - bottom - SHEET_TOP_GAP) };
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', padding: 14, gap: 10, borderWidth: 1, borderRadius: RADIUS.surface },
  settling: { opacity: 0 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexShrink: 0 },
  title: { flexShrink: 1, fontSize: TYPE.control, lineHeight: LINE.control },
  // the fixed head (FK1-E5): never shrinks; the list under it does
  head: { flexShrink: 0 },
  body: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  bodyContent: { paddingBottom: 2 },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8, flexShrink: 0 },
  // the dangerous chip at the footer's left (common dialog order: the danger apart from closing)
  danger: { marginRight: 'auto' },
});
