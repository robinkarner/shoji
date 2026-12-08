// The calendar's tray hull (r14-ka2, Auftrag runde14-1.0.2-teil-b Paket KA2 requirements 1, 3, 4 and 7; E15; Attrappe A
// `kalender-A-Z1-1180x820` beside, `kalender-A-Z1ablage-820x1180` and `-844x390` as the drawer). ONE view for both places of the
// tray, so its content – filter, list, the list's scroll position, a lifted chip's gesture – stays mounted when the place changes
// (requirement 7: turning the iPad keeps the list where it was):
// - BAR: in the split row left of the grid, its width gliding open and shut per CSS transition (SIDE_SLIDE, as before r14-ka2;
//   the grid's columns follow per flex) – the head of the open bar is the first cell of the calendar's head.
// - DRAWER: from the left over the grid (V408: the tray's side), below the calendar's head, without a scrim; the grid does not
//   move. It slides in and out by transform only, a critically damped spring (SPRINGS.drawer) on every platform, driven by the
//   drag controller's `drawerShown` – which the controller itself sets to 0 when a lifted item leaves the drawer (Frage 3), so the
//   drawer glides away in the same frame on the UI thread while the same pan goes on over the grid. Closed it waits beyond the
//   left edge, takes no press and is hidden from assistive technology; its content unmounts after the slide (the calendar keeps
//   it while a chip lifted in it is dragged).
// Its own component: the animated style is the hull's alone; the calendar renders it with its state, never per frame.

import { type ReactNode, type Ref } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { SPRINGS } from '@/core/physics/springs';
import type { Theme } from '@/ui/theme/useTheme';
import { useValueAfterPaint, webTransition } from '@/ui/theme/webTransition';

/** The bar glides open and shut (web only), as before r14-ka2. */
const SIDE_SLIDE = webTransition('width');

/** Room beyond the drawer's right edge its shadow reaches – closed, the drawer waits so far beyond the window's left edge. */
export const DRAWER_SHADOW_ROOM = 40;

/**
 * Web: the drawer's shadow (shadow2) stays at its right side – cut at its top edge (it would darken the calendar head's hairline)
 * and at its bottom, as the details overlay cuts its own at the top bar (InspectorOverlay SHADOW_BELOW_BAR).
 */
const SHADOW_RIGHT_ONLY = (Platform.OS === 'web' ? { clipPath: `inset(0px -${DRAWER_SHADOW_ROOM}px 0px 0px)` } : {}) as object;

/**
 * Web: `data-calside="open|closed"` on the hull as before – „open“ only while it is the open bar beside the grid – and, in the
 * drawer's form, `data-caldrawer="open|closed"` (tests, measurement; one dataSet: two spread ones would overwrite each other).
 */
function hullMark(form: 'bar' | 'drawer', open: boolean): object {
  if (Platform.OS !== 'web') return {};
  return { dataSet: form === 'bar' ? { calside: open ? 'open' : 'closed' } : { calside: 'closed', caldrawer: open ? 'open' : 'closed' } };
}

/** A closed drawer is hidden from assistive technology and takes no press. */
function hiddenProps(hidden: boolean): object {
  if (!hidden) return {};
  return Platform.OS === 'web' ? { 'aria-hidden': true } : { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' };
}

export interface TrayHullProps {
  theme: Theme;
  form: 'bar' | 'drawer';
  /** Bar: its gliding width (0 = none); drawer: its width (drawerWidthFor). */
  width: number;
  /** The tray is open in this form (the bar's target, the drawer's state). */
  open: boolean;
  /** The drag controller's `drawerShown` – the drawer's transform follows it. */
  shown: SharedValue<number>;
  hullRef?: Ref<View>;
  onLayout?: () => void;
  children: ReactNode;
}

export function TrayHull({ theme, form, width, open, shown, hullRef, onLayout, children }: TrayHullProps) {
  const drawer = form === 'drawer';
  // the bar's glide only from the painted frame after it became the bar: in the commit of the change the drawer's 248 px would be
  // the start of a width transition (the grid dipped to 107 px a day for some frames when the details closed at 1366)
  const glide = useValueAfterPaint(form) === 'bar' && !drawer;
  // 0 = beyond the left edge, 1 = in; the spring runs on the UI thread whenever `shown` changes (the calendar or the drag)
  const progress = useSharedValue(drawer && open ? 1 : 0);
  useAnimatedReaction(
    () => shown.value,
    (now, before) => {
      if (before !== null && now !== before) progress.value = withSpring(now, { ...SPRINGS.drawer, velocity: 0 });
      else if (before === null) progress.value = now;
    },
  );
  const away = width + DRAWER_SHADOW_ROOM;
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: drawer ? (progress.value - 1) * away : 0 }] }), [drawer, away]);
  return (
    <Animated.View
      ref={hullRef}
      onLayout={onLayout}
      {...hullMark(form, open)}
      {...hiddenProps(drawer && !open)}
      // the bar's edge line comes and goes with the glide's width (r12c/p15-test)
      style={[
        drawer
          ? [styles.drawer, SHADOW_RIGHT_ONLY, { width, backgroundColor: theme.c.ground, borderRightColor: theme.c.border, boxShadow: theme.c.shadow2 }, !open && styles.closed]
          : [styles.bar, glide ? SIDE_SLIDE : null, { width, borderRightWidth: width > 0 ? 1 : 0, backgroundColor: theme.c.ground, borderRightColor: theme.c.border }],
        slide,
      ]}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // the gliding bar clips its content (web: `overflow: clip` via the calendar's settle rule on data-calside)
  bar: { overflow: 'hidden' },
  // over the grid from its top (below the calendar's head) to the bottom, above the day columns and the strip (zIndex 2/3)
  drawer: { position: 'absolute', left: 0, top: 0, bottom: 0, zIndex: 10, overflow: 'hidden', borderRightWidth: 1 },
  closed: { pointerEvents: 'none' },
});
