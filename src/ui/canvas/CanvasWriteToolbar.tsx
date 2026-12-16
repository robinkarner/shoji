// The floating toolbar of a note's or a document's text written in its pinboard card (R13-U3-B1; r14-gl6 Teil L; moved here from
// CanvasCardFace in the Nachbesserung of r14-gl6). It is drawn by the card's controls (CanvasCardControls) as their last layer – above
// the card's ring, its pills and its neighbours (R14-GL6-G2: the ring ran through its buttons while it lay in the card's face) – at
// screen size above the card's top-left corner, with the menus' shadow (R14-GL6-G5: a layer over the neighbours, not a part of them).
// It docks at the area's top edge where there is no room above the card (toolbarClamp) and never stands below the card
// (R14-GL6-G4); the writing camera gives it that room where the card's top is in view (useWritingCamera.web, R14-GL6-G1). Its buttons
// run the field's tools through the handle the card view keeps (MarkdownField runTool); a press on it keeps the field's focus (the
// controls' keepFieldFocus). Natively on iOS the field keeps its toolbar above the keyboard instead (none here). Per zoom or camera
// frame only its mapper runs, no render. r14-gl5 Sammelrunde (R14-GL6-B11): a toolbar wider than its card aligns to the side where
// it covers less of the neighbours (toolbarSide, decided once when it is laid out).

import { type MutableRefObject, useCallback } from 'react';
import { type LayoutChangeEvent, Platform, StyleSheet } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import { TOOLBAR_GAP, toolbarClamp, type ToolbarNeighbour, toolbarSide } from '@/core/canvas/cardTap';
import type { Rect } from '@/core/canvas/geometry';
import type { Id } from '@/core/domain/types';
import { type MarkdownFieldHandle, MarkdownToolChips } from '@/ui/markdown/MarkdownField';
import { RADIUS } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

/** r14-gl6 (Teil L): the card's place in the world, the camera and the area's width – single SharedValues for the toolbar's mapper. */
export interface ToolbarPlace {
  px: SharedValue<number>;
  py: SharedValue<number>;
  camX: SharedValue<number>;
  camY: SharedValue<number>;
  areaWidth: SharedValue<number>;
  /** The card's width, world units (a toolbar aligned right follows a pull of the width; R14-GL6-B11). */
  w: SharedValue<number>;
  /** The card and its mounted neighbours (world units) for the toolbar's side, read when it is laid out (R14-GL6-B11). */
  neighbours?: () => { self: Rect; others: ToolbarNeighbour[] } | undefined;
}

const WEB = Platform.OS === 'web';
/**
 * r13-g1 (G1-E4): the floating toolbar does not drag the card – between its buttons the plain arrow, never the frame's hand; its
 * buttons show their own pointer.
 */
const TOOLBAR_CURSOR = (WEB ? { cursor: 'default' } : {}) as object;

/** Whether the floating toolbar is drawn here (iOS keeps the field's own toolbar above the keyboard). */
export const FLOATING_TOOLBAR = Platform.OS !== 'ios';

/** The floating toolbar's height last laid out, screen px (0 before the first); the native writing camera gives it room (R14-GL6-B10). */
let lastBarHeight = 0;
export function writeToolbarHeight(): number {
  return lastBarHeight;
}

export function WriteToolbar({ cardId, theme, zoom, place, handle }: { cardId: Id; theme: Theme; zoom: SharedValue<number>; place: ToolbarPlace | undefined; handle: MutableRefObject<MarkdownFieldHandle | null> }) {
  const zero = useSharedValue(0);
  // single SharedValues for the mapper (rule 3); without a place (tests, a card outside the pinboard) no clamp
  const px = place?.px ?? zero;
  const py = place?.py ?? zero;
  const camX = place?.camX ?? zero;
  const camY = place?.camY ?? zero;
  const areaWidth = place?.areaWidth ?? zero;
  const cardW = place?.w ?? zero;
  const neighbours = place?.neighbours;
  // its own size on the screen (its layout: it is scaled by 1 / zoom inside the world scaled by the zoom)
  const barW = useSharedValue(0);
  const barH = useSharedValue(0);
  // r14-gl5 Sammelrunde (R14-GL6-B11): 1 = its right end at the card's right edge (toolbarSide, decided when it is laid out)
  const right = useSharedValue(0);
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { width, height } = e.nativeEvent.layout;
      barW.set(width);
      barH.set(height);
      if (height > 0) lastBarHeight = height;
      const near = neighbours?.();
      const z = zoom.get();
      if (near && z > 0 && width > 0) right.set(toolbarSide(near.self, width / z, height / z, TOOLBAR_GAP / z, near.others) === 'right' ? 1 : 0);
    },
    [barW, barH, right, zoom, neighbours],
  );
  const style = useAnimatedStyle(() => {
    const zz = zoom.value;
    // aligned right: its natural left lies the card's width less its own to the right
    const along = right.value === 1 ? cardW.value * zz - barW.value : 0;
    const shift = toolbarClamp({
      left: (px.value - camX.value) * zz + along,
      top: (py.value - camY.value) * zz - TOOLBAR_GAP - barH.value,
      width: barW.value,
      areaWidth: areaWidth.value,
    });
    return { marginBottom: TOOLBAR_GAP / zz, transform: [{ translateX: (along + shift.dx) / zz }, { translateY: shift.dy / zz }, { scale: 1 / zz }] };
  });
  if (!FLOATING_TOOLBAR) return null;
  return (
    <Animated.View
      style={[styles.toolbar, { backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow2 }, TOOLBAR_CURSOR, style]}
      onLayout={onLayout}
      accessibilityRole="toolbar"
      accessibilityLabel="Formatieren"
      {...(WEB ? { dataSet: { cardtoolbar: cardId } } : {})}
    >
      <MarkdownToolChips theme={theme} onTool={(key) => handle.current?.runTool?.(key)} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // above the card's top-left corner (the controls lie as large as the card), drawn at screen size about its bottom-left corner
  toolbar: { position: 'absolute', left: 0, bottom: '100%', flexDirection: 'row', gap: 4, padding: 4, borderWidth: 1, borderRadius: RADIUS.surface, transformOrigin: 'left bottom' },
});
