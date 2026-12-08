// Context menu hull (r12c/p15a, Auftrag runde12-los-c Paket 15a Anf. 6): the ONE menu the app draws – the item menu (right click,
// details „⋯“), the column menu, the account menu, the undo button's long press and, from Paket 18 on, „Verschieben nach …“
// as a submenu. What every menu shared lives here once: the modal layer with its scrim (a tap beside closes only after the arm
// time, useScrimGuard – double tap, ghost click), Esc as the topmost layer (useEscapeLayer, D18), the keyboard of a WAI-ARIA menu
// (useMenuKeyboard: first row focused, arrows, focus back to the trigger), the placement at the pointer or under a button
// (core/layout/menuPlacement, always on screen) and the rows: symbol, label, hint, danger, a rule before, 44 px at touch (D7).
// The hosts keep what is theirs: which item or column, how the menu was opened, which rows.
// Rows without onPress (and without submenu) are shown dimmed and skipped by the keyboard. A row with a submenu opens it beside
// itself (press, Enter, →); ← and Esc close only the submenu, the focus goes back to its row. r14-mw (E23; überholt: r12c/p18
// „submenus nest“): a menu is at most one level deep – the rows of a submenu (SubmenuRow) open none, tsc refuses a second level
// („Verschieben nach …“ opens the sheet MoveSheet.tsx instead). A row with `checked` is a choice of its group (the item's own
// column, week …) and shows a check; r13-u13: one with `toggle` is a switch (menuitemcheckbox) that acts without closing the menu;
// r13-kl1: a choice with `stay` (menuitemradio) acts without closing it as well (the view menu's side of the details).
// A submenu taller than the window scrolls. Without room beside its menu (a phone) a submenu
// stands in the menu's place, the menu hidden behind it, and its first row „‹ <its name>“ leads back (P18-B4).
// r13-gk3 (SPEZ N187 §2.6, §3.1): the look `view` of the topbar's menus (the phone's view switcher, the menu „Ansicht“) – rows 36 /
// 44, Inter 500 14/20 in ink, symbol 16 (phone 18) in ink2, check 16; a row may be `strong` (the chosen view: semibold, its check in
// accent) and colour its own symbol (`iconColor`: the chosen view's symbol in accent; N208: the week board's no longer).
// r13-gk5 (R13-GK5-G4, „Ablage zeigt“): a row may go without a symbol and carry a mono `note` after its label; a menu with
// `checkColumn` keeps the check's column in every row, so the hints of a choice end in one column.
// r14-fo (R14-FO-G2): the menu stands inside the safe area (notch, home indicator) and a menu higher than that room is cut to it,
// its rows scroll under its head (placeMenuInRoom); the bar's menus (`below`) stay under their button.
// r14-mf (E23, E24): a group of rows under a head in the details' eyebrow (menuGroupHead – no menu item, the web's group carries its
// name); a menu at an element (anchor `element`, elementAnchorOf) stands under, over or beside it, never on it, and on its left its
// submenus open on the left first; with its `room` (R14-MF-G1) it and its submenus keep the head bar free.
// r14-kw: a list of choices keeps the check's column in every row (keepsCheckColumn); a menu the window cuts ends in the middle of a
// row (menuRows, core cutMenuHeight).

import { Check, ChevronLeft, ChevronRight } from 'lucide-react-native';
import { type ComponentType, type ReactNode, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type NativeScrollEvent, type NativeSyntheticEvent, Modal, Platform, Pressable, type PressableStateCallbackType, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text } from '@/ui/common/AppText';
import { SCROLL_AREA } from '@/ui/common/scrollArea';
import { Eyebrow } from '@/ui/common/Eyebrow';

import { type AnchorRect, cutMenuHeight, type ElementRoom, elementWithButton, MENU_EDGE, type MenuAlign, menuRoomOf, type MenuRows, placeMenuInRoom, placeSubmenu, submenuWidthFor } from '@/core/layout/menuPlacement';
import { textWidth } from '@/core/layout/textWidth';
import { isTouchPointer } from '@/ui/common/IconButton';
import { ALL_ORIENTATIONS } from '@/ui/common/platformProps';
import { Scrim } from '@/ui/common/Scrim';
import { useScrimGuard } from '@/ui/common/scrimGuard';
import { useEscapeLayer, useMenuKeyboard } from '@/ui/common/useKeyboardShortcuts';
import { usePhoneLayout, useSafeInsets } from '@/ui/common/usePhoneLayout';
import { FONT, LINE, MENU_ROW, RADIUS, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

type HoverState = PressableStateCallbackType & { hovered?: boolean };
export type MenuIcon = ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;

/**
 * One row of a menu. r14-mw (E23, Auftrag runde14-1.0.2-teil-c Paket MW requirement 6; Robin N222 „So kleine Menüs dann
 * verschachtelt“): a menu is at most one level deep – a row may open a submenu, a row of a submenu (SubmenuRow) never opens one, and
 * tsc refuses a second level (a list typed ContextMenuItem[] is no submenu's rows either: its rows may carry a submenu).
 */
export interface ContextMenuItem extends MenuRowFields {
  /** Rows of a submenu, opened beside this row – rows without a submenu of their own. */
  submenu?: readonly SubmenuRow[];
}

/** A row of a submenu (r14-mw, E23): no submenu of its own. */
export interface SubmenuRow extends MenuRowFields {
  submenu?: never;
}

/** What every row of a menu and of a submenu has. */
interface MenuRowFields {
  /** Stable key; the label when absent. */
  key?: string;
  /** The row's symbol; absent = a row without one (r13-gk5, „Ablage zeigt“: words in columns, SPEZ-N195 §7.4). */
  Icon?: MenuIcon;
  label: string;
  /** r13-gk5 (R13-GK5-G4): a quieter mono note right after the label („KW 45“ in „Ablage zeigt“). */
  note?: string;
  /**
   * Short hint at the right end in mono: a key („D“, „Entf“, „Strg+D“; r14-gf17 GF17 requirement 1: hints are for keys – a row's
   * current value is `value`). It gives way to the name.
   */
  hint?: string;
  /**
   * Sammelrunde Los 1.0.2-A (R14-SCHLUSS-N1; Robin N222 „brutale Schlitzer“): a mono tail that belongs to the row's name – a time
   * range's bounds („07:00–11:45“), as the details' range chips keep theirs whole (r14-gf8). It stands whole at the right end; the
   * name gives way first and ends in „…“ (before, as a hint, the times ended in „07:00–11:…“ at 400 px).
   */
  trail?: string;
  /**
   * R13-GK3-G7 (SPEZ N187 §3.2): the row's current value, quietly at the right end before the submenu's ›, in the label's font
   * (the phone's „Pinnwand ··· Allgemein ›“, r14-gf17 „Kategorie ··· Langfristige Planung ›“). It gives way to the name and ends in
   * „…“; the name is never cut for it. The row's and its submenu's name is `accessibilityLabel` then.
   */
  value?: string;
  /**
   * r14-kr3 (E58): the value in the hints' size – a word about the row („im Kalender gezeigt“), not its choice. It says what the row's
   * missing check cannot, so it stands whole and a very long name ends in „…“, as before a check (R14-KR3-B3, G1).
   */
  valueSmall?: boolean;
  danger?: boolean;
  /** A rule above this row (groups); ignored on the first row. */
  ruleBefore?: boolean;
  /** Runs after the menu has closed. Absent (and no submenu): the row is dimmed and not reachable by keys. */
  onPress?: () => void;
  /** Accessible name when it says more than the label. */
  accessibilityLabel?: string;
  /** A choice of a group: `true` = the current one (a check at the right end), `false` = another; absent = a plain row. */
  checked?: boolean;
  /**
   * r13-u13: a switch (WAI-ARIA menuitemcheckbox, `checked` = on): a press acts and the menu stays open, so several can be set in
   * one go (the view menu's done items and columns); Esc or a tap beside closes it.
   */
  toggle?: boolean;
  /**
   * r13-kl1: a choice of a group (`checked`, menuitemradio) that acts in the open menu like a switch – the view menu's side of the
   * details; Esc or a tap beside closes it.
   */
  stay?: boolean;
  /** r13-gk3, look `view`: the row of the current choice in semibold, its check in accent (the phone's view switcher). */
  strong?: boolean;
  /** r13-gk3, look `view`: the symbol's colour instead of the look's (ink2). */
  iconColor?: string;
}

/** Row styles: compact item rows, the roomier account rows, the topbar's menus (r13-gk3). */
export type MenuLook = 'item' | 'account' | 'view';

/** Free content between the rows (account menu: profile head, theme switch, footer); `height` for the placement. */
export interface ContextMenuBlock {
  key: string;
  block: ReactNode;
  height: number;
  ruleBefore?: boolean;
  /**
   * r14-mf (E23): the block is the head of a group (menuGroupHead) – the entries after it up to the next rule are that group; in the
   * web they stand in one element `role="group"` with this name.
   */
  group?: string;
}

export type ContextMenuEntry = ContextMenuItem | ContextMenuBlock;

/** Where the menu opens: at a window point (right click) or right-aligned under a button (`gap` below it). */
/** `below` (the bar's menus, R14-FO-G2): the menu stays under its button; higher than the room down there, its rows scroll. */
/**
 * `element` (r14-mf, E24): a menu of a button on an element (the pinboard card's „⋯“) or of holding it at the touch – under, over or
 * beside the element, never on it (core placeMenuAtElement); `element` is the element with its button. `room` (R14-MF-G1/-B1): the
 * content's room under the head bar and above the page's bottom bars – the menu and its submenus keep the head bar free.
 */
// `align` 'start' (Nachbesserung r14-dz, R14-DZ-G5): the menu at its button's left edge – a choice in the details' form
export type MenuAnchor = { point: { x: number; y: number } } | { button: AnchorRect; gap?: number; below?: boolean; align?: MenuAlign } | { element: AnchorRect; gap?: number; room?: ElementRoom };

export interface ContextMenuProps {
  open: boolean;
  anchor: MenuAnchor | undefined;
  onClose: () => void;
  /** Accessible name of the menu. */
  label: string;
  entries: readonly ContextMenuEntry[];
  /** Head above the rows (ContextMenuTitle); `titleHeight` is its height for the placement. */
  title?: ReactNode;
  titleHeight?: number;
  /** Width in px (264 by default). */
  width?: number;
  /** Row style: compact item rows (item, column, history menus) or the roomier account rows. */
  look?: MenuLook;
  /** Focus goes back here after closing (else to what was focused before). */
  returnTo?: RefObject<unknown>;
  /** true: the menu led elsewhere (settings, a dialog) – no focus return. */
  skipReturn?: () => boolean;
  /** Keep the modal mounted while closed (only hidden) – for a menu that opens a dialog (account menu); see the closed case. */
  stayMounted?: boolean;
  /**
   * r13-gk5 (R13-GK5-G4): every row keeps the check's column (empty where not chosen) and the hint stands 6 before it – the hints of
   * a choice end in one column whether their row is chosen or not („Ablage zeigt“: the open counts).
   */
  checkColumn?: boolean;
  /** r14-mt (E26): false – the menu opened by a finger's hold leaves its first row unfocused (no keys came: no ring). */
  focusFirst?: boolean;
}

/** A node's rectangle in the window (web: its client rectangle; native: measureInWindow, after the frame). */
function windowRect(node: View, then: (r: AnchorRect) => void): void {
  if (Platform.OS === 'web') {
    const r = (node as unknown as HTMLElement).getBoundingClientRect?.();
    if (r) then({ x: r.left, y: r.top, width: r.width, height: r.height });
    return;
  }
  node.measureInWindow((x, y, width, height) => then({ x, y, width, height }));
}

/**
 * r14-mf (E24): the anchor of a menu that a button on an element opens (the pinboard card's „⋯“): the element with its button
 * (`ring`: what the element draws around itself, never covered either) – the menu stands under, over or beside it. Without the
 * element's node: under the button as before. `area` (Nachbesserung, R14-MF-G1/-B1): the content's node under the head bar and how
 * far its bottom bars reach up (`reach`) – the menu's room (menuRoomOf).
 */
export function elementAnchorOf(button: View | null, element: View | null, then: (a: MenuAnchor) => void, o: { ring?: number; area?: { node: View | null; reach: number } } = {}): void {
  if (!button) return;
  windowRect(button, (b) => {
    if (!element) return then({ button: b });
    windowRect(element, (e) => {
      const anchor = { element: elementWithButton(e, b, o.ring ?? 0) };
      const area = o.area?.node;
      if (!area) return then(anchor);
      windowRect(area, (a) => then({ ...anchor, room: menuRoomOf(a, o.area?.reach ?? 0) }));
    });
  });
}

export const CONTEXT_MENU_WIDTH = 264;

/** Border 1 + padding 6 on every side. */
export const MENU_INSET = 7;
/** A rule between groups: 1 px with 4 px above and below; in the look `view` 6 px (SPEZ N187 §3.1 „Rand 6 4“, R13-GK3-B7 a). */
const RULE_H = 9;
const RULE_H_VIEW = 13;

function ruleHeight(look: MenuLook): number {
  return look === 'view' ? RULE_H_VIEW : RULE_H;
}
/** As wide as the item menu (288): long column names stand whole (P18-B3). */
export const SUBMENU_WIDTH = 288;
/** A row's padding at both ends and the gap between its parts (symbol, name, hint, check). */
export const ROW_PAD = 10;
export const ROW_GAP = 10;
/**
 * r14-gf15 (Überläufe Fund 12, „brutale Schlitzer“ N222): the room of a row's name in a submenu with a symbol of 16 before it, a
 * hint of up to two mono characters (0.6 em each) and the check's column of 15 after it (the week lists of „Verschieben nach … ›
 * Woche“; r14-kw: every row keeps that column) – a name in the menus' face (TYPE.chip, medium) up to this width stands whole
 * (menuParts weekMenuLabel).
 */
export const SUBMENU_LABEL_ROOM = SUBMENU_WIDTH - 2 * MENU_INSET - 2 * ROW_PAD - (16 + ROW_GAP) - (ROW_GAP + 15) - (ROW_GAP + 2 * 0.6 * TYPE.eyebrow);
/**
 * R14-KW-G2: the room of a week's name in its list – the room it had before the check got a column of its own (r14-kw). The list
 * grows by that column (submenuNeed, about 332 px) instead of writing one week in numbers („KW 53 · 28.12.–3.1.27“ among
 * „KW 52 · 21.–27. Dez“).
 */
export const WEEK_LABEL_ROOM = SUBMENU_LABEL_ROOM + ROW_GAP + 15;

function isBlock(e: ContextMenuEntry): e is ContextMenuBlock {
  return (e as ContextMenuBlock).block !== undefined;
}

/** r14-mf: a group head's height – the eyebrow's line (16) and 4 px above and below it (the mock-up's „ELEMENT“). */
export const MENU_GROUP_HEAD_H = 4 + LINE.eyebrow + 4;

/**
 * r14-mf (E23, Auftrag runde14-1.0.2-teil-c Paket MF requirement 1): the head of a group of rows in a menu – the eyebrow of the
 * details („ELEMENT“), with a rule above it by default. No press target, skipped by the keys (it is no menu item); it names its
 * group for assistive technology: in the web the group (role="group", ContextMenu) carries the name and the head is hidden, natively
 * the head is a header with the name.
 */
export function menuGroupHead(key: string, name: string, ruleBefore = true): ContextMenuBlock {
  return { key, block: <MenuGroupHead name={name} />, height: MENU_GROUP_HEAD_H, ruleBefore, group: name };
}

/** The web: the group's element names it – its head is not read a second time. */
const GROUP_HEAD_A11Y = (Platform.OS === 'web' ? { 'aria-hidden': true } : { accessible: true, accessibilityRole: 'header' }) as object;

function MenuGroupHead({ name }: { name: string }) {
  const theme = useTheme();
  return (
    <View style={styles.groupHead} accessibilityLabel={name} {...GROUP_HEAD_A11Y}>
      <Eyebrow theme={theme}>{name}</Eyebrow>
    </View>
  );
}

/** The rows of a menu with each group (a head with `group` and the entries after it up to the next rule) in one web group. */
function groupRows(entries: readonly ContextMenuEntry[], rows: ReactNode[]): ReactNode[] {
  if (Platform.OS !== 'web' || !entries.some((e) => isBlock(e) && e.group)) return rows;
  const out: ReactNode[] = [];
  for (let i = 0; i < entries.length; i++) {
    const head = entries[i];
    if (!isBlock(head) || !head.group) {
      out.push(rows[i]);
      continue;
    }
    let end = i + 1;
    while (end < entries.length && !entries[end].ruleBefore && !(isBlock(entries[end]) && (entries[end] as ContextMenuBlock).group)) end++;
    out.push(
      <View key={`group-${head.key}`} {...({ role: 'group', 'aria-label': head.group } as object)}>
        {rows.slice(i, end)}
      </View>,
    );
    i = end - 1;
  }
  return out;
}

function rowHeight(look: MenuLook, touch: boolean): number {
  return touch ? MENU_ROW.touch : look === 'account' ? MENU_ROW.account : MENU_ROW.item;
}

/** Height of a menu for the placement: frame, head, rows and blocks, the rules between groups (`ruleH` each). */
export function contextMenuHeight(entries: readonly ContextMenuEntry[], rowH: number, titleHeight = 0, ruleH = RULE_H): number {
  let h = 2 * MENU_INSET + titleHeight;
  entries.forEach((e, i) => {
    h += isBlock(e) ? e.height : rowH;
    if (e.ruleBefore && i > 0) h += ruleH;
  });
  return h;
}

/**
 * Window rectangle of row `index` from the menu's own layout (frame, head, rows and blocks of fixed height, rules) – known at
 * once, no measuring round trip: the submenu opens in the same commit as the press.
 */
function rowRect(entries: readonly ContextMenuEntry[], index: number, rowH: number, titleHeight: number, menu: { left: number; top: number; width: number }, ruleH = RULE_H): AnchorRect {
  let y = menu.top + MENU_INSET + titleHeight;
  for (let i = 0; i <= index; i++) {
    const e = entries[i];
    if (e.ruleBefore && i > 0) y += ruleH;
    if (i < index) y += isBlock(e) ? e.height : rowH;
  }
  return { x: menu.left + MENU_INSET, y, width: menu.width - 2 * MENU_INSET, height: rowH };
}

/**
 * r14-kw: where the rows of a menu stand, from its top edge (as rowRect), for a menu the window cuts – it ends in the middle of one
 * (core cutMenuHeight). A group's head is no row to end in.
 */
function menuRows(entries: readonly ContextMenuEntry[], rowH: number, above: number, ruleH: number): MenuRows {
  const rows: { top: number; height: number }[] = [];
  let y = MENU_INSET + above;
  entries.forEach((e, i) => {
    if (e.ruleBefore && i > 0) y += ruleH;
    const height = isBlock(e) ? e.height : rowH;
    if (!isBlock(e) || !e.group) rows.push({ top: y, height });
    y += height;
  });
  return { rows, foot: CUT_FOOT };
}

/**
 * R14-KW-G3: below the last row of a cut menu only its border – the half row ends right at the rounded foot (CUT_PAD drops the
 * padding there). Before, 7 px of empty strip hung under the cut letters and looked like a drawing fault.
 */
const CUT_FOOT = 1;
const CUT_PAD = { paddingBottom: 0 } as const;

/** The standard head of a menu: one line in the eyebrow style, optionally with a color square (column menu). */
export function ContextMenuTitle({ text, swatch }: { text: string; swatch?: string }) {
  const theme = useTheme();
  const label = (
    <Text numberOfLines={1} style={[styles.title, swatch ? styles.titleInline : null, { fontFamily: FONT.uiSemibold, color: theme.c.ink2 }]}>
      {text}
    </Text>
  );
  if (!swatch) return label;
  return (
    <View style={styles.titleRow}>
      <View style={[styles.square, { backgroundColor: swatch }]} />
      {label}
    </View>
  );
}

export function ContextMenu({ open, anchor, onClose, label, entries, title, titleHeight = 0, width = CONTEXT_MENU_WIDTH, look = 'item', returnTo, skipReturn, stayMounted = false, checkColumn = false, focusFirst = true }: ContextMenuProps) {
  const theme = useTheme();
  const viewport = useWindowDimensions();
  const menuRef = useRef<View>(null);
  const shown = open && !!anchor;
  // the open submenu: which row (index) and where it stands; the row's node gets the focus back (a submenu keeps its own, SubMenu)
  const [sub, setSub] = useState<{ index: number; left: number; top: number; width: number; inPlace: boolean } | null>(null);
  const rowRefs = useRef<(View | null)[]>([]);
  const closeSub = useCallback(() => setSub(null), []);
  // a closed menu forgets its submenu
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the submenu belongs to one opening of the menu
    if (!shown) setSub(null);
  }, [shown]);

  useEscapeLayer(shown, onClose);
  useMenuKeyboard(shown, menuRef, { returnTo, skipReturn, focusFirst });
  const closeFromScrim = useScrimGuard(shown, onClose);

  const touch = isTouchPointer();
  const rowH = rowHeight(look, touch);
  const ruleH = ruleHeight(look);
  const height = contextMenuHeight(entries, rowH, titleHeight, ruleH);
  const size = { width, height };
  // a list with a chosen row (the week list of the details' stepper) that fits neither below nor above its button lies over it with
  // that row on the button's middle (FS8-DETAILS-LEISTE-B3)
  const checkedIndex = entries.findIndex((e) => !isBlock(e) && e.checked === true && !e.toggle && !e.stay);
  const focus = checkedIndex < 0 ? undefined : rowRect(entries, checkedIndex, rowH, titleHeight, { left: 0, top: 0, width }, ruleH);
  // R14-FO-G2: inside the safe area; a menu higher than the room there is cut to it and its rows scroll (`cut`)
  const safe = useSafeInsets();
  // Sammelrunde Los 1.0.2-D (R14-MA1-G3): on the phone a menu at an element that the window could hold is never cut
  const whole = usePhoneLayout();
  const spot = anchor ? placeMenuInRoom(anchor, size, viewport, { edge: MENU_EDGE, focus: focus && { top: focus.y, height: focus.height }, safe, whole, rows: menuRows(entries, rowH, titleHeight, ruleH) }) : { left: 0, top: 0, height, side: 'below' as const };
  const cut = spot.height < height;
  // R14-MF-G1: a menu at an element keeps the head bar free with its submenus too – they stand in the room under `roomTop`
  const roomTop = anchor && 'element' in anchor ? Math.max(0, anchor.room?.top ?? 0) : 0;
  // how far the cut menu's rows have scrolled (a submenu opens beside its row where it is now)
  const scrolled = useRef(0);
  const onRowsScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrolled.current = e.nativeEvent.contentOffset.y;
  }, []);

  const openSub = useCallback(
    (index: number) => {
      const entry = entries[index];
      if (!entry || isBlock(entry) || !entry.submenu) return;
      const rect = rowRect(entries, index, rowH, titleHeight, { left: spot.left, top: spot.top - (cut ? scrolled.current : 0), width }, ruleH);
      // r14-mf (E24): a menu on the left of its element opens its submenus on its left first – away from the element, as a cascade
      // continues to its side
      const place = placeSub(rect, spot.left, spot.top, entry.submenu, rowH, viewport, spot.side === 'left', ruleH, roomTop);
      setSub({ index, left: place.left, top: place.top, width: place.width, inPlace: place.inPlace });
    },
    [entries, rowH, ruleH, titleHeight, spot.left, spot.top, spot.side, cut, width, viewport, roomTop],
  );

  // → opens the submenu of the focused row of this menu (web keys; ← and Esc close a submenu from inside it, Esc through the layers)
  useEffect(() => {
    if (!shown || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowRight') return;
      const active = document.activeElement as HTMLElement | null;
      if (!(menuRef.current as unknown as HTMLElement | null)?.contains?.(active)) return;
      const index = Number(active?.dataset?.submenu ?? NaN);
      if (Number.isNaN(index)) return;
      e.preventDefault();
      e.stopPropagation();
      openSub(index);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [shown, openSub]);

  // Closed: by default the modal unmounts in the closing commit – RN-Web's focus trap then hands the focus back at once (to what
  // was focused at the opening, if it is still there), and useMenuKeyboard returns it to the trigger one frame later when it fell
  // on the page (item menu: the card whose title field went away, P10-B11). `stayMounted` keeps the modal and only hides it, as
  // the account menu always did: its content leaves one effect later – a dialog the menu opens (Tastenkürzel) takes its focus
  // snapshot from the menu, not from the avatar, and returns the focus as „clicked“ later (round11-kalender-tastatur).
  // the web's Esc belongs to the layers above: RN-Web's Modal would also close the whole menu on the Esc KEYUP (`onRequestClose`), after
  // the layer closed only the submenu on the keydown – so only native (the Android back button) gets it
  const onRequestClose = Platform.OS === 'web' ? undefined : onClose;
  if (!shown) return stayMounted ? <Modal visible={false} transparent animationType="none" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={onRequestClose} /> : null;
  const press = (item: ContextMenuItem, index: number) => () => {
    if (item.submenu) {
      openSub(index);
      return;
    }
    // a switch acts in the open menu (r13-u13), a choice with `stay` as well (r13-kl1)
    if (item.toggle || item.stay) {
      item.onPress?.();
      return;
    }
    onClose();
    item.onPress?.();
  };
  const subEntry = sub ? entries[sub.index] : undefined;
  const subRows = subEntry && !isBlock(subEntry) ? subEntry.submenu : undefined;
  const checkSlot = keepsCheckColumn(entries, false);
  const rows = entries.map((e, i) => (
    <View key={isBlock(e) ? e.key : (e.key ?? e.label)}>
      {e.ruleBefore && i > 0 ? <View style={[styles.rule, { marginVertical: (ruleH - 1) / 2, backgroundColor: theme.c.border }]} /> : null}
      {isBlock(e) ? (
        e.block
      ) : (
        <ContextMenuRow
          ref={(node) => {
            rowRefs.current[i] = node;
          }}
          theme={theme}
          look={look}
          height={rowH}
          item={e}
          checkColumn={checkColumn}
          checkSlot={checkSlot}
          submenuIndex={e.submenu ? i : undefined}
          expanded={sub?.index === i}
          onPress={press(e, i)}
        />
      )}
    </View>
  ));

  return (
    <Modal visible={shown} transparent animationType="none" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={onRequestClose}>
      <Scrim onPress={closeFromScrim} label="Menü schließen" />
      <View
        ref={menuRef}
        accessibilityRole="menu"
        accessibilityLabel={label}
        style={[styles.menu, { left: spot.left, top: spot.top, width, backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow2 }, cut ? [{ height: spot.height }, CUT_PAD] : null, sub?.inPlace ? styles.covered : null]}
        {...(sub?.inPlace ? COVERED_PROPS : {})}
      >
        {/* r14-kw: a cut menu's head keeps its height (it shrank with the rows, 26 → 17 px) – the rows begin where the core reckons them */}
        {cut && title ? <View style={styles.cutHead}>{title}</View> : title}
        {cut ? (
          // R14-FO-G2: the head stands, the rows scroll in the room the window leaves
          <ScrollView {...SCROLL_AREA} style={styles.cutRows} keyboardShouldPersistTaps="handled" onScroll={onRowsScroll} scrollEventThrottle={16}>
            {groupRows(entries, rows)}
          </ScrollView>
        ) : (
          groupRows(entries, rows)
        )}
      </View>
      {sub && subRows ? (
        <SubMenu
          rows={subRows}
          label={subEntry && !isBlock(subEntry) ? (subEntry.value !== undefined ? (subEntry.accessibilityLabel ?? subEntry.label) : subEntry.label) : label}
          left={sub.left}
          top={sub.top}
          width={sub.width}
          inPlace={sub.inPlace}
          roomTop={roomTop}
          look={look}
          rowH={rowH}
          viewport={viewport}
          returnRows={rowRefs}
          returnIndex={sub.index}
          onBack={closeSub}
          onChoose={(item) => {
            onClose();
            item.onPress?.();
          }}
        />
      ) : null}
    </Modal>
  );
}

/**
 * Size of a submenu for its placement: its rows (`withBack`: with the row back and its rule above them, for a submenu that may
 * stand in its menu's place), but never taller than the window (then it scrolls and, r14-kw, ends in the middle of a row).
 */
function submenuSize(rows: readonly SubmenuRow[], rowH: number, viewport: { height: number }, withBack = false, ruleH = RULE_H, width = SUBMENU_WIDTH, roomTop = 0): { width: number; height: number } {
  const back = withBack ? rowH + ruleH : 0;
  const whole = contextMenuHeight(rows, rowH, 0, ruleH) + back;
  const room = viewport.height - roomTop - 2 * MENU_EDGE;
  return { width, height: whole <= room ? whole : cutMenuHeight(room, menuRows(rows, rowH, back, ruleH)) };
}

/**
 * r14-kw (R14-SCHLUSS-P1): a list of choices keeps the check's column in every row – the times (and keys) end on one line, chosen or
 * not. A submenu with a chosen row or rows to choose; a menu of its own where its choices carry times.
 */
function keepsCheckColumn(rows: readonly ContextMenuEntry[], submenu: boolean): boolean {
  const items = rows.filter((e): e is ContextMenuItem => !isBlock(e));
  return items.some((r) => r.checked !== undefined) && (submenu || items.some((r) => r.trail !== undefined));
}

/**
 * R14-GF17-G1: the widest a submenu grows to show its rows whole. Sammelrunde Los 1.0.2-A (R14-SCHLUSS-N1): 400 → 440 – at 400 the
 * time ranges of the profile „voll“ cut their names by up to 25 px beside room to spare at 1440 („Vormittag konzentriert, ohne
 * Bespre…“); still never wider than the free side of its menu (submenuWidthFor).
 */
const SUBMENU_MAX = 440;
/** Parts of a submenu row beside its name (ContextMenuRow): the symbol, the check, a mono character of a hint (r14-mw: no ›). */
const ROW_ICON_W = 16;
const ROW_CHECK_W = 15;
const MONO_CHAR_W = 0.6 * TYPE.chip;
/** A mono character of a trail (styles.hint: TYPE.eyebrow). */
const TRAIL_CHAR_W = 0.6 * TYPE.eyebrow;

/** The width a submenu's rows take whole – name, note, value, hint, check and › (the advance table, core/layout/textWidth). */
function submenuNeed(rows: readonly SubmenuRow[]): number {
  let need = 0;
  const column = keepsCheckColumn(rows, true);
  for (const r of rows) {
    let w = 2 * ROW_PAD + textWidth(r.label, 'medium', TYPE.chip);
    if (r.Icon) w += ROW_ICON_W + ROW_GAP;
    if (r.note) w += ROW_GAP + r.note.length * MONO_CHAR_W;
    if (r.value) w += ROW_GAP + textWidth(r.value, 'medium', TYPE.chip);
    if (r.hint) w += ROW_GAP + r.hint.length * MONO_CHAR_W + 8;
    if (r.trail) w += ROW_GAP + r.trail.length * TRAIL_CHAR_W;
    if (column) w += ROW_GAP + ROW_CHECK_W;
    need = Math.max(need, w);
  }
  return Math.ceil(need + 2 * MENU_INSET) + 1;
}

/**
 * Sammelrunde Los 1.0.1 (R14-GF17-G1; Robin N222 „nicht robust in jedem Format“): a submenu is as wide as its longest row needs
 * („Vormittag konzentriert, ohne Besprechungen 08:00–12:00“ was cut at 288 px with room beside it), at least SUBMENU_WIDTH, at most
 * SUBMENU_MAX and never wider than the free room on the wider side of its menu – it never covers more of its menu than before; only
 * beyond that a name ends in „…“.
 */
function submenuWidth(rows: readonly SubmenuRow[], rect: AnchorRect, menuLeft: number, viewport: { width: number }): number {
  return submenuWidthFor(submenuNeed(rows), rect, menuLeft, viewport.width, { min: SUBMENU_WIDTH, max: SUBMENU_MAX, inset: MENU_INSET });
}

/**
 * Where the submenu of the row `rect` stands (core placeSubmenu): beside its menu (at `menuLeft`, `menuTop`), else in the menu's
 * place – then with the room for its row back; and how wide it is (submenuWidth).
 */
function placeSub(rect: AnchorRect, menuLeft: number, menuTop: number, rows: readonly SubmenuRow[], rowH: number, viewport: { width: number; height: number }, preferLeft: boolean, ruleH = RULE_H, roomTop = 0) {
  const width = submenuWidth(rows, rect, menuLeft, viewport);
  const place = placeSubmenu(rect, menuLeft, submenuSize(rows, rowH, viewport, false, ruleH, width, roomTop), viewport, MENU_INSET, MENU_EDGE, preferLeft, menuTop, false, roomTop);
  return { ...(place.inPlace ? placeSubmenu(rect, menuLeft, submenuSize(rows, rowH, viewport, true, ruleH, width, roomTop), viewport, MENU_INSET, MENU_EDGE, preferLeft, menuTop, false, roomTop) : place), width };
}

/** A menu hidden behind a submenu in its place (P18-B4): neither seen nor reached. */
const COVERED_PROPS = { 'aria-hidden': true } as object;

interface SubMenuProps {
  rows: readonly SubmenuRow[];
  label: string;
  left: number;
  top: number;
  /** R14-GF17-G1: as wide as its rows need (submenuWidth, at least SUBMENU_WIDTH). */
  width: number;
  /** It stands in its parent's place (no room beside it, P18-B4): its first row leads back. */
  inPlace: boolean;
  /** R14-MF-G1: the room's top of a menu at an element (the head bar's bottom) – its submenus stay below it; 0 = the window's top. */
  roomTop: number;
  look: MenuLook;
  rowH: number;
  viewport: { width: number; height: number };
  /** The rows of the parent menu (their nodes) and the index of the one that opened this one: the focus goes back there. */
  returnRows: RefObject<(View | null)[]>;
  returnIndex: number;
  /** Close this submenu only. */
  onBack: () => void;
  /** A row was chosen: the whole menu closes and the row acts. */
  onChoose: (item: SubmenuRow) => void;
}

/**
 * The submenu of a row (r12c/p18; r14-mw, E23: the one level – its rows open none). It is mounted only while open, so its Esc layer
 * and its menu keys live and die with it: Esc and ← close just this level, the keys move inside it, the focus returns to the row
 * that opened it.
 */
function SubMenu({ rows, label, left, top, width, inPlace, roomTop, look, rowH, viewport, returnRows, returnIndex, onBack, onChoose }: SubMenuProps) {
  const theme = useTheme();
  const menuRef = useRef<View>(null);
  // read when the level closes (the parent row's node is there by then), not while rendering
  const returnRef = useMemo<RefObject<unknown>>(
    () => ({
      get current() {
        return returnRows.current[returnIndex] ?? null;
      },
    }),
    [returnRows, returnIndex],
  );
  useEscapeLayer(true, onBack);
  useMenuKeyboard(true, menuRef, { returnTo: returnRef });

  // in its parent's place the row back and its rule stand above the rows
  const ruleH = ruleHeight(look);
  const backH = inPlace ? rowH + ruleH : 0;
  const size = submenuSize(rows, rowH, viewport, inPlace, ruleH, width, roomTop);
  const scrolls = contextMenuHeight(rows, rowH, 0, ruleH) + backH > size.height;

  // ← closes this level – only while the focus lies in this menu
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft') return;
      const active = document.activeElement as HTMLElement | null;
      if (!(menuRef.current as unknown as HTMLElement | null)?.contains?.(active)) return;
      e.preventDefault();
      e.stopPropagation();
      onBack();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onBack]);

  const press = (item: SubmenuRow) => () => onChoose(item);
  // in its parent's place the first row leads back: ‹ and its own name, as a phone's menu does; a rule below it
  const back = inPlace ? (
    <View>
      <ContextMenuRow theme={theme} look={look} height={rowH} item={{ key: 'back', Icon: ChevronLeft, label, accessibilityLabel: `Zurück aus „${label}“`, onPress: onBack }} onPress={onBack} />
      <View style={[styles.rule, { marginVertical: (ruleH - 1) / 2, backgroundColor: theme.c.border }]} />
    </View>
  ) : null;
  const checkSlot = keepsCheckColumn(rows, true);
  const list = rows.map((r, i) => (
    <View key={r.key ?? r.label}>
      {r.ruleBefore && i > 0 ? <View style={[styles.rule, { marginVertical: (ruleH - 1) / 2, backgroundColor: theme.c.border }]} /> : null}
      <ContextMenuRow theme={theme} look={look} height={rowH} item={r} checkSlot={checkSlot} onPress={press(r)} />
    </View>
  ));
  return (
    <View
      ref={menuRef}
      accessibilityRole="menu"
      accessibilityLabel={label}
      style={[styles.menu, { left, top, width, maxHeight: size.height, backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow2 }, scrolls ? CUT_PAD : null]}
    >
      {back}
      {scrolls ? (
        <ScrollView {...SCROLL_AREA} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {list}
        </ScrollView>
      ) : (
        list
      )}
    </View>
  );
}

interface RowProps {
  theme: Theme;
  look: MenuLook;
  height: number;
  item: ContextMenuItem;
  /** The menu keeps the check's column in every row (ContextMenuProps.checkColumn). */
  checkColumn?: boolean;
  /** r14-kw: a list of choices keeps the check's column in every row, the hint and the times before it (keepsCheckColumn). */
  checkSlot?: boolean;
  /** Index of the row when it opens a submenu (web: data-submenu for the → key). */
  submenuIndex?: number;
  expanded?: boolean;
  onPress: () => void;
  ref?: (node: View | null) => void;
}

/** One row of a menu (also of the pinboard's sheet of pinboards, r14-pt: the same build, 36 / 44 px). */
export function ContextMenuRow({ theme, look, height, item, checkColumn, checkSlot, submenuIndex, expanded, onPress, ref }: RowProps) {
  const { Icon, label, note, hint, danger, submenu, checked } = item;
  const slot = !!checkSlot && !submenu;
  const disabled = !item.onPress && !submenu;
  const account = look === 'account';
  const view = look === 'view';
  // look `view`: the symbol 18 on the phone, 16 elsewhere (SPEZ N187 §3.1); r14-fo (E11): the phone's operation, also across
  const phone = usePhoneLayout();
  const iconSize = view ? (phone ? 18 : 16) : account ? 17 : 16;
  const iconColor = danger ? theme.c.bad : (item.iconColor ?? (view ? theme.c.ink2 : theme.c.muted));
  const web = Platform.OS === 'web';
  return (
    <Pressable
      ref={ref}
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      accessibilityRole="menuitem"
      accessibilityLabel={item.accessibilityLabel ?? label}
      accessibilityState={{ disabled, ...(checked !== undefined ? { checked } : {}) }}
      // a choice of a group is a radio item for the web's menu pattern, a switch a checkbox item (RN has no such roles)
      {...((checked !== undefined && web ? { role: item.toggle ? 'menuitemcheckbox' : 'menuitemradio', 'aria-checked': checked } : {}) as object)}
      {...(submenu && web ? { 'aria-haspopup': 'menu', 'aria-expanded': !!expanded, dataSet: { submenu: String(submenuIndex) } } : {})}
      style={({ hovered, pressed }: HoverState) => [
        styles.row,
        account ? styles.rowAccount : null,
        { minHeight: height },
        disabled && styles.disabled,
        {
          backgroundColor:
            !disabled && (pressed || expanded) ? (danger ? theme.c.badSoft : theme.c.controlPressed) : !disabled && hovered ? (danger ? theme.c.badSoft : theme.c.controlHover) : 'transparent',
        },
      ]}
    >
      {Icon ? <Icon size={iconSize} color={iconColor} strokeWidth={2} /> : null}
      {/* r14-gf17 (Überläufe Fund 6, „K…“): name, hint and value share one body – the name stands whole (up to the body's width),
          the hint and the value give way first and end in „…“; symbol, check and › stay outside it, so the name's 100 % is the
          room left for words */}
      <View style={styles.body}>
        {note ? (
          // the label with its note (r13-gk5): the word keeps its width, the note follows it 8 px later
          <View style={styles.labelWithNote}>
            <Text numberOfLines={1} style={[styles.labelNoted, { fontFamily: item.strong ? FONT.uiSemibold : FONT.uiMedium, color: danger ? theme.c.bad : theme.c.ink }]}>
              {label}
            </Text>
            <Text numberOfLines={1} style={[styles.hint, { fontFamily: FONT.mono, color: theme.c.muted }]}>
              {note}
            </Text>
          </View>
        ) : (
          <Text
            numberOfLines={1}
            style={[account || view ? styles.labelAccount : styles.label, item.trail || (item.valueSmall && item.value !== undefined) ? styles.labelYields : null, { fontFamily: item.strong ? FONT.uiSemibold : FONT.uiMedium, color: danger ? theme.c.bad : theme.c.ink }]}
          >
            {label}
          </Text>
        )}
        {item.trail ? (
          <Text numberOfLines={1} style={[styles.hint, styles.trail, { fontFamily: FONT.mono, color: theme.c.muted }]}>
            {item.trail}
          </Text>
        ) : null}
        {hint && !checkColumn ? (
          account ? (
            <Text numberOfLines={1} style={[styles.hintKey, styles.yields, { fontFamily: FONT.mono, color: theme.c.ink2, borderColor: theme.c.border }]}>
              {hint}
            </Text>
          ) : (
            <Text numberOfLines={1} style={[styles.hint, styles.yields, { fontFamily: FONT.mono, color: theme.c.muted }]}>
              {hint}
            </Text>
          )
        ) : null}
        {item.value !== undefined ? (
          <Text numberOfLines={1} style={[styles.value, item.valueSmall ? [styles.hint, styles.trail] : account || view ? styles.valueControl : null, { fontFamily: FONT.uiMedium, color: theme.c.muted }]}>
            {item.value}
          </Text>
        ) : null}
      </View>
      {checkColumn ? (
        // the hint and the check's column as one group: the hints of a choice end in one column (R13-GK5-G4)
        <View style={styles.checkTail}>
          {hint ? <Text style={[styles.hint, { fontFamily: FONT.mono, color: theme.c.muted }]}>{hint}</Text> : null}
          <View style={[styles.checkSlot, { width: view ? 16 : 15 }]}>{checked ? view ? <Check size={16} color={item.strong ? theme.c.accent : theme.c.ink2} strokeWidth={2} /> : <Check size={15} color={theme.c.accent} strokeWidth={2.4} /> : null}</View>
        </View>
      ) : slot ? (
        <View style={[styles.checkSlot, { width: view ? 16 : 15 }]}>{checked ? view ? <Check size={16} color={item.strong ? theme.c.accent : theme.c.ink2} strokeWidth={2} /> : <Check size={15} color={theme.c.accent} strokeWidth={2.4} /> : null}</View>
      ) : checked ? (
        view ? (
          <Check size={16} color={item.strong ? theme.c.accent : theme.c.ink2} strokeWidth={2} />
        ) : (
          <Check size={15} color={theme.c.accent} strokeWidth={2.4} />
        )
      ) : null}
      {submenu ? <ChevronRight size={15} color={theme.c.muted} strokeWidth={2} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  menu: { position: 'absolute', padding: 6, borderWidth: 1, borderRadius: RADIUS.surface },
  // R14-FO-G2: the rows of a cut menu take the room under its head and scroll
  cutRows: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  cutHead: { flexShrink: 0 },
  title: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, paddingHorizontal: 10, paddingTop: 4, paddingBottom: 6 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 10 },
  titleInline: { flex: 1, paddingHorizontal: 0 },
  square: { width: 8, height: 8, borderRadius: RADIUS.part },
  rule: { height: 1, marginHorizontal: 4, marginVertical: 4 },
  // r14-mf: a group's head – the eyebrow on the rows' symbol column (ROW_PAD), centred in its height
  groupHead: { height: MENU_GROUP_HEAD_H, justifyContent: 'center', paddingHorizontal: ROW_PAD },
  // pointerEvents as a style (RNW deprecation, Plan §6.7 Nr. 9)
  covered: { opacity: 0, pointerEvents: 'none' },
  row: { flexDirection: 'row', alignItems: 'center', gap: ROW_GAP, paddingHorizontal: ROW_PAD, borderRadius: RADIUS.part },
  rowAccount: { gap: 12 },
  disabled: { opacity: 0.55 },
  // r14-gf17: name, hint and value in one body between symbol and check
  body: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: ROW_GAP },
  // the row's name is never cut for a hint or a value (GF17 requirement 1): its own width, at most the body's; it takes the free room
  label: { flexGrow: 1, flexShrink: 0, flexBasis: 'auto', maxWidth: '100%', fontSize: TYPE.chip, lineHeight: LINE.chip },
  labelAccount: { flexGrow: 1, flexShrink: 0, flexBasis: 'auto', maxWidth: '100%', fontSize: TYPE.control, lineHeight: LINE.control },
  labelWithNote: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  labelNoted: { flexShrink: 1, fontSize: TYPE.chip, lineHeight: LINE.chip },
  checkTail: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  checkSlot: { alignItems: 'center', justifyContent: 'center' },
  // the row's current value (R13-GK3-G7, r14-gf17): quiet, at the right end; it gives way to the name and ends in „…“
  value: { flexShrink: 1, minWidth: 0, fontSize: TYPE.chip, lineHeight: LINE.chip, textAlign: 'right' },
  valueControl: { fontSize: TYPE.control, lineHeight: LINE.control },
  // GF17 requirement 1, the safety: a hint (a key) gives way too, it never pushes the name
  yields: { flexShrink: 1, minWidth: 0 },
  // R14-SCHLUSS-N1: beside a trail (a time range's bounds; r14-kr3 a small value) the name gives way, the trail stands whole
  labelYields: { flexShrink: 1, minWidth: 0 },
  trail: { flexShrink: 0 },
  hint: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  hintKey: { fontSize: TYPE.eyebrow - 1, lineHeight: LINE.eyebrow - 2, paddingHorizontal: 5, borderWidth: 1, borderRadius: RADIUS.part, overflow: 'hidden' },
});
