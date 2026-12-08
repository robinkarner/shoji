// The tray's column filter (r14-ka2, Auftrag runde14-1.0.2-teil-b Paket KA2 requirement 5; Attrappe A „Alle Spalten ▾“; ENTWURF R3
// „Filter als ein Wähler statt Chip-Wolke“): one selector instead of the cloud of chips that reached out of the tray at 1440 px
// (ENTWURF Selbstkritik 4). The same choices as the chips had – all columns or one – in the one menu hull (ContextMenu) with the
// column's colour dot, its name and its open count in a column (as „Ablage zeigt“, TrayWeekMenu), the chosen one checked. The
// button fills the tray's width, its face as high as a head control (controlSize: 34 with the mouse, 44 at the touch); a long name
// wraps to a second line instead of being cut (requirement 5 „kein Name hart abgeschnitten“). Its menu state is its own: opening
// it renders neither the calendar nor the tray.
// Nachbesserung r14-ka2 (R14-KA2-B4, G5): `compact` – across, lower than 500 px, the selector is a symbol in the drawer's head and
// its menu carries the tray's week too (`more`), so the drawer is mostly list there.
// Überholt durch r14-ka2: die Chip-Wolke „alle · Spalte · Spalte …“ (`filterChips`, `data-trayfilters`) in Leiste und Zeile.

import { ChevronDown, ListFilter } from 'lucide-react-native';
import { useCallback, useRef, useState } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, useWindowDimensions, View } from 'react-native';

import type { Column, Id } from '@/core/domain/types';
import { CALENDAR_HEAD } from '@/core/layout/calendarHead';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { anchorOf } from '@/ui/board/popupFocus';
import { Text } from '@/ui/common/AppText';
import { ContextMenu, type ContextMenuEntry, type ContextMenuItem, type MenuIcon } from '@/ui/common/ContextMenu';
import { controlSize } from '@/ui/common/IconButton';
import { ToolButton } from '@/ui/common/ToolButton';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

/** The filter's value: every column or one. */
export type TrayFilterValue = Id | 'all';

/** The words (requirement 5): the button and the menu's first row. */
export const TRAY_FILTER_ALL = 'Alle Spalten';
/** The menu's accessible name. */
export const TRAY_FILTER_MENU = 'Ablage filtern';

/** Web: `data-trayfilter` on the selector (tests; the overflow guard knew the chips as `data-trayfilters`). */
const FILTER_MARK: object = Platform.OS === 'web' ? { dataSet: { trayfilter: '1' } } : {};
/** The same mark on the compact selector (ToolButton's own web data). */
const FILTER_DATA = { trayfilter: '1' };
const HAS_POPUP_MENU = (Platform.OS === 'web' ? { 'aria-haspopup': 'menu' } : {}) as object;

/** The menu: wide enough for the longest seed names in one line (≈ 40 characters), never wider than the window less 16. */
const MENU_MAX_W = 400;
const MENU_MIN_W = 264;

export interface TrayFilterProps {
  theme: Theme;
  touch: boolean;
  /** The tray's columns (the visible ones, or all with „Ausgeblendete trotzdem zeigen“). */
  columns: readonly Column[];
  value: TrayFilterValue;
  /** Open items of the tray's week per choice – read when the menu opens, never per render. */
  countOf: (value: TrayFilterValue) => number;
  onChoose: (value: TrayFilterValue) => void;
  /**
   * r14-ka2 Nachbesserung (R14-KA2-B4, G5; Attrappe A `kalender-A-Z1ablage-844x390`): the selector as a symbol in the drawer's head
   * (the phone across, lower than 500 px) – chosen while it filters, its name says which; `more` rows follow in its menu (the
   * tray's week, which has no „⋯“ there). Absent: the selector as a row, exactly as before.
   */
  compact?: boolean;
  more?: () => readonly ContextMenuEntry[];
}

/** A column's dot in the menu (the row's symbol). */
function dotIcon(color: string): MenuIcon {
  return function Dot({ size = 16 }) {
    return (
      <View style={[styles.dotCell, { width: size, height: size }]}>
        <View style={[styles.dot, { backgroundColor: color }]} />
      </View>
    );
  };
}

export function TrayFilter({ theme, touch, columns, value, countOf, onChoose, compact, more }: TrayFilterProps) {
  const ref = useRef<View | null>(null);
  const [anchor, setAnchor] = useState<AnchorRect | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  const windowWidth = useWindowDimensions().width;
  const chosen = value === 'all' ? undefined : columns.find((c) => c.id === value);
  const name = chosen?.name ?? TRAY_FILTER_ALL;
  const entries: ContextMenuEntry[] = anchor
    ? [
        { key: 'all', label: TRAY_FILTER_ALL, hint: String(countOf('all')), checked: value === 'all', strong: value === 'all', onPress: () => onChoose('all') },
        ...columns.map<ContextMenuItem>((c) => ({
          key: c.id,
          Icon: dotIcon(theme.cat(c.colorKey)),
          label: c.name,
          hint: String(countOf(c.id)),
          accessibilityLabel: `Nur ${c.name}`,
          checked: value === c.id,
          strong: value === c.id,
          onPress: () => onChoose(c.id),
        })),
        ...(more ? more() : []),
      ]
    : [];
  const height = controlSize(CALENDAR_HEAD.controlH, touch);
  const open = anchor !== null;
  const menu = (
    <ContextMenu
      open={open}
      anchor={anchor ? { button: anchor, gap: 4 } : undefined}
      onClose={close}
      label={TRAY_FILTER_MENU}
      width={Math.max(MENU_MIN_W, Math.min(MENU_MAX_W, windowWidth - 16))}
      checkColumn
      entries={entries}
      returnTo={ref}
    />
  );
  if (compact) {
    return (
      <>
        <ToolButton
          ref={ref}
          theme={theme}
          height={height}
          icon={(c) => <ListFilter size={CALENDAR_HEAD.buttonIcon} color={c} strokeWidth={2} />}
          selected={chosen ? true : undefined}
          accessibilityLabel={`Ablage filtern: ${name}`}
          title={`Ablage filtern: ${name}`}
          popup={{ open }}
          webData={FILTER_DATA}
          onPress={(node) => anchorOf(node, (rect) => setAnchor(rect))}
        />
        {menu}
      </>
    );
  }
  return (
    <>
      <Pressable
        ref={ref}
        onPress={() => anchorOf(ref.current, (rect) => setAnchor(rect))}
        accessibilityRole="button"
        accessibilityLabel={`Ablage filtern: ${name}`}
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        {...HAS_POPUP_MENU}
        {...FILTER_MARK}
        style={[styles.hit, { minHeight: height }]}
      >
        {({ hovered, pressed }: HoverState) => {
          const lit = !!hovered || open;
          return (
            <View style={[styles.face, { minHeight: height, backgroundColor: pressed ? theme.c.controlPressed : lit ? theme.c.controlHover : theme.c.controlBg, borderColor: theme.c.controlBorder }]}>
              <ListFilter size={CALENDAR_HEAD.buttonIcon} color={lit ? theme.c.ink : theme.c.ink2} strokeWidth={2} />
              <Text numberOfLines={2} style={[styles.label, { fontFamily: FONT.uiSemibold, color: theme.c.ink }]}>
                {name}
              </Text>
              <ChevronDown size={CALENDAR_HEAD.buttonIcon} color={lit ? theme.c.ink : theme.c.ink2} strokeWidth={2} />
            </View>
          );
        }}
      </Pressable>
      {menu}
    </>
  );
}

const styles = StyleSheet.create({
  hit: { justifyContent: 'center', alignSelf: 'stretch', borderRadius: RADIUS.control },
  // the face: symbol, name (up to two lines), ▾ – 12 px inside, 8 between (the head's recipe)
  face: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 11, paddingVertical: 4, borderRadius: RADIUS.control, borderWidth: 1 },
  label: { flex: 1, fontSize: TYPE.control, lineHeight: LINE.control },
  dotCell: { alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
