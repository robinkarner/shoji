// The date picker's frame (r13-g26, G26-E1, G26-E3, G26-E6; V431): the window a date field opens. From 768 px it docks under
// its trigger, below 768 px it is a sheet at the bottom edge with the field's name as its heading, without a trigger it stands in
// the middle (core/layout/datePickerFrame: where it stands and how its grid is cut – known before the first frame, the height is
// the same in every month). What the other popups of the app share lives here once: RN's Modal with a scrim beside it (a press
// beside closes only the window and reaches nothing below; the opening tap's compatibility click does not close it, useScrimGuard
// as RangePopover's CLOSE_GUARD_MS), Esc as the topmost layer (useEscapeLayer: one Esc closes only the window), the Android back
// button (onRequestClose), a view switch closes it (registerTransientLayer, BM-11), the focus goes into the window and back to
// the trigger (usePopupFocus). At most one window at a time: opening a second one closes the first (G26-E1). The window mounts
// only when it opens; nothing below it renders while it is open.
// r13-g27 (G27-E1 to G27-E4): the window also holds the text field, its preview and the quick choices – their room is estimated
// from the chips' labels (`quick`), the window takes its content's height and stands by the edge that must not move. Tab wraps
// inside the window (usePopupFocus `trapTab`); the panel itself takes the focus RN-Web's trap gives on opening, so at the touch no
// field gets it (no on-screen keyboard over the month); the first focus goes where the trigger says (`initial`). On the phone the
// month folds away while the field has the focus, and the sheet rises over the on-screen keyboard (useKeyboardInset).
// r13-g28 (G28-E2): without a trigger the window can be a dialog (`dialog`: „Verschieben nach Woche“) – a title and a line of
// text above the field, „Abbrechen“ at its foot (Esc and a press beside close as before); centred from 768 px, below a sheet
// whose heading is the dialog's title. Their room counts into the window's height (core datePickerFrame `parts.dialog`).

import { createContext, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Modal, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text } from '@/ui/common/AppText';
import { SCROLL_AREA } from '@/ui/common/scrollArea';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  contentWidth,
  DATE_BORDER,
  DATE_CHIP_PAD,
  DATE_DIALOG_BUTTON_MOUSE,
  DATE_DIALOG_GAP,
  DATE_DIALOG_TITLE_GAP,
  DATE_DIALOG_TITLE_ROW,
  DATE_INSET_MAX,
  DATE_PICKER_WIDTH_MOUSE,
  DATE_TITLE_GAP,
  DATE_TITLE_ROW,
  datePickerFrame,
  type DatePickerGeometry,
  datePickerGeometry,
} from '@/core/layout/datePickerFrame';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { registerTransientLayer } from '@/ui/app/transientLayers';
import { usePopupFocus } from '@/ui/board/popupFocus';
import { Chip } from '@/ui/common/Chip';
import { Eyebrow } from '@/ui/common/Eyebrow';
import { isTouchPointer } from '@/ui/common/IconButton';
import { useKeyboardInset } from '@/ui/common/keyboardInset';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { chipTextWidth, labelWidth, uiTextLines } from '@/ui/common/measureText';
import { ALL_ORIENTATIONS } from '@/ui/common/platformProps';
import { Scrim } from '@/ui/common/Scrim';
import { useScrimGuard } from '@/ui/common/scrimGuard';
import { useEscapeLayer } from '@/ui/common/useKeyboardShortcuts';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { FONT, LINE, MAX_FONT_SCALE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';

/** How the grid inside the window is cut (DatePicker reads it); outside a window the mouse's cut. */
export const DatePickerGeometryContext = createContext<DatePickerGeometry>(datePickerGeometry(DATE_PICKER_WIDTH_MOUSE, false));

/** r13-g27: the window's answer to its field – the month folded away (the phone while typing) – and the field's focus. */
export interface DatePickerTyping {
  /** The month head and grid are folded away (G27-E4). */
  folded: boolean;
  /** The text field took (`true`) or gave up the focus. */
  onTyping: (on: boolean) => void;
}

const NO_TYPING: DatePickerTyping = { folded: false, onTyping: () => undefined };
export const DatePickerTypingContext = createContext<DatePickerTyping>(NO_TYPING);

/** Width of a quick choice's button (Chip size 's'): its label, padding and border; at the touch at least 44 px. */
export function quickChipWidth(label: string, touch: boolean): number {
  const w = labelWidth(label, TYPE.chip) + DATE_CHIP_PAD;
  return touch ? Math.max(TOUCH_TARGET_MIN, w) : w;
}

/** The one window that is open (G26-E1): opening another closes it first. */
let closeShown: (() => void) | null = null;

export interface DatePickerLayerProps {
  /** The trigger's rectangle in the window; absent: the window stands in the middle (opened from a menu, G28). */
  anchor?: AnchorRect;
  /** The field's name: the sheet's heading („Beginn“). */
  title: string;
  /** Accessible name of the dialog. */
  label: string;
  /** Esc, a press beside, the Android back button, a view switch, a second window. */
  onClose: () => void;
  /** Web: the element the focus goes back to (the trigger). */
  returnTo: HTMLElement | null;
  /** r13-g27: the labels of the quick choices the content shows (their rows count into the window's height). */
  quick?: readonly string[];
  /**
   * r13-g27 (G27-E4): where the first focus goes – the text field (mouse and keyboard: RN-Web's trap gives it the focus at once,
   * so what is typed right after opening lands in it) or the day to pick (the touch: the panel takes the trap's focus, no field
   * calls the on-screen keyboard). Default the day (as r13-g26).
   */
  focusTo?: 'field' | 'day';
  /**
   * r13-g28 (G28-E2): the window as a dialog (without a trigger): its title and a line of text above the field, „Abbrechen“ at its
   * foot. The title replaces the sheet's heading.
   */
  dialog?: { title: string; text: string };
  /**
   * r14-kw (KE6): the window „Springen zu“ (JumpPicker) – its quick choices stand in a grid, `jump` how many of them belong together
   * (the days, the weeks); on the phone across two columns. The heading of two columns is the content's (its left column).
   */
  jump?: readonly number[];
  children: ReactNode;
}

/** The first focus: the text field (`data-dpinput`) or the day to pick (`data-dpfocus`). */
const FIRST_FOCUS = { field: '[data-dpinput]', day: '[data-dpfocus="1"]' } as const;

/** Web marks for tests: `data-datepicker` = docked, sheet or centred. */
function webMark(kind: string): object {
  return Platform.OS === 'web' ? { dataSet: { datepicker: kind } } : {};
}

const DIALOG_PROPS = (Platform.OS === 'web' ? { 'aria-modal': true } : {}) as object;
// the day first (the touch): the panel takes RN-Web's first focus instead of the field – a focus by script only, never a tab stop,
// no ring
const PANEL_FOCUSABLE = (Platform.OS === 'web' ? { tabIndex: -1 } : {}) as object;

export function DatePickerLayer({ anchor, title, label, onClose, returnTo, quick, focusTo = 'day', dialog, jump, children }: DatePickerLayerProps) {
  const theme = useTheme();
  const viewport = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const panelRef = useRef<View>(null);
  const closeRef = useRef(onClose);
  useLayoutEffect(() => {
    closeRef.current = onClose;
  });

  // at most one window: a second one closes the first (layout effect – before the next event)
  useLayoutEffect(() => {
    const mine = () => closeRef.current();
    closeShown?.();
    closeShown = mine;
    return () => {
      if (closeShown === mine) closeShown = null;
    };
  }, []);
  // a view switch closes it (BM-11)
  useEffect(() => registerTransientLayer(() => closeRef.current()), []);
  // one Esc closes only the window (BM-02: the topmost layer first)
  useEscapeLayer(true, onClose);
  // a tap beside in the first SCRIM_ARM_MS does not close it: the opening tap's compatibility click lands on the scrim
  const closeFromScrim = useScrimGuard(true, onClose);
  // into the window (the field, or the day to pick at the touch), Tab stays inside, and back to the trigger once the modal is gone
  usePopupFocus(true, panelRef, { initial: FIRST_FOCUS[focusTo], returnTo, trapTab: true });

  const touch = isTouchPointer();
  // the field has the focus: on the phone (a sheet at the touch) the month folds away and the sheet rises over the keyboard
  const [typing, setTyping] = useState(false);
  // r14-fo (E11): a sheet in the phone's operation, also across below 500 px high (as datePickerFrame)
  const sheet = usePhoneLayout();
  const folded = sheet && touch && typing;
  const keyboard = useKeyboardInset(sheet && touch && typing);
  const quickWidths = useMemo(() => (quick ?? []).map((l) => quickChipWidth(l, touch)), [quick, touch]);
  // the advance table (the same before and after the font is there); natively with the system's text size (AppText's cap)
  const textSize = TYPE.chip * Math.min(viewport.fontScale, MAX_FONT_SCALE);
  // Sammelrunde 1.1-M (NATIV-6): as this device draws them (Android rounds the size up to whole device pixels: „Nächste Woc…“)
  const jumpLabels = useMemo(() => (jump ? (quick ?? []).map((l) => chipTextWidth(l, textSize)) : undefined), [jump, quick, textSize]);
  const parts = { field: true, quickWidths, month: !folded, ...(jump && jumpLabels ? { jump: { labels: jumpLabels, groups: jump } } : null) };
  // R14-FO-B1: the sheet between the safe area's sides (the notch across)
  const safeSides = { left: insets.left, right: insets.right };
  const plain = datePickerFrame({ anchor, viewport, touch, safeBottom: insets.bottom, safeSides, keyboard, parts });
  // a dialog's text wraps in the content's width (the same in every frame of this viewport): its lines count into the height
  const textLines = dialog ? uiTextLines(dialog.text, contentWidth(plain.geometry), TYPE.chip) : 0;
  const frame = dialog ? datePickerFrame({ anchor, viewport, touch, safeBottom: insets.bottom, safeSides, keyboard, parts: { ...parts, dialog: { textLines } } }) : plain;
  const g = frame.geometry;
  const onTyping = useCallback((on: boolean) => setTyping(on), []);
  const typingValue = useMemo(() => ({ folded, onTyping }), [folded, onTyping]);
  // by the edge that must not move: the top under its trigger, the bottom above it and as a sheet; the content's height up to the
  // room there (cut to it, and scrolling, only where the estimate does not fit)
  const edge = frame.bottom !== undefined ? { bottom: frame.bottom } : { top: frame.top };
  const place = { left: frame.left, width: frame.width, ...edge, ...(frame.scroll ? { height: frame.height } : { maxHeight: frame.room }) };
  const body = (
    <>
      {frame.titled && g.jump?.across === undefined ? (
        // the heading keeps the sheet's full inset where a narrow phone took it from the grid (G26-E5): it does not touch the edge.
        // R14-KW-G1: „Springen zu“ has its field under the heading – heading, field and words share one left edge there
        <Eyebrow theme={theme} style={[styles.title, { marginLeft: g.jump ? 0 : Math.max(0, DATE_INSET_MAX - DATE_BORDER - g.padX) }]}>
          {title}
        </Eyebrow>
      ) : null}
      {dialog ? (
        <View style={[styles.dialogHead, { width: contentWidth(g) }]}>
          <Text role="heading" style={[styles.dialogTitle, { fontFamily: FONT.uiSemibold, color: theme.c.ink }]}>
            {dialog.title}
          </Text>
          <Text style={[styles.dialogText, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>{dialog.text}</Text>
        </View>
      ) : null}
      <DatePickerGeometryContext.Provider value={g}>
        <DatePickerTypingContext.Provider value={typingValue}>{children}</DatePickerTypingContext.Provider>
      </DatePickerGeometryContext.Provider>
      {dialog ? (
        <View style={[styles.dialogFoot, { width: contentWidth(g) }]}>
          <Chip label="Abbrechen" theme={theme} height={DATE_DIALOG_BUTTON_MOUSE} onPress={onClose} webData={{ dpcancel: '1' }} />
        </View>
      ) : null}
    </>
  );
  // the web's Esc belongs to the layer above (RN-Web's Modal would close on the Esc keyup as well); natively Android's back
  return (
    <Modal visible transparent animationType="none" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={Platform.OS === 'web' ? undefined : onClose}>
      <Scrim onPress={closeFromScrim} label="Datumsauswahl schließen" />
      <View
        ref={panelRef}
        role="dialog"
        aria-label={label}
        {...DIALOG_PROPS}
        {...(focusTo === 'day' ? PANEL_FOCUSABLE : null)}
        {...webMark(frame.kind)}
        style={[styles.panel, place, { backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow2 }, frame.scroll ? null : { paddingHorizontal: g.padX, paddingVertical: g.padY }]}
      >
        {/* natively the first tap on a quick choice or a day reaches it while the keyboard is up (R13-G27-B1; RN's default
            'never' would spend it on closing the keyboard) */}
        {frame.scroll ? (
          <ScrollView {...SCROLL_AREA} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: g.padX, paddingVertical: g.padY }}>
            {body}
          </ScrollView>
        ) : (
          body
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', borderWidth: 1, borderRadius: RADIUS.surface, overflow: 'hidden' },
  title: { height: DATE_TITLE_ROW, marginBottom: DATE_TITLE_GAP },
  dialogHead: { marginBottom: DATE_DIALOG_GAP, gap: DATE_DIALOG_TITLE_GAP },
  dialogTitle: { fontSize: TYPE.control, lineHeight: LINE.control, minHeight: DATE_DIALOG_TITLE_ROW },
  dialogText: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  dialogFoot: { marginTop: DATE_DIALOG_GAP, flexDirection: 'row', justifyContent: 'flex-end' },
});
