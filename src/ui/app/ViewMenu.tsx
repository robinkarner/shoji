// The menu „Ansicht“ of every page (r13-gk3; Robin N187 „Macht da einfach ein Standard-Einstellungsmenü, das sich pro Seite
// einfach ändert, ganz rechts“; docs/runde13/n187/SPEZ.md §3, R5-E3). One look for all pages: the one menu hull (ContextMenu, look
// `view`) min(window − 16, 320) wide (since Sammelrunde Los 1.0.2-C; before 288 from 768 px), right-aligned with the bare symbol button of the bar, 6 px under its hairline;
// the head „ANSICHT · <SEITE>“ with the page's symbol is its only reference to the page; rows 36 / 44 with symbol, text and check;
// „Details-Seite“ is one row with the small switch „Links | Rechts“. Switches and the side act and the menu stays open (`toggle`,
// `stay`), commands close it. The rows come from core/layout/viewMenu.
// One host at the app root for the week board, the calendar, the day plan (r14-tp2) and the Markdown editor; the pinboard draws the same look from its
// own component (CanvasTabActions: its pinboards' dialogs live there), with the same pieces from here (ViewMenuFrame,
// viewMenuEntries). A view switch closes the menu (W10). The store keeps the last shown column (its row is dimmed).
// History: r13-u13 (U13, U-E15) built the menu „Ansicht ▾“ of board and calendar, r13-g32 „Kurznotizen im Kasterl“, r13-kl1 the side
// of the details. Überholt durch N187 (r13-gk3): der Chip „Ansicht ▾“ im Reiter der Seite, die Gruppe „Details“ mit zwei Zeilen.

import { CalendarSearch, CircleCheck, Clock, FileInput, List, Maximize, MousePointer2, Pencil, Rows3, SquareDashedMousePointer, TextAlignStart, Trash2 } from 'lucide-react-native';
import { type ReactNode, useCallback, useMemo } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { create } from 'zustand';

import { type PanelSideView, sideEdge } from '@/core/layout/breakpoints';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { SIDE_LABEL } from '@/core/layout/panelSide';
import { menuGapBelowBar } from '@/core/layout/topbarFit';
import { boardMenuRows, calendarMenuRows, dayplanMenuRows, libraryMenuRows, type NoteRoom, panelSideRowName, VIEW_MENU_LABEL, type ViewMenuCommand, viewMenuHead, type ViewMenuRow } from '@/core/layout/viewMenu';
import { setBoardSelectMode, setColumnsEditMode } from '@/ui/board/boardModes';
import { emitCalendarCommand } from '@/ui/calendar/calendarCommands';
import { selectCalendarDoneCount } from '@/ui/calendar/calendarPeriod';
import { useCalendarHeadModes } from '@/ui/calendar/headModes';
import { Text } from '@/ui/common/AppText';
import { ContextMenu, type ContextMenuEntry, MENU_INSET, type MenuAnchor, type MenuIcon, ROW_GAP, ROW_PAD, type SubmenuRow } from '@/ui/common/ContextMenu';
import { isTouchPointer } from '@/ui/common/IconButton';
import { Segmented } from '@/ui/common/Segmented';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { requestBoardWeekPick } from '@/ui/common/WeekJump';
import { selectDayplanDoneCount } from '@/ui/dayplan/dayHeadData';
import { importMarkdownFiles } from '@/ui/library/libraryActions';
import { selectBoardDoneCount, useAppStore } from '@/ui/state/appStore';
import { useBoardSelection } from '@/ui/state/boardSelection';
import { setCardNotesPref, useCardNotesPref } from '@/ui/state/cardNotesPref';
import { setPanelSide, usePanelSidePref } from '@/ui/state/panelSidePref';
import { FONT, LINE, MENU_ROW, RADIUS, TRACKING, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

import { registerTransientLayer } from './transientLayers';
import { VIEW_ICONS } from './ViewIcons';
import { VIEW_LABEL, type ViewKey } from './views';

/** The pages whose menu this host draws (the pinboard draws its own, CanvasTabActions); r14-tp2 (TP-E11) the day plan's too. */
export type ViewMenuView = 'board' | 'calendar' | 'library' | 'dayplan';

/**
 * Width of the menu: min(window − 16, 320) in every format and view (SPEZ §3.1 had 288 from 768 px, the phone's form below;
 * Sammelrunde Los 1.0.2-C, R14-SCHLUSS-B-P2, Gestaltungsdetail N043: one width – the calendar's with „Raster“ – so the menu no
 * longer changes its width between „Tag“ and „Woche“ or between the views).
 */
const VIEW_MENU_W_MAX = 320;
/** The head: padding 8 | 6 around one line of 16. */
export const VIEW_MENU_HEAD_H = 8 + 16 + 6;

/**
 * The menu's width (VIEW_MENU_W_MAX). Sammelrunde Los 1.0.2-B (R14-KA2-B8, Robin N222 „brutale Schlitzer“): the row „Raster“ with
 * its switch „Zeitbereiche | Stunden“ needs 320 px – at 288 the switch left the name 37 of its 43 px („Ra…“); Sammelrunde Los
 * 1.0.2-C (R14-SCHLUSS-B-P2): every menu „Ansicht“ that wide, with or without that row.
 */
export function viewMenuWidth(windowWidth: number): number {
  return Math.min(windowWidth - 16, VIEW_MENU_W_MAX);
}

interface ViewMenuState {
  /** The button's rectangle in the window; null = closed. */
  anchor: AnchorRect | null;
  /** The button: the focus goes back to it. */
  owner: View | null;
  /** Whose button opened it (that one shows its open face). */
  view: ViewMenuView | null;
}

const CLOSED: ViewMenuState = { anchor: null, owner: null, view: null };
const useViewMenuState = create<ViewMenuState>(() => CLOSED);

// a view switch closes the menu (r12fs/fs5, W10)
registerTransientLayer(() => {
  if (useViewMenuState.getState().anchor) useViewMenuState.setState(CLOSED);
});

/** The window rectangle of a button of the bar (web: its DOM box; native: measureInWindow). */
export function measureBarButton(owner: View | null, done: (rect: AnchorRect) => void): void {
  if (!owner) return done({ x: 16, y: 16, width: 0, height: 38 });
  if (Platform.OS === 'web') {
    const r = (owner as unknown as HTMLElement).getBoundingClientRect?.();
    if (r) return done({ x: r.left, y: r.top, width: r.width, height: r.height });
  }
  owner.measureInWindow((x, y, width, height) => done({ x, y, width, height }));
}

/** Open `view`'s menu under the button `owner`. */
export function openViewMenu(owner: View | null, view: ViewMenuView): void {
  measureBarButton(owner, (anchor) => useViewMenuState.setState({ anchor, owner, view }));
}

/** Is `view`'s menu open (its button shows the open face)? */
export function useViewMenuOpen(view: ViewMenuView): boolean {
  return useViewMenuState((s) => s.anchor !== null && s.view === view);
}

/**
 * Where a menu of the bar stands: right-aligned with its button, 6 px under the bar's hairline – always under it (R14-FO-G2: in a
 * low window, the iPhone across, the menu keeps its place and its rows scroll instead of covering the button).
 */
export function barMenuAnchor(button: AnchorRect, phone: boolean): MenuAnchor {
  return { button, gap: menuGapBelowBar(button.height, isTouchPointer(), phone), below: true };
}

/** The head of the menu: the page's symbol 14 and „ANSICHT · <SEITE>“ (Inter 600 12/16, capitals, tracking 1.1, muted). */
export function ViewMenuHead({ view }: { view: ViewKey }) {
  const theme = useTheme();
  const Icon = VIEW_ICONS[view];
  return (
    <View style={styles.head}>
      <Icon size={14} color={theme.c.muted} strokeWidth={2} />
      <Text numberOfLines={1} style={[styles.headText, { fontFamily: FONT.uiSemibold, color: theme.c.muted }]}>
        {viewMenuHead(VIEW_LABEL[view])}
      </Text>
    </View>
  );
}

export interface ViewMenuFrameProps {
  view: ViewKey;
  /** The button's rectangle; null = closed. */
  anchor: AnchorRect | null;
  entries: readonly ContextMenuEntry[];
  onClose: () => void;
  returnTo?: { current: unknown };
}

/** The menu's frame: the one hull in the look `view`, with the head, at the bar's button. */
export function ViewMenuFrame({ view, anchor, entries, onClose, returnTo }: ViewMenuFrameProps) {
  const { width } = useWindowDimensions();
  const phone = usePhoneLayout();
  return (
    <ContextMenu
      open={anchor !== null}
      anchor={anchor ? barMenuAnchor(anchor, phone) : undefined}
      onClose={onClose}
      label={VIEW_MENU_LABEL}
      look="view"
      title={<ViewMenuHead view={view} />}
      titleHeight={VIEW_MENU_HEAD_H}
      entries={entries}
      width={viewMenuWidth(width)}
      returnTo={returnTo}
    />
  );
}

/** A column's colour square as the row's symbol: 10 × 10, corner 3, in the 16-px symbol box (one component per colour). */
const swatches = new Map<string, MenuIcon>();
function swatchIcon(color: string): MenuIcon {
  let Icon = swatches.get(color);
  if (!Icon) {
    Icon = function Swatch({ size = 16 }: { size?: number }) {
      return (
        <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 10, height: 10, borderRadius: RADIUS.part, backgroundColor: color }} />
        </View>
      );
    };
    swatches.set(color, Icon);
  }
  return Icon;
}

/** The symbols of the commands. */
const COMMAND_ICONS: Readonly<Record<ViewMenuCommand, MenuIcon>> = {
  editColumns: Pencil,
  selectMany: MousePointer2,
  // r14-pt (E61): every card of the pinboard
  selectAll: SquareDashedMousePointer,
  // Nachbesserung r14-hw (R14-HW-B2): „Woche wählen …“ – the date picker's way to a week
  pickWeek: CalendarSearch,
  editRanges: Rows3,
  fit: Maximize,
  import: FileInput,
  orphans: Trash2,
};

const SIDE_OPTIONS = (['left', 'right'] as const).map((edge) => ({ value: edge, label: SIDE_LABEL[edge], accessibilityLabel: panelSideRowName(edge) }));

/**
 * „Details-Seite“ with the small switch „Links | Rechts“ (SPEZ §3.1, §4.1 size s): its two segments are the menu's radio items
 * („Details links“, „Details rechts“) – they act at once and the menu stays open.
 */
function PanelSideRow({ theme, label, edge, view, height }: { theme: Theme; label: string; edge: 'left' | 'right'; view: PanelSideView | null; height: number }) {
  return (
    <View style={[styles.sideRow, { minHeight: height }]}>
      <Text numberOfLines={1} style={[styles.sideLabel, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>
        {label}
      </Text>
      <Segmented theme={theme} size="s" itemRole="menuitemradio" value={edge} options={SIDE_OPTIONS} onChange={(e) => view && setPanelSide(view, e)} />
    </View>
  );
}

/** r14-ka1: the grid's two values with the head's accessible names (specs press „Zeitbereiche anzeigen“, „Stunden anzeigen“). */
const MODE_ROW_OPTIONS = [
  { value: 'ranges' as const, label: 'Zeitbereiche', accessibilityLabel: 'Zeitbereiche anzeigen' },
  { value: 'hours' as const, label: 'Stunden', accessibilityLabel: 'Stunden anzeigen' },
];

/**
 * r14-ka1 (requirement 5): „Raster“ with the small switch „Zeitbereiche | Stunden“; its segments are radio items that act at once,
 * the menu stays open (the calendar's head on the phone has no room for the pair). Nachbesserung (R14-KA1-G5, G1 Einheit): a row
 * of the menu like „Erledigte anzeigen“ – its symbol (the clock of the head's „Stunden“, as large and as quiet as the rows'
 * symbols, look `view`) in the symbol column, the name in the text column; before the name stood in the symbol column and read
 * half as a group's head.
 */
function CalendarModeRow({ theme, label, ranges, height }: { theme: Theme; label: string; ranges: boolean; height: number }) {
  const phone = usePhoneLayout();
  return (
    <View style={[styles.sideRow, { minHeight: height }]}>
      <Clock size={phone ? 18 : 16} color={theme.c.ink2} strokeWidth={2} />
      <Text numberOfLines={1} style={[styles.sideLabel, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>
        {label}
      </Text>
      <Segmented
        theme={theme}
        size="s"
        itemRole="menuitemradio"
        value={ranges ? 'ranges' : 'hours'}
        options={MODE_ROW_OPTIONS}
        onChange={(v) => void useAppStore.getState().updateSettings({ timeRangesEnabled: v === 'ranges' })}
      />
    </View>
  );
}

export interface ViewMenuHandlers {
  /** A command's press (the menu has closed). */
  command: (key: ViewMenuCommand) => void;
  /** The view whose side of the details the switch sets. */
  panelView: PanelSideView | null;
  /** The pinboard as a list on or off. */
  toggleList?: () => void;
  /** The phone's pinboards (a submenu: choose, new, rename, delete). */
  pinboards?: readonly SubmenuRow[];
}

/** The rows as the menu draws them. */
export function viewMenuEntries(rows: readonly ViewMenuRow[], theme: Theme, h: ViewMenuHandlers): ContextMenuEntry[] {
  const rowH = isTouchPointer() ? MENU_ROW.touch : MENU_ROW.item;
  return rows.map((row): ContextMenuEntry => {
    switch (row.kind) {
      case 'command':
        return { key: row.key, Icon: COMMAND_ICONS[row.key], label: row.label, hint: row.hint, ruleBefore: row.ruleBefore, onPress: row.enabled ? () => h.command(row.key) : undefined };
      case 'done':
        return {
          key: row.key,
          Icon: CircleCheck,
          label: row.label,
          hint: row.count > 0 ? String(row.count) : undefined,
          accessibilityLabel: row.name,
          checked: row.on,
          toggle: true,
          ruleBefore: row.ruleBefore,
          onPress: () => {
            const s = useAppStore.getState();
            void s.updateSettings({ hideDone: !s.settings.hideDone });
          },
        };
      case 'cardNotes':
        return { key: row.key, Icon: TextAlignStart, label: row.label, checked: row.on, toggle: true, ruleBefore: row.ruleBefore, onPress: () => setCardNotesPref(!useCardNotesPref.getState().on) };
      case 'panelSide':
        return { key: row.key, block: <PanelSideRow theme={theme} label={row.label} edge={row.edge} view={h.panelView} height={rowH} />, height: rowH, ruleBefore: row.ruleBefore };
      case 'calendarMode':
        return { key: row.key, block: <CalendarModeRow theme={theme} label={row.label} ranges={row.ranges} height={rowH} />, height: rowH, ruleBefore: row.ruleBefore };
      case 'title':
        return { key: row.key, block: <GroupTitle text={row.label} theme={theme} />, height: GROUP_TITLE_H, ruleBefore: row.ruleBefore };
      case 'column':
        return {
          key: row.key,
          Icon: swatchIcon(theme.cat(row.colorKey)),
          label: row.label,
          accessibilityLabel: row.name,
          checked: row.on,
          toggle: true,
          value: row.note,
          valueSmall: true,
          // the last shown column stays (the store keeps it too): dimmed, without a press
          onPress: row.last ? undefined : () => void useAppStore.getState().toggleHiddenColumn(row.id),
        };
      case 'list':
        return { key: row.key, Icon: List, label: row.label, checked: row.on, toggle: true, ruleBefore: row.ruleBefore, onPress: h.toggleList };
      case 'pinboards':
        return { key: row.key, Icon: VIEW_ICONS.canvas, label: row.label, value: row.value, accessibilityLabel: row.name, submenu: h.pinboards ?? [] };
    }
  });
}

/**
 * r14-kr3 (E58): the room for words in the row of a column that is hidden but shown in the calendar – the menu without its inset, the
 * row's padding, the symbol and its gap (no check); 2 px for the platform's own rounding.
 */
function noteRoom(windowWidth: number, phone: boolean): NoteRoom {
  return { room: viewMenuWidth(windowWidth) - 2 * (MENU_INSET + ROW_PAD) - (phone ? 18 : 16) - ROW_GAP - 2, gap: ROW_GAP, size: TYPE.eyebrow };
}

/** A group's head in the menu (SPEZ §3.1: Inter 600 12/16 muted, padding 8 10 4). */
const GROUP_TITLE_H = 8 + 16 + 4;
function GroupTitle({ text, theme }: { text: string; theme: Theme }): ReactNode {
  return (
    <Text numberOfLines={1} style={[styles.groupTitle, { fontFamily: FONT.uiSemibold, color: theme.c.muted }]}>
      {text}
    </Text>
  );
}

/** The host of the week board's, the calendar's and the Markdown editor's menu (at the app root). */
export function ViewMenuHost() {
  const theme = useTheme();
  const anchor = useViewMenuState((s) => s.anchor);
  const view = useViewMenuState((s) => s.view);
  const open = anchor !== null;
  const columns = useAppStore((s) => s.columns);
  const hiddenColumnIds = useAppStore((s) => s.settings.hiddenColumnIds);
  const hideDone = useAppStore((s) => s.settings.hideDone);
  const rangesMode = useAppStore((s) => s.settings.timeRangesEnabled);
  // counted only while the menu is open (a number: a change elsewhere renders nothing); r14-kr3 (E58): in the calendar its period's;
  // r14-tp2 (TP-E11): in the day plan the shown day's
  const doneCount = useAppStore((s) => (!open ? 0 : view === 'calendar' ? selectCalendarDoneCount(s) : view === 'dayplan' ? selectDayplanDoneCount(s) : selectBoardDoneCount(s)));
  const showHidden = useAppStore((s) => s.settings.showHiddenInCalendar);
  const { width } = useWindowDimensions();
  const cardNotes = useCardNotesPref((s) => open && s.on);
  const selecting = useBoardSelection((s) => s.mode);
  // from 768 px the side of the details (below, the details are a page); the columns edit mode only where there are column heads;
  // r14-fo (E11): the phone's operation also across below 500 px high
  const phone = usePhoneLayout();
  // r14-ka2 Nachbesserung (R14-KA2-B2, G1): the calendar's wide head without its mode switch (beside the open bar at 780 px, beside
  // a details overlay) – the menu offers it as on the phone
  const headModesAway = useCalendarHeadModes((s) => s.away);
  const panelView: PanelSideView | null = view === 'board' || view === 'calendar' || view === 'dayplan' ? view : null;
  const panelSide = usePanelSidePref((s) => (open && panelView ? sideEdge('selection', panelView, s.sides) : 'left'));
  // the focus goes back to the button
  const owner = useViewMenuState((s) => s.owner);
  const returnTo = useMemo(() => ({ current: owner as unknown }), [owner]);
  const close = useCallback(() => useViewMenuState.setState(CLOSED), []);
  const touch = isTouchPointer();

  const entries = useMemo((): ContextMenuEntry[] => {
    if (!open || !view) return [];
    const side = phone ? undefined : panelSide;
    const base = { hideDone, doneCount, columns, hiddenColumnIds, panelSide: side };
    const rows =
      view === 'board'
        ? boardMenuRows({ ...base, cardNotes, editColumns: !phone, selectMany: touch ? { on: selecting } : undefined, pickWeek: !phone })
        : view === 'calendar'
          ? calendarMenuRows({ ...base, rangesMode, modes: phone || headModesAway, hiddenShown: showHidden ? noteRoom(width, phone) : undefined })
          : view === 'dayplan'
            ? dayplanMenuRows({ ...base, cardNotes })
            : libraryMenuRows();
    return viewMenuEntries(rows, theme, {
      panelView,
      command: (key) => {
        if (key === 'editColumns') setColumnsEditMode(true);
        else if (key === 'selectMany') setBoardSelectMode(!useBoardSelection.getState().mode, phone);
        // Nachbesserung r14-hw (R14-HW-B2): the corner's week picker, docked under the menu's button, the focus back to it
        else if (key === 'pickWeek') requestBoardWeekPick(anchor ? { rect: anchor, el: Platform.OS === 'web' ? (owner as unknown as HTMLElement | null) : null } : undefined);
        else if (key === 'editRanges') void emitCalendarCommand({ kind: 'editRanges' });
        else if (key === 'import') void importMarkdownFiles();
      },
    });
  }, [open, view, phone, headModesAway, panelSide, hideDone, doneCount, columns, hiddenColumnIds, showHidden, width, cardNotes, touch, selecting, rangesMode, theme, panelView, anchor, owner]);

  return <ViewMenuFrame view={view ?? 'board'} anchor={anchor} entries={entries} onClose={close} returnTo={returnTo} />;
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingTop: 8, paddingBottom: 6 },
  headText: { flexShrink: 1, fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, letterSpacing: TRACKING.eyebrow, textTransform: 'uppercase' },
  // the switch ends where the rows' checks end (the row's inner padding 10, R13-GK3-G2)
  sideRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10 },
  sideLabel: { flex: 1, fontSize: TYPE.control, lineHeight: LINE.control },
  groupTitle: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, paddingHorizontal: 10, paddingTop: 8, paddingBottom: 4 },
});
