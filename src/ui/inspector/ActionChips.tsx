// „Aktionen“ (r12fs/fs8 Anf. 4, FS-E12): what only the „⋯“ menu offered – quiet ghost chips with their symbol, wrapping, from the
// first frame (three chips, no data to load). „Duplizieren“ opens the copy's title marked (`fromDetails`: in the details, else in
// the item where it stands, as the menu does), „Kopie nächste Woche“ names the week in its toast, „Auf Pinnwand legen …“ lays the
// item on the one pinboard at once (toast with „Anzeigen“) or offers the choice in a menu. Each one undo entry. r14-gf17 (GF17
// requirement 7, K16): the names come from the one table (core/domain/menuText ACTION_NAMES) the item menu uses too.
// r14-kl (Robin N224 question 9, E4; Systemanalyse N6): one section for the details and the calendar's detail card – the card's „⋯“
// is gone, its ways stand there as the details' sections. The pinboard choice is the section's own state (before r14-kl the
// Inspector's): per item, only while its view is the visible one; a view switch closes it like every menu (W10), and it goes with
// the section (unmount). Opening it renders neither the details nor the card.
// r14-dz (Auftrag runde14-1.0.2-teil-d Paket DZ, E46; Robin N283 „Aktionen … in einem eigenen Bereich … wie in A … so
// untereinander“): in the details the section is a list of rows in the menus' build (ActionRow: symbol, whole name from
// ACTION_NAMES, with a mouse the key; 36 / 44 px) under a line in borderStrong; the detail card keeps the chips. A press does what
// it did (one action, one undo entry, the same toast).

import { Copy, CopyPlus } from 'lucide-react-native';
import { type ComponentType, type Ref, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';

import { ACTION_NAMES } from '@/core/domain/menuText';
import type { Id, Item } from '@/core/domain/types';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { registerTransientLayer } from '@/ui/app/transientLayers';
import { PinboardIcon } from '@/ui/app/ViewIcons';
import { useViewSceneActive } from '@/ui/app/viewScene';
import { anchorOf } from '@/ui/board/popupFocus';
import { placeOnCanvas, placeOnCanvasRow } from '@/ui/canvas/placeOnCanvas';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { ContextMenu, SUBMENU_WIDTH } from '@/ui/common/ContextMenu';
import { MOD_KEY, SHIFT_KEY } from '@/ui/common/platformProps';
import { Section } from '@/ui/common/Section';
import { useAppStore } from '@/ui/state/appStore';
import { duplicateWithEdit } from '@/ui/state/itemCommands';
import { FONT, LINE, MENU_ROW, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

/** Symbols of the „Aktionen“ chips: 14 px beside their 13-px text (G3). */
export const ACTION_ICON = 14;

/** The pinboard choice: its item, where its chip stood, (web) the element the focus goes back to. */
interface PinChoice {
  itemId: Id;
  rect: AnchorRect;
  el: HTMLElement | null;
}

export interface ActionChipsProps {
  theme: Theme;
  item: Item;
  touch: boolean;
  /** Visible height of a chip with the mouse (the details' rows 32, the card's chips 28); at the touch the key stays 44 px. */
  height: number;
  /** The details: a copy's title writes there (duplicateWithEdit); the card: in the copy's block, as the item menu's „Duplizieren“. */
  fromDetails: boolean;
}

export function ActionChips({ theme, item, touch, height, fromDetails }: ActionChipsProps) {
  // r14-kg2 (ME14): the card's chips under the same line as the details' list (borderStrong), the card's distances (tight)
  const pinboards = useAppStore((s) => s.canvases.length);
  const pinRef = useRef<View>(null);
  const sceneActive = useViewSceneActive();
  const [choice, setChoice] = useState<PinChoice | null>(null);
  const shown = choice !== null && choice.itemId === item.id && sceneActive;
  const returnTo = useRef<unknown>(null);
  useEffect(() => (shown ? registerTransientLayer(() => setChoice(null)) : undefined), [shown]);
  // a choice that stopped showing (another item, a hidden view) is dropped – it never comes back by itself (as the item menu, Prüfung 11c)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a stale choice is cleared once, never per frame
    if (choice && !shown) setChoice(null);
  }, [choice, shown]);
  const pin = () => {
    const canvases = useAppStore.getState().canvases;
    if (canvases.length === 1) void placeOnCanvas(canvases[0].id, 'item', item.id);
    else if (canvases.length > 1)
      anchorOf(pinRef.current, (rect, el) => {
        returnTo.current = el;
        setChoice({ itemId: item.id, rect, el });
      });
  };
  const menu = (
    <ContextMenu
      open={shown}
      anchor={shown ? { button: choice.rect } : undefined}
      onClose={() => setChoice(null)}
      label="Auf Pinnwand legen"
      entries={shown ? [...(placeOnCanvasRow('item', item.id).submenu ?? [])] : []}
      width={SUBMENU_WIDTH}
      returnTo={returnTo}
    />
  );
  if (fromDetails) {
    // r14-dz (E46; Robin N283 „Aktionen schon noch bitte in einem eigenen Bereich … wie in A … so untereinander“): the details' own
    // section – list rows under each other as in the menus (symbol, the whole name, with a mouse the key), a line in borderStrong
    // above it; the calendar's detail card keeps its chips (below)
    return (
      <Section theme={theme} title="Aktionen" strong>
        <View style={styles.list} {...LIST_MARK}>
          <ActionRow theme={theme} touch={touch} Icon={Copy} label={ACTION_NAMES.duplicate} hint={`${MOD_KEY}+D`} onPress={() => void duplicateWithEdit(item.id, 'cell', true)} />
          <ActionRow theme={theme} touch={touch} Icon={CopyPlus} label={ACTION_NAMES.duplicateNextWeek} hint={`${SHIFT_KEY}+D`} onPress={() => void duplicateWithEdit(item.id, 'nextWeek', true)} />
          <ActionRow ref={pinRef} theme={theme} touch={touch} Icon={PinboardIcon} label={ACTION_NAMES.placeOnCanvas} disabled={pinboards === 0} popup={pinboards > 1 ? shown : undefined} onPress={pin} />
        </View>
        {menu}
      </Section>
    );
  }
  return (
    <Section theme={theme} title="Aktionen" strong tight={touch ? 'touch' : true}>
      <View style={styles.ghostRow}>
        <Chip
          theme={theme}
          variant="ghost"
          height={height}
          glyph={(c) => <Copy size={ACTION_ICON} color={c} />}
          glyphSize={ACTION_ICON}
          label={ACTION_NAMES.duplicate}
          title={touch ? undefined : `${ACTION_NAMES.duplicate} (${MOD_KEY}+D)`}
          onPress={() => void duplicateWithEdit(item.id, 'cell', fromDetails)}
        />
        <Chip
          theme={theme}
          variant="ghost"
          height={height}
          glyph={(c) => <CopyPlus size={ACTION_ICON} color={c} />}
          glyphSize={ACTION_ICON}
          label={ACTION_NAMES.duplicateNextWeek}
          title={touch ? undefined : `${ACTION_NAMES.duplicateNextWeek} (${SHIFT_KEY}+D)`}
          onPress={() => void duplicateWithEdit(item.id, 'nextWeek', fromDetails)}
        />
        <Chip
          ref={pinRef}
          theme={theme}
          variant="ghost"
          height={height}
          glyph={(c) => <PinboardIcon size={ACTION_ICON} color={c} />}
          glyphSize={ACTION_ICON}
          label={ACTION_NAMES.placeOnCanvas}
          disabled={pinboards === 0}
          popup={pinboards > 1 ? { open: shown } : undefined}
          onPress={pin}
        />
      </View>
      {menu}
    </Section>
  );
}

/** Web: the details' list of actions is marked for the tests (r14-dz). */
const LIST_MARK = (Platform.OS === 'web' ? { dataSet: { actionlist: '1' } } : {}) as object;

type HoverState = PressableStateCallbackType & { hovered?: boolean };

interface ActionRowProps {
  theme: Theme;
  touch: boolean;
  Icon: ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
  label: string;
  /** The key, shown with a mouse only (mono, as the menus' hints). */
  hint?: string;
  disabled?: boolean;
  /** The row opens a menu: whether it is open (aria-haspopup, aria-expanded). */
  popup?: boolean;
  onPress: () => void;
  ref?: Ref<View>;
}

/**
 * r14-dz (E46): one action as a row of the menus' build (ContextMenuRow, GF17) – 36 px with a mouse, 44 at the touch, the symbol
 * 16 px in `muted`, the name in the menus' face, the key at the end in mono; at rest no face, the hover and press face reach 10 px
 * into the padding, so the symbols stand on the content's edge under the heading.
 */
function ActionRow({ theme, touch, Icon, label, hint, disabled, popup, onPress, ref }: ActionRowProps) {
  return (
    <Pressable
      ref={ref}
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, expanded: popup }}
      {...((popup !== undefined && Platform.OS === 'web' ? { 'aria-haspopup': 'menu', 'aria-expanded': popup } : {}) as object)}
      style={({ hovered, pressed }: HoverState) => [
        styles.row,
        { minHeight: touch ? MENU_ROW.touch : MENU_ROW.item, backgroundColor: !disabled && (pressed || popup) ? theme.c.controlPressed : !disabled && hovered ? theme.c.controlHover : 'transparent' },
        disabled && styles.disabled,
      ]}
    >
      <Icon size={16} color={theme.c.muted} strokeWidth={2} />
      <Text numberOfLines={1} style={[styles.rowLabel, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>
        {label}
      </Text>
      {hint && !touch ? <Text style={[styles.rowHint, { fontFamily: FONT.mono, color: theme.c.muted }]}>{hint}</Text> : null}
    </Pressable>
  );
}

/** A row's padding at both ends and the gap between its parts – the menus' (ContextMenu ROW_PAD, ROW_GAP). */
const ROW_PAD = 10;

const styles = StyleSheet.create({
  // the rows under each other, no lines between them (the menus' build); their faces reach into the content's padding
  list: { marginHorizontal: -ROW_PAD },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: ROW_PAD, borderRadius: RADIUS.part },
  rowLabel: { flex: 1, minWidth: 0, fontSize: TYPE.chip, lineHeight: LINE.chip },
  rowHint: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  disabled: { opacity: 0.45 },
  // chip rows inside a section: wrapping, gap 6 (G2); ghost chips show no face at rest – their symbols stand on the content edge
  // under the eyebrow (border 1 + padding 10 outside), the hover face reaches into the padding
  ghostRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginLeft: -11 },
});
