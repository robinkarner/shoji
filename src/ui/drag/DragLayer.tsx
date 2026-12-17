// Ghost-Layer am App-Root (Plan §5.6): genau eine Animated.View folgt den SharedValues; Inhalt ist das gehobene Element.
// Board/Handy: das Kasterl selbst. Kalender (Plan §6.4): kompakter Chip in Spaltenfarbe (einzeilig, nie abgeschnittene
// Zweitzeile) mit dem Ziel als dunkler Pille darüber – „Do 8. · 09:30–10:30“; am Touch liegt sie über dem Finger.
// Sichtbar nur, solange ein Drag läuft oder federt (isDragBusy) – bloßes Drücken (Klick, Tipp) zeigt keinen Ghost.
// Worklets fangen nur die gebrauchten SharedValues, nie das ganze `d` (DragContext, Kopfkommentar).
// r12s/p05: a card dropped on a delete zone vanishes – the ghost fades (ghostOpacity) and shows a copy of the item
// (ghostStore.vanishing) while the store has deleted it already; over a zone it shrinks towards the point it is held at, fades a
// little and floats just above the zone, so the zone shows its bin and „Löschen“ (ghostHover, ghostHoverDy; P05-B2).
// r14-ks (E22, N236): the ghost draws no grip in any input mode – the card at rest has none either, so the title's line
// breaks and the circle's place are the card's.
// r14-gp (E35, N265): the board's ghost carries the corner dots as the card at rest – at the touch quiet, with the mouse as
// while hovered (the pointer is on it), none in the phone's operation; at the card's place (CardView). Input and operation are read
// once per lift, never per frame. r14-gk (E41, N293): the calendar's chip ghost carries none, as its blocks and chips.

import { useLayoutEffect, useMemo } from 'react';
import { type LayoutChangeEvent, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import { shownDone } from '@/core/domain/doneFilter';
import { isEvent } from '@/core/domain/itemKind';
import type { CategoryColorKey, Item } from '@/core/domain/types';
import { gripDotsOpacity, SMALL_CHECKBOX_SIZE } from '@/core/layout/cardCheckbox';
import { GESTURE } from '@/core/physics/springs';
import { probeGhostReady } from '@/dev/perfProbe';
import { useRenderProbe } from '@/dev/renderProbe';
import { type CardRoutine, CardView } from '@/ui/board/CardView';
import { useBoardRestLayout, useBoardTitleLines } from '@/ui/board/shownTitles';
import { Text } from '@/ui/common/AppText';
import { Checkbox } from '@/ui/common/Checkbox';
import { EventMark } from '@/ui/common/EventMark';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { shadeDataSet, useShownShade } from '@/ui/common/LabelTag';
import { todaySinceOf, useAppStore } from '@/ui/state/appStore';
import { selectRoutineShape } from '@/ui/state/routineView';
import { useDensity } from '@/ui/state/density';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

import { isDragBusy, useDragJs, useDragShared } from './DragContext';
import { useGhostStore } from './ghostStore';
import { detectDragMode } from './useBoardDrag';

/** Web mark of the ghost for tests and measurements (r12s/p05: its shrink over a delete zone). */
const GHOST_MARK = (Platform.OS === 'web' ? { dataSet: { dragghost: '1' } } : {}) as object;

/** Mindestabstand der Ziel-Pille zum Fensterrand (px). */
const PILL_EDGE = 8;

/** Geschätzte Pillenbreite: JetBrains Mono 12 px ≈ 0,6 em je Zeichen plus 2 × 10 px Innenabstand. */
function estimatePillWidth(meta: string): number {
  return meta.length * TYPE.eyebrow * 0.6 + 20;
}

/**
 * Ziel-Pille über dem Chip. Der 320-px-Rahmen beginnt an der linken Ghost-Kante und ragte am rechten Rand aus dem Fenster
 * (Pille abgeschnitten – genau während des Kanten-Verweilens): ein Transform im UI-Thread schiebt sie zurück ins Fenster,
 * ohne React-Render je Frame. Die Pillenbreite kommt aus onLayout (ändert sich nur mit dem Text, also beim Zielwechsel).
 */
function TargetPill({ meta, theme }: { meta: string; theme: Theme }) {
  const { ghostX } = useDragShared();
  const { width: winW } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Breite ab dem ersten Frame geschätzt (Mono 12 px ≈ 0,6 em je Zeichen + 2 × 10 px Innenabstand): sonst bliebe die Pille
  // nach jedem Neu-Montieren 1–2 Frames ungeklemmt am Rand abgeschnitten; onLayout setzt danach die genaue Breite.
  const pillW = useSharedValue(estimatePillWidth(meta));
  useLayoutEffect(() => {
    pillW.value = Math.max(pillW.value, estimatePillWidth(meta));
  }, [meta, pillW]);
  // Grenzen innerhalb der seitlichen Safe-Area (iPhone quer: Eckenradius, Kamera-Aussparung); ändern sich nur beim Drehen
  const lo = insets.left + PILL_EDGE;
  const hi = winW - insets.right - PILL_EDGE;
  const clampStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: Math.max(lo - ghostX.value, Math.min(0, hi - ghostX.value - pillW.value)) }],
  }));
  const onPillLayout = (e: LayoutChangeEvent) => {
    pillW.value = e.nativeEvent.layout.width;
  };
  return (
    // Feste Breite für die Pille: absolut im Ghost ohne Breite begrenzt Yoga sie nativ auf die Ghost-Breite (120–130 px) und kürzt das Ziel
    <Animated.View style={[styles.pillWrap, clampStyle]}>
      <View onLayout={onPillLayout} style={[styles.pill, { backgroundColor: theme.c.toastBg, boxShadow: theme.c.shadow2 }]}>
        <Text numberOfLines={1} style={[styles.pillText, { fontFamily: FONT.mono, color: theme.c.toastInk }]}>
          {meta}
        </Text>
      </View>
    </Animated.View>
  );
}

function GhostChip({ item, colorKey, theme, meta }: { item: Item; colorKey: CategoryColorKey; theme: Theme; meta: string }) {
  const done = shownDone(item);
  const event = isEvent(item);
  // r13-g19 (G19-E1): the calendar's drag chip in the shade of the item's category, as its block and tray chip
  const shade = useShownShade(item);
  return (
    <>
      <View {...shadeDataSet(shade)} style={[styles.chip, { backgroundColor: theme.catShade(colorKey, shade), borderColor: theme.c.border, borderLeftColor: theme.cat(colorKey) }]}>
        <Text numberOfLines={1} style={[styles.chipTitle, { fontFamily: FONT.uiMedium, color: done ? theme.c.ink2 : theme.c.ink }, done ? styles.done : null]}>
          {item.title}
        </Text>
        {/* the chip's checkbox (r12s/p04), decorative in the ghost; an appointment's calendar sign (r13-u6) */}
        {event ? <EventMark theme={theme} size={SMALL_CHECKBOX_SIZE} /> : <Checkbox checked={done} theme={theme} size={SMALL_CHECKBOX_SIZE} />}
      </View>
      {meta ? <TargetPill meta={meta} theme={theme} /> : null}
    </>
  );
}

export function DragLayer() {
  useRenderProbe('DragLayer');
  const { phase, ghostX, ghostY, ghostW, ghostH, grabX, grabY, tilt, scale, shadow, ghostOpacity, ghostHover, ghostHoverDy, ghostHoverDx } = useDragShared();
  const { ghostItemId } = useDragJs();
  // dropped on a delete zone (r12s/p05): the store has removed the item while its ghost still vanishes – show the copy. The
  // copy is the very object the store held (ghostStore.vanishing, set just before the deletion), read inside the selector: it
  // returns the same reference before and after the deletion, so the deletion does not render the ghost layer.
  const item = useAppStore((s) => {
    if (!ghostItemId) return undefined;
    const live = s.items[ghostItemId];
    if (live) return live;
    const { vanishing: copy, standIn } = useGhostStore.getState();
    // r13-w5: a routine day of the calendar is no stored item – the calendar hands it over at the lift
    if (standIn && standIn.id === ghostItemId) return standIn;
    return copy && copy.id === ghostItemId ? copy : undefined;
  });
  const columns = useAppStore((s) => s.columns);
  const timeRanges = useAppStore((s) => s.timeRanges);
  // r13-g21 (G21-E2): a card lifted from „Heute“ keeps its „seit Mo“ (a primitive: read once at the lift, never per frame)
  const since = useAppStore((s) => (item ? todaySinceOf(s, item) : undefined));
  const kind = useGhostStore((s) => s.kind);
  const meta = useGhostStore((s) => s.meta);
  const theme = useTheme();
  const density = useDensity();
  // r13-w2: a routine's week item lifted (board or phone) shows its signs and rows like the card at rest – the item's week is the
  // row it was lifted from (a week item with points never leaves it, W-E10)
  const seriesId = item?.recurrenceId;
  const itemWeek = item?.week;
  const routineShape = useAppStore((s) => (itemWeek ? selectRoutineShape(s, seriesId, itemWeek) : undefined));
  const routine = useMemo<CardRoutine | undefined>(() => (routineShape && seriesId && itemWeek ? { seriesId, week: itemWeek, shape: routineShape } : undefined), [routineShape, seriesId, itemWeek]);
  // r13-kh1 (KH1-E1, KH1-E3): the lifted board card's face – the ghost draws it as it stood (in a layout with a rest height its
  // content in the middle of any room above it, its height over every cell; ghostH); the phone's board has none, there the view
  // counts its title's lines
  const titleLines = useBoardTitleLines(item?.id);
  const restLayout = useBoardRestLayout();
  // r14-zz: the board ghost's second line as at rest (boardWidth below: the width the layout gave the lifted card, never per frame)
  // r14-gp (E35): the board ghost's dots as at rest – the input the drag controllers detect (fixed per session), the phone's
  // operation; with a mouse as while hovered (the pointer is on the ghost)
  const input = useMemo(() => detectDragMode(), []);
  const phone = usePhoneLayout();
  const dotsOpacity = gripDotsOpacity({ input, phone, hovered: true });

  // Ende des Lift-Commits (Ghost montiert): trennt in der Messung „Lift“ von „Ziehen“ (renderProbe, Plan §10.1)
  useLayoutEffect(() => {
    if (ghostItemId) probeGhostReady();
  }, [ghostItemId]);

  // r14-gl7 (KP-1 step 0): the ghost's size apart from its motion – it moves every frame of a drag (Gate A); with the size in the
  // same style Reanimated sent each frame's transform through the shadow tree's commit (no partial updates)
  const size = useAnimatedStyle(() => ({ width: ghostW.value, height: ghostH.value }));
  const style = useAnimatedStyle(() => {
    // over a delete zone (P05-B2, ghostHover → 1) the ghost shrinks towards the grip – the point under the pointer stays put:
    // the scale works around the centre, so the box moves by (1 − s)·(grip − centre) – fades a little and rises above the zone
    // by ghostHoverDy (set by the controller on entering a zone); on the phone ghostHoverDx keeps it inside the screen (P05-B7)
    const k = ghostHover.value;
    const s = 1 - k * (1 - GESTURE.deleteHoverScale);
    const fade = 1 - k * (1 - GESTURE.deleteHoverOpacity);
    return {
      // ghostOpacity is 1 except while the ghost vanishes into a delete zone (r12s/p05); the clamp guards a spring's rest
      opacity: isDragBusy(phase.value) ? Math.max(0, Math.min(1, ghostOpacity.value)) * fade : 0,
      transform: [
        { translateX: ghostX.value + (1 - s) * (grabX.value - ghostW.value / 2) + k * ghostHoverDx.value },
        { translateY: ghostY.value + (1 - s) * (grabY.value - ghostH.value / 2) + k * ghostHoverDy.value },
        { rotate: `${tilt.value}deg` },
        { scale: scale.value * s },
      ],
    };
  });
  const shadowStyle = useAnimatedStyle(() => ({ opacity: shadow.value }));

  if (!item) return <View style={styles.layer} />;
  const colorKey = columns.find((c) => c.id === item.columnId)?.colorKey ?? 'blue';
  const chip = kind === 'chip';
  return (
    <View style={styles.layer}>
      <Animated.View style={[styles.ghost, size, style]} {...GHOST_MARK}>
        <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: chip ? RADIUS.block : RADIUS.card, boxShadow: theme.c.shadowLift }, shadowStyle]} />
        {chip ? (
          <GhostChip item={item} colorKey={colorKey} theme={theme} meta={meta} />
        ) : (
          <CardView item={item} since={since} colorKey={colorKey} timeRanges={timeRanges} theme={theme} density={density} lifted routine={routine} restLayout={restLayout} titleLines={titleLines || undefined} dotsOpacity={dotsOpacity} boardWidth={phone ? undefined : Number.POSITIVE_INFINITY} />
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Der Layer fängt nie Berührungen (pointerEvents als Stil, die Prop ist in RN veraltet)
  layer: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, pointerEvents: 'none' },
  ghost: { position: 'absolute', left: 0, top: 0 },
  chip: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, borderRadius: RADIUS.block, borderWidth: 1, borderLeftWidth: 3 },
  chipTitle: { flex: 1, minWidth: 0, fontSize: TYPE.chip, lineHeight: LINE.chip },
  done: { textDecorationLine: 'line-through' },
  // Ziel-Pille über dem Ghost (inverser Toast-Ton wie der Undo-Toast)
  pillWrap: { position: 'absolute', left: 0, bottom: '100%', marginBottom: 6, width: 320, alignItems: 'flex-start' },
  pill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: RADIUS.surface },
  pillText: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, fontVariant: ['tabular-nums'] },
});
