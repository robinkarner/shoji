// The compartments row of the board's edit mode (r12fs/fs4; Robin N056 point 6: „im bearbeitungsmodus darf fächer bearbeiten
// nicht in jeder woche. sondern wenn oben unter spalten name etc standard keine fächer erstellt sonst jetzt erstellen … ganzes
// einzelbearbeitung/nach bearbieutngs menü muss auch rauf fixiert.“; FS-E6). While „Bearbeiten“ is on, the fixed head strip gets
// a second line under the column names: per column one button on lane paper that says what the column has – „Keine Fächer ·
// Anlegen“, the compartments' names („Mo · Di · Mi …“) or, on a narrow head, their number („Fächer · 5“) – and opens the
// compartments window under itself (ColumnSlotsDialog). The window hangs at the fixed head, so it opens at the top wherever the
// board stands. Until r12fs/fs4 every cell's „+ Element“ field turned into „Fächer“ in the mode and opened the window in the
// middle of the weeks.
// - Each button hangs under its own head as a child of the head's box: it rides with the column's offset while a column is dragged
//   (and shows the lifted column's accent edges), and the tab order runs dot → name → X → Fächer per column.
// - The band (SlotsRowBand) lies behind the buttons over the whole width in the table tone, so the week labels and gaps scrolling
//   under it do not show through, with the head strip's soft shadow under it. The KW column names the row „Fächer“
//   (SlotsRowLabel) – opaque, so in the frozen KW pane (sideways scroll) the buttons slide under it like the heads under the corner.
// - The row lies OVER the board's top (W24): it covers the top 32/44 px of the content while the mode is on; nothing moves when
//   it fades in or out (opacity only, CURRENT_WEEK_FADE_MS). While a card is lifted (touch: the mode survives a long press) the
//   row fades out, so the drop targets at the top stay in view; it comes back after the drop. Two single SharedValues drive the
//   opacity (the mode's fade and the lift's), the lift's reaction reads only `phase` – no render, no work per drag frame.
// - r13-fk1 (FK1-E1; Robin N159 V519 „fächer und kategorien in bearbeitung stärker trennen. schon weiterhin dort aber nicht unter
//   fächer, gespaltene ansicht pro spalte.“): each cell holds two halves of equal width, „Fächer“ and „Kategorien“, a line in the
//   column edges' tone between them; each opens its own window (FK1-E2). What a half says comes from the core (slotsPartFace,
//   labelsPartFace: words only where they fit whole – without entries the part named, „+ Fächer“, „+ Kategorien“, R13-FK1-B3 –, else
//   the number or the plus beside the symbol, only in halves under 50 px the symbol alone with its name); the KW column names the row „Fächer ·
//   Kategorien“ (two lines; in the narrow KW column the two symbols). Tab: dot → name → X → Fächer → Kategorien per column.

import { LayoutList, Tag } from 'lucide-react-native';
import { type ReactNode, type RefObject, useRef } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedReaction, useAnimatedStyle, withTiming } from 'react-native-reanimated';

import { ownLabelIconsKey } from '@/core/domain/labels';
import { slotModeOf, slotShownLabel, slotsOf } from '@/core/domain/slots';
import type { Column, LabelIcon } from '@/core/domain/types';
import { type ColumnPart, createSignParts, type HeadPartFace, labelsPartFace, partButtonLabel, partNoneText, SLOTS_ROW_NAME, slotsPartFace } from '@/core/layout/columnEditor';
import { CURRENT_WEEK_FADE_MS } from '@/core/layout/currentWeekCue';
import { useRenderProbe } from '@/dev/renderProbe';
import { Text } from '@/ui/common/AppText';
import { Eyebrow } from '@/ui/common/Eyebrow';
import { LabelGlyph } from '@/ui/common/LabelTag';
import { PlusWord } from '@/ui/common/PlusSign';
import { isDragBusy, useDragShared } from '@/ui/drag/DragContext';
import { useAppStore } from '@/ui/state/appStore';
import { useColumnPopover } from '@/ui/state/itemUi';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { columnDragBusy } from './columnMotion';
import { anchorOf } from './popupFocus';

/** Zustand der RN-Web-Pressables (hovered, focused); nativ fehlen beide. */
type HoverState = PressableStateCallbackType & { hovered?: boolean; focused?: boolean };

/** Web: the button opens a dialog (RN knows no aria-haspopup prop; RN-Web passes it through). */
const HAS_POPUP_DIALOG = (Platform.OS === 'web' ? { 'aria-haspopup': 'dialog' } : {}) as object;
/** Web marks for tests and measurements: a column's cell, each half (r13-fk1), the band, the KW label. */
const buttonMark = (columnId: string): object => (Platform.OS === 'web' ? { dataSet: { headslots: columnId } } : {});
const partMark = (part: ColumnPart): object => (Platform.OS === 'web' ? { dataSet: { headpart: part } } : {});
const BAND_MARK = (Platform.OS === 'web' ? { dataSet: { slotsrow: '1' } } : {}) as object;
const LABEL_MARK = (Platform.OS === 'web' ? { dataSet: { slotsrowlabel: '1' } } : {}) as object;
/** The KW label's text starts where the week labels start (WeekRow: 16 px, narrow board 8 px). */
const LABEL_LEFT = 16;
const LABEL_LEFT_NARROW = 8;
/** Icon beside the 12-px text, as in the „+ Element“ field. */
const ICON = 13;
/** r13-fk1: the symbol of each half (FK1-E1: the compartments' as before, the categories' a tag). */
const PART_ICON: Record<ColumnPart, typeof LayoutList> = { slots: LayoutList, labels: Tag };
/** No labels (a stable empty list for the selector's key). */
const NO_ICONS: readonly LabelIcon[] = [];

/** Opens the window of a part of `columnId` under its half of the row (ColumnSlotsDialog; one window at a time). */
function openPartDialog(part: ColumnPart, columnId: string, button: View | null): void {
  anchorOf(button, (anchor, returnTo) => useColumnPopover.getState().show({ kind: part, columnId, anchor, returnTo }));
}

export interface HeadSlotsButtonProps {
  column: Column;
  theme: Theme;
  /** The head's width (= the column's): each half gets half of it; what fits decides the faces (core slotsPartFace, labelsPartFace). */
  width: number;
  /** Row height (SLOTS_ROW_H_MOUSE / _TOUCH) and the button's top inside the head's box (right under the head). */
  height: number;
  top: number;
  /** The mode's fade and the card lift's fade (1 = shown) – single SharedValues. */
  modeFade: SharedValue<number>;
  liftFade: SharedValue<number>;
  /** This column is lifted (column drag): the accent edges of the head continue down the button. */
  colLift: SharedValue<number>;
  /** false while the row fades out after the mode ended: no pointer, hidden from assistive tech. */
  interactive: boolean;
}

/**
 * A column's cell in the row – a child of its head's box (see the file comment); r13-fk1 (FK1-E1): two halves side by side, „Fächer“
 * and „Kategorien“, each its own button opening its own window, a line in the tone of the column edges between them. The categories'
 * half reads only their symbols (a key string: a new shade or name renders nothing here).
 */
export function HeadSlotsButton({ column, theme, width, height, top, modeFade, liftFade, colLift, interactive }: HeadSlotsButtonProps) {
  useRenderProbe('HeadSlotsButton');
  const slotsRef = useRef<View>(null);
  const labelsRef = useRef<View>(null);
  const open = useColumnPopover((s) => (s.request && s.request.columnId === column.id && (s.request.kind === 'slots' || s.request.kind === 'labels') ? s.request.kind : null));
  const iconsKey = useAppStore((s) => ownLabelIconsKey(s.labels.values(), column.id));
  const icons = iconsKey ? (iconsKey.split('|') as LabelIcon[]) : NO_ICONS;
  // colours as strings into the worklet, not the theme object
  const restEdge = theme.c.laneEdge;
  const restBottom = theme.c.border;
  const liftEdge = theme.c.accent;
  const style = useAnimatedStyle(() => {
    const lifted = colLift.value === 1;
    return {
      opacity: modeFade.value * liftFade.value,
      borderLeftColor: lifted ? liftEdge : restEdge,
      borderRightColor: lifted ? liftEdge : restEdge,
      borderBottomColor: lifted ? liftEdge : restBottom,
    };
  });
  const slotsFace = slotsPartFace(
    slotsOf(column).map((s) => slotShownLabel(s, slotModeOf(column))),
    width,
  );
  const labelsFace = labelsPartFace(icons.length, width);
  const onPress = (part: ColumnPart, ref: View | null) => {
    // the hand let go here after lifting the column (the gesture acted already)
    if (columnDragBusy()) return;
    openPartDialog(part, column.id, ref);
  };
  const hidden = Platform.OS === 'web' ? { 'aria-hidden': !interactive } : { accessibilityElementsHidden: !interactive, importantForAccessibility: interactive ? ('auto' as const) : ('no-hide-descendants' as const) };
  return (
    <Animated.View style={[styles.cell, { top, height, backgroundColor: theme.c.lane, pointerEvents: interactive ? 'auto' : 'none' }, style]} {...hidden} {...buttonMark(column.id)}>
      <View style={styles.fill}>
        <PartButton part="slots" viewRef={slotsRef} face={slotsFace} icons={NO_ICONS} name={column.name} open={open === 'slots'} theme={theme} onPress={() => onPress('slots', slotsRef.current)} />
        <View style={[styles.split, { backgroundColor: restEdge }]} />
        <PartButton part="labels" viewRef={labelsRef} face={labelsFace} icons={icons} name={column.name} open={open === 'labels'} theme={theme} onPress={() => onPress('labels', labelsRef.current)} />
      </View>
    </Animated.View>
  );
}

/**
 * The action of a half without entries („+ Fächer“, „+ Kategorien“, „Anlegen“, „+“) – r14-kg2 (ME17): the plus as the app's sign before
 * the word (core createSignParts), the word as before.
 */
function CreateText({ text, end, color }: { text: string; end: boolean; color: string }) {
  const { sign, word } = createSignParts(text);
  const words = word ? (
    <Text numberOfLines={1} style={[styles.text, sign ? null : end ? styles.end : null, { fontFamily: FONT.uiMedium, color }]}>
      {word}
    </Text>
  ) : null;
  if (!sign) return words;
  return (
    <View style={end ? styles.end : null}>
      <PlusWord color={color}>{words}</PlusWord>
    </View>
  );
}

/** One half of a column's cell (FK1-E1): its symbol and what its face says (core HeadPartFace); the whole half is the target. */
function PartButton({ part, viewRef, face, icons, name, open, theme, onPress }: { part: ColumnPart; viewRef: RefObject<View | null>; face: HeadPartFace; icons: readonly LabelIcon[]; name: string; open: boolean; theme: Theme; onPress: () => void }) {
  const Icon = PART_ICON[part];
  return (
    <Pressable ref={viewRef} onPress={onPress} accessibilityRole="button" accessibilityLabel={partButtonLabel(part, name)} {...HAS_POPUP_DIALOG} aria-expanded={open} style={styles.half} {...partMark(part)}>
      {({ hovered, pressed }: HoverState) => {
        const hot = hovered || open;
        const ink = hot ? theme.c.ink : theme.c.ink2;
        return (
          <View style={[styles.face, face.kind === 'icon' ? styles.faceIcon : null, { backgroundColor: pressed ? theme.c.controlPressed : hot ? theme.c.controlHover : 'transparent' }]}>
            <Icon size={ICON} color={ink} strokeWidth={2.2} />
            {face.kind === 'none' ? (
              <>
                {face.sayNone ? (
                  <Text numberOfLines={1} style={[styles.text, styles.shrink, { fontFamily: FONT.ui, color: theme.c.muted }]}>
                    {partNoneText(part)}
                  </Text>
                ) : null}
                <CreateText text={face.text} end={face.sayNone} color={hot ? theme.c.accentInk : theme.c.ink2} />
              </>
            ) : face.kind === 'icons' ? (
              <View style={styles.icons}>
                {icons.map((icon, i) => (
                  <LabelGlyph key={`${icon}-${i}`} icon={icon} size={ICON} color={ink} />
                ))}
              </View>
            ) : face.kind === 'names' || face.kind === 'count' ? (
              <Text numberOfLines={1} style={[styles.text, styles.shrink, { fontFamily: FONT.uiMedium, color: ink }]}>
                {face.text}
              </Text>
            ) : null}
          </View>
        );
      }}
    </Pressable>
  );
}

/**
 * The row's band behind the buttons, over the whole width of the head strip, in the table tone, with the head strip's soft
 * shadow under it; `children` lie on it (the KW label while the board does not scroll sideways). Mounted only while the row
 * shows: it owns the lift's fade (a reaction on `phase` alone – lift, drop, press; never per frame).
 */
export function SlotsRowBand({ theme, top, height, modeFade, liftFade, interactive, children }: { theme: Theme; top: number; height: number; modeFade: SharedValue<number>; liftFade: SharedValue<number>; interactive: boolean; children?: ReactNode }) {
  const { phase } = useDragShared();
  useAnimatedReaction(
    () => (isDragBusy(phase.value) ? 0 : 1),
    (next, prev) => {
      if (next === prev) return;
      liftFade.value = prev === null ? next : withTiming(next, { duration: CURRENT_WEEK_FADE_MS });
    },
  );
  const style = useAnimatedStyle(() => ({ opacity: modeFade.value * liftFade.value }));
  return (
    // the band takes the presses on it (a card under it must not be hit through it); none while it fades out after the mode
    <Animated.View style={[styles.band, { top, height, backgroundColor: theme.c.ground, pointerEvents: interactive ? 'auto' : 'none' }, style]} {...BAND_MARK}>
      <View style={[styles.bandShadow, { boxShadow: theme.c.stickyShadow }]} />
      {children}
    </Animated.View>
  );
}

/**
 * „Fächer“ in the KW column, aligned with the week labels: it names the row. Opaque in the table tone and taking the presses on
 * it – in the frozen KW pane (sideways scroll) the buttons slide under it, and a press there must not reach a button it hides
 * (like the frozen corner above it). Own opacity (it may stand outside the band, in the frozen pane); no presses while it fades
 * out after the mode.
 */
export function SlotsRowLabel({ theme, top, width, height, narrow, modeFade, liftFade, interactive }: { theme: Theme; top: number; width: number; height: number; narrow: boolean; modeFade: SharedValue<number>; liftFade: SharedValue<number>; interactive: boolean }) {
  const style = useAnimatedStyle(() => ({ opacity: modeFade.value * liftFade.value }));
  const left = narrow ? LABEL_LEFT_NARROW : LABEL_LEFT;
  // r13-fk1 (FK1-E1): „Fächer · Kategorien“ in two lines; the narrow KW column (the iPad upright, 64 px) has no room for „KATEGORIEN“
  // – there the two symbols of the halves name the row (the halves beside it show their symbol with the plus or the number)
  return (
    <Animated.View style={[styles.label, { top, width, height, paddingLeft: left, backgroundColor: theme.c.ground, pointerEvents: interactive ? 'auto' : 'none' }, style]} {...LABEL_MARK}>
      {narrow ? (
        <View style={styles.labelIcons} accessibilityLabel={SLOTS_ROW_NAME}>
          <LayoutList size={ICON} color={theme.c.muted} strokeWidth={2.2} />
          <Text style={[styles.labelDot, { color: theme.c.muted }]}>·</Text>
          <Tag size={ICON} color={theme.c.muted} strokeWidth={2.2} />
        </View>
      ) : (
        <Eyebrow theme={theme} numberOfLines={2} style={styles.labelTwoLines}>
          {SLOTS_ROW_NAME}
        </Eyebrow>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // under the head's bottom edge, over its outer edges (left/right −1: the head's 1-px borders); lane paper with lane edges
  cell: { position: 'absolute', left: -1, right: -1, borderLeftWidth: 1, borderRightWidth: 1, borderBottomWidth: 1 },
  // the presses fill the whole cell, its 1-px edges included (FS4-FAECHER-KOPF-B1: 44 px at touch, 32 with a mouse – before, the
  // cell's padding and edges left a 37-px button); r13-fk1: two halves side by side, the line between them in the column edges' tone
  fill: { position: 'absolute', top: 0, left: -1, right: -1, bottom: -1, flexDirection: 'row' },
  // the gap round a face is the press's own padding (edge 1 + 3)
  half: { flex: 1, minWidth: 0, paddingTop: 3, paddingHorizontal: 4, paddingBottom: 4 },
  split: { width: 1, marginVertical: 8 },
  face: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, borderRadius: RADIUS.control },
  faceIcon: { justifyContent: 'center', paddingHorizontal: 0 },
  text: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  shrink: { flexShrink: 1, minWidth: 0 },
  end: { marginLeft: 'auto', flexShrink: 0 },
  icons: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  band: { position: 'absolute', left: 0, right: 0 },
  // taller than 2 × |spread| of stickyShadow (−8 px), as the head strip's own shadow strip
  bandShadow: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 24, pointerEvents: 'none' },
  label: { position: 'absolute', left: 0, justifyContent: 'center' },
  // r13-fk1: two lines in 32 px (mouse) – the narrow eyebrow's size and spacing, so „KATEGORIEN“ fits the 88 px of a wide KW column
  labelTwoLines: { fontSize: TYPE.eyebrow - 1, lineHeight: 13, letterSpacing: 0.4 },
  labelIcons: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  labelDot: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
});
