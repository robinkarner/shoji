// The bar of the multiple choice (r13-u12, Robin N061 V332, N073 Frage 17; U-E14, U12 requirement 4): „3 ausgewählt · Erledigt ·
// Verschieben … · Löschen · Fertig“ at the place of the floating „+“ (bottom right; the „+“ gives way while it shows), from two
// chosen cards and in the touch mode „Auswählen“ from its start (actions dimmed until one is chosen). Each action is ONE store
// action with ONE undo entry: „Erledigt“ checks all (when all are done already: „Wieder offen“), „Verschieben …“ opens the groups
// Woche, Spalte, Tag, Zeitbereich for all, „Löschen“ asks once (U-E9); „Fertig“ lets the choice go and ends the mode.
// Design (the lead decides, Robin N043): one floating panel in `surface` with border and shadow2 like the „+“'s column choice, the
// count in ink at the left, the actions as quiet ghost chips with their symbol (the bin in `bad`, a calm warning without a red
// fill), a hairline before „Fertig“; at the touch every target is 44 px (Chip, D7); below 600 px the three actions show only their
// symbol (name and tooltip stay), so the bar fits a 360-px phone. The toast stands above it while it shows.
// It reads only the choice and the few fields it shows: a change of the choice renders this bar and the changed cards, never the
// board (BoardBottom swaps it with the „+“ as its own child).

import { CircleCheck, MoveRight, Trash2 } from 'lucide-react-native';
import { type ReactNode, type Ref, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, type LayoutChangeEvent, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';

import { shownDone } from '@/core/domain/doneFilter';
import { canCheck } from '@/core/domain/itemKind';
import { chosenLabel, selectionBarShown } from '@/core/domain/multiSelect';
import type { Id, Item } from '@/core/domain/types';
import { fabAboveSafeArea } from '@/core/layout/fabCorner';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { useRenderProbe } from '@/dev/renderProbe';
import { moveManyRows } from '@/ui/app/moveManyMenu';
import { useViewSceneActive } from '@/ui/app/viewScene';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { ContextMenu } from '@/ui/common/ContextMenu';
import { FAB_RIGHT } from '@/ui/common/CreateFab';
import { isTouchPointer } from '@/ui/common/IconButton';
import { setToastBottomInset } from '@/ui/common/toastInset';
import { useAppStore } from '@/ui/state/appStore';
import { endBoardSelection, escapeBoardSelection, useBoardSelection } from '@/ui/state/boardSelection';
import { useItemDeleteAsk } from '@/ui/state/itemUi';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { anchorOf } from './popupFocus';

/** Below this window width the three actions show only their symbol (a 360-px phone holds the bar in one row). */
const LABELS_FROM = 600;
/** Visible height of the bar's chips (with the mouse; at the touch their hit area is 44 px, Chip). */
const FACE_MOUSE = 30;
const FACE_TOUCH = 36;
/** Gap between the bar and the toast above it. */
const TOAST_GAP = 12;
/** Web: the bar's mark (tests). */
const BAR_MARK = (Platform.OS === 'web' ? { dataSet: { selectionbar: '1' } } : {}) as object;

export interface SelectionBarProps {
  theme: Theme;
  /** The safe area below and more room below (a scroll bar at the board's foot), the distance from the right edge. */
  insetBottom: number;
  extraBottom?: number;
  right?: number;
}

/** Every chosen task done already (then „Erledigt“ reopens: „Wieder offen“). */
function allTasksDone(items: Record<Id, Item>, ids: readonly Id[]): boolean {
  let tasks = 0;
  for (const id of ids) {
    const it = items[id];
    if (!it || !canCheck(it)) continue;
    tasks++;
    if (it.doneAt === undefined) return false;
  }
  return tasks > 0;
}

interface BarActionProps {
  ref?: Ref<View>;
  theme: Theme;
  face: number;
  /** Text beside the symbol (else the symbol alone, the name as tooltip). */
  labeled: boolean;
  disabled: boolean;
  mark: string;
  label: string;
  Icon: typeof CircleCheck;
  /** The symbol's own colour (the bin: bad), else the chip's. */
  color?: string;
  onPress: () => void;
}

/** One action of the bar: a quiet ghost chip with its symbol. */
function BarAction({ ref, theme, face, labeled, disabled, mark, label, Icon, color, onPress }: BarActionProps) {
  return (
    <Chip
      ref={ref}
      theme={theme}
      variant="ghost"
      height={face}
      label={labeled ? label : undefined}
      accessibilityLabel={label}
      title={labeled ? undefined : label}
      glyph={(c) => <Icon size={16} color={color ?? c} strokeWidth={2} />}
      disabled={disabled}
      onPress={onPress}
      webData={{ selectionaction: mark }}
    />
  );
}

export function SelectionBar({ theme, insetBottom, extraBottom = 0, right = FAB_RIGHT }: SelectionBarProps) {
  useRenderProbe('SelectionBar');
  const chosen = useBoardSelection((s) => s.chosen);
  const reopen = useAppStore((s) => allTasksDone(s.items, chosen));
  const { width } = useWindowDimensions();
  const touch = isTouchPointer();
  const labeled = width >= LABELS_FROM;
  const n = chosen.length;
  const none = n === 0;
  // at the „+“'s place (r14-gf7: in the corner, on the safe area's edge; fabCorner) – above the safe area, which Toast adds itself
  const lift = fabAboveSafeArea(insetBottom) + extraBottom;
  const [menu, setMenu] = useState<AnchorRect | undefined>(undefined);
  // r13-g28 (web): the bar's button that opened the menu – the dialog of its week list gives the focus back there
  const [menuFrom, setMenuFrom] = useState<HTMLElement | null>(null);
  const moveRef = useRef<View>(null);
  const deleteRef = useRef<View>(null);

  // the toast above the bar (Toast adds the safe area itself) while the board is the shown view – the board stays mounted under
  // another view (D2), its bar must not lift that view's toast; back to its default when the bar goes
  const active = useViewSceneActive();
  const [height, setHeight] = useState(0);
  const onLayout = useCallback((e: LayoutChangeEvent) => setHeight(e.nativeEvent.layout.height), []);
  useEffect(() => {
    setToastBottomInset(active && height > 0 ? lift + height + TOAST_GAP : null);
  }, [active, height, lift]);
  useEffect(() => () => setToastBottomInset(null), []);
  // Android's back: first the choice, then the mode (as Esc) – only while the board is shown
  useEffect(() => {
    if (!active) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => escapeBoardSelection());
    return () => sub.remove();
  }, [active]);

  const done = () => {
    if (none) return;
    void useAppStore
      .getState()
      .setItemsDone(chosen)
      .then(() => {
        // „Erledigte ausblenden“ takes the checked cards away: they leave the choice too (nothing chosen out of sight)
        const s = useAppStore.getState();
        if (s.settings.hideDone) useBoardSelection.getState().keep(chosen.filter((id) => !!s.items[id] && !shownDone(s.items[id])));
      });
  };
  const openMove = () => {
    if (!none)
      anchorOf(moveRef.current, (rect, el) => {
        setMenuFrom(el);
        setMenu(rect);
      });
  };
  const closeMove = useCallback(() => setMenu(undefined), []);
  const ask = () => {
    if (none) return;
    anchorOf(deleteRef.current, (rect, el) => useItemDeleteAsk.getState().open(chosen[chosen.length - 1], rect, el, undefined, { many: chosen }));
  };

  // the menu's rows for the cards chosen when it opens (read then, no subscription); a move lets the choice go – the cards stand
  // elsewhere now (the bar's decision, like the deletion; „Erledigt“ keeps it)
  const entries = useMemo(() => {
    if (!menu) return [];
    const s = useAppStore.getState();
    const list = chosen.flatMap((id) => (s.items[id] ? [s.items[id]] : []));
    return moveManyRows({ items: list, columns: s.columns, hiddenColumnIds: s.settings.hiddenColumnIds, timeRanges: s.timeRanges, cat: theme.cat, onMoved: () => useBoardSelection.getState().clear(), origin: () => menuFrom });
  }, [menu, menuFrom, chosen, theme]);

  const face = touch ? FACE_TOUCH : FACE_MOUSE;
  const look = { theme, face, labeled, disabled: none };

  return (
    <>
      <View
        onLayout={onLayout}
        role="toolbar"
        aria-label="Mehrfachauswahl"
        style={[styles.bar, { right, bottom: lift + insetBottom, maxWidth: width - 2 * Math.min(right, 16), backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow2 }]}
        {...BAR_MARK}
      >
        <Text aria-live="polite" numberOfLines={1} style={[styles.count, { fontFamily: FONT.uiSemibold, color: theme.c.ink }]}>
          {chosenLabel(n)}
        </Text>
        <BarAction {...look} mark="done" label={reopen ? 'Wieder offen' : 'Erledigt'} Icon={CircleCheck} onPress={done} />
        <BarAction {...look} ref={moveRef} mark="move" label="Verschieben …" Icon={MoveRight} onPress={openMove} />
        <BarAction {...look} ref={deleteRef} mark="delete" label="Löschen" Icon={Trash2} color={theme.c.bad} onPress={ask} />
        <View style={[styles.rule, { backgroundColor: theme.c.border }]} />
        <Chip theme={theme} variant="ghost" height={face} label="Fertig" accessibilityLabel="Fertig" onPress={endBoardSelection} webData={{ selectionaction: 'finish' }} />
      </View>
      <ContextMenu open={!!menu} anchor={menu ? { button: menu } : undefined} onClose={closeMove} label="Verschieben nach …" entries={entries} />
    </>
  );
}

/**
 * The board's foot (Board, MobileBoard): the bar while the multiple choice shows it, else the floating „+“ (`fab`; none with the
 * mouse). Its own child, so the choice renders this and never the board. r14-ma1 (requirement 3): leaving the view lets the choice
 * go and ends the mode (the board stays mounted under another view) – also the one card chosen with the mouse, which has no bar.
 */
export function BoardBottom({ fab, ...bar }: SelectionBarProps & { fab: ReactNode }) {
  const shown = useBoardSelection((s) => selectionBarShown(s.chosen.length, s.mode));
  const active = useViewSceneActive();
  const wasActive = useRef(active);
  useEffect(() => {
    // only the change itself: a board mounted anew under another view (the window turned there) ends nothing
    if (wasActive.current && !active) endBoardSelection();
    wasActive.current = active;
  }, [active]);
  return <>{shown ? <SelectionBar {...bar} /> : fab}</>;
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 2, paddingVertical: 4, paddingLeft: 14, paddingRight: 4, borderWidth: 1, borderRadius: RADIUS.surface },
  count: { fontSize: TYPE.control, lineHeight: LINE.control, marginRight: 8, flexShrink: 1 },
  rule: { width: 1, height: 20, marginHorizontal: 4 },
});
