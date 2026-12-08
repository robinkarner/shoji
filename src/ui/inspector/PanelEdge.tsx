// The dragged edge of a side panel (r14-sz, Auftrag runde14-1.0.2-teil-b Paket SZ requirements 1 to 4; E17; Robin N222 „das
// Seitenboard etwas horizontal quasi verschieben lassen, um das ein bisschen customizable auch zu machen. Vor allem natürlich auf den
// Web-Versionen.“, N235 Wahl B with the snapping of C). An 8-px zone at the inner edge of the element panel (board, calendar,
// pinboard) and of the calendar's tray, only where a mouse points (isTouchPointer: never at the touch, never natively – there the
// switch in the panel's head changes the stage, E17). The zone lies on the right of the edge's line: a left panel's scroll bar runs
// in its right padding, a view's on its right – so the zone never covers one. Its cursor is ↔; hovering or focusing it shows a
// 2-px line in the accent (B); no grip with dots (Attrappe A, „Was gleich bleibt“ 7).
//
// Drag (requirement 2): a mouse-only Pan (Gesture Handler 2.x, its pointerType; at the touch it does nothing). While it moves only
// the edge moves – the line, the dashed mark of the nearest snap point and the shield follow per translateX from SharedValues on the
// UI thread; panel, board and grid stay as they are. React renders the shield only when the nearest snap point changes
// (scheduleOnRN). On release the width snaps to that point and is stored once (onCommit → panelWidthPref, E20): the panel and the
// view beside it lay out in one go (the hull's CSS glide). Esc while dragging takes the drag back (useGestureKeyLock); a press that
// does not move changes nothing and keeps the details open (KEEP_OPEN `data-paneledge`).
// Shield (requirement 3): beside the edge, on the view's side, at the press's height – „Breite“, the snap points (on the board as the
// columns beside, else px) in the order the edge moves through them, the nearest one in the accent, then „<n> Spalten · <px> px“ or
// „<px> px“. The build of the pills at the time ranges' edges (RangeAxis RangeEdgeGuide): a full radius, mono semibold in TYPE.eyebrow.
// Keys and double click (requirement 4, the time ranges' dividers in RangeAxis): Tab reaches the zone (role separator with its
// value), ←/→ the next snap point in that direction, Pos1 narrow, Ende the most, Enter narrow; a double click sets narrow.
// Focus (Nachbesserung R14-SZ-B1): a mouse press does not take it (KEEP_FOCUS), a drag, Esc or a double click gives it up
// (releaseFocus); the keyboard's focus shows as the accent line, never as the app's ring.

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector, PointerType } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { SideEdge } from '@/core/layout/breakpoints';
import { nearestSnapIndex, PANEL_EDGE_ZONE, type PanelSnap, snapStep, snapText } from '@/core/layout/panelSnap';
import { TAP_ANY_DURATION_MS } from '@/core/physics/springs';
import { Text } from '@/ui/common/AppText';
import { DOUBLE_TAP_MS } from '@/ui/common/tapSequence';
import { useGestureKeyLock } from '@/ui/common/useKeyboardShortcuts';
import { FONT, LINE, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

const WEB = Platform.OS === 'web';
/** The mouse's pointer type as a plain number (captured by the worklet). */
const MOUSE = PointerType.MOUSE as number;

/** The shield's height: the pills at the time ranges' edges (22) and 2 more – the chosen point's own pill (18) keeps 2 px round it. */
const SHIELD_H = 24;
const SHIELD_PICK_H = 18;
/** The shield stands this far from the edge's line, on the view's side. */
const SHIELD_GAP = 10;

/** Web: hover and focus show the line (no render): one rule for every edge. */
let ruleAdded = false;
function ensureEdgeRule(): void {
  if (ruleAdded || !WEB || typeof document === 'undefined') return;
  ruleAdded = true;
  const style = document.createElement('style');
  style.textContent =
    '[data-paneledgeline] { opacity: 0; transition: opacity 120ms ease-out; } ' +
    '[data-paneledge]:hover [data-paneledgeline], [data-paneledge]:focus-visible [data-paneledgeline] { opacity: 1; } ' +
    // while dragging the zone keeps the pointer (capture, so :hover stays): the line at the old place goes, the moving one shows
    '[data-paneledge][data-paneledgeactive="1"] [data-paneledgeline] { opacity: 0; } ' +
    // Nachbesserung (R14-SZ-B1): the accent line is the edge's focus mark – no ring. The app's ring (_layout.tsx useFocusRingStyle,
    // specificity 0,3,2) drew a 12-px double frame over the whole height beside the edge; this rule is 0,4,0
    '[data-paneledge][role="separator"][tabindex]:focus, [data-paneledge][role="separator"][tabindex]:focus-visible { outline: none; }';
  document.head.appendChild(style);
}

/**
 * Web (R14-SZ-B1, the pattern of RangeAxis cancelDrag, R13-KD1-B4): the focus leaves the edge after a drag, Esc or a double click
 * with the mouse – the next key then shows no ring on it and goes where it went before, not to the panel's width.
 */
function releaseFocus(): void {
  if (!WEB || typeof document === 'undefined') return;
  const el = document.activeElement as HTMLElement | null;
  if (el && el !== document.body && el.closest?.('[data-paneledge]')) el.blur();
}

/** Web: a press on the zone does not take the focus – it stays where it was (the chosen card, a field), as a chip's press does. */
const KEEP_FOCUS = {
  onMouseDown: (e: { preventDefault?: () => void }) => e.preventDefault?.(),
};

/** While the edge is dragged the pointer keeps ↔ and nothing beneath selects text, wherever it moves. */
function holdBody(on: boolean): void {
  if (!WEB || typeof document === 'undefined') return;
  const s = document.body.style as CSSStyleDeclaration & { userSelect: string };
  s.cursor = on ? 'ew-resize' : '';
  s.userSelect = on ? 'none' : '';
}

type KeyEvent = { key?: string; nativeEvent?: { key?: string }; preventDefault?: () => void; stopPropagation?: () => void };

export interface PanelEdgeProps {
  /** The window edge the panel stands at; the zone stands at its inner edge (a left panel's right edge). */
  edge: SideEdge;
  /** How far the inner edge lies from the row's side the panel stands at (the panel's shown width). */
  at: number;
  /** The snap points, narrowest first (core/layout/panelSnap). */
  snaps: readonly PanelSnap[];
  /** The width the panel shows (the separator's value). */
  width: number;
  /** Stores a snapped width (once per drag, key or double click). */
  onCommit: (width: number) => void;
  /** The separator's name („Breite der Leiste“, „Breite der Ablage“). */
  label: string;
  theme: Theme;
  /** Web: the zone's mark (`data-paneledge`, its value names the panel: details, tray). */
  mark: string;
}

/** The shield's state: shown while a drag runs (its height at the press and the nearest point). */
interface Shown {
  top: number;
  index: number;
}

export function PanelEdge({ edge, at, snaps, width, onCommit, label, theme, mark }: PanelEdgeProps) {
  useEffect(ensureEdgeRule, []);
  const right = edge === 'right';
  // the way the edge moves for a wider panel: right of a left panel, left of a right one
  const dir = right ? -1 : 1;
  const widths = useMemo(() => snaps.map((s) => s.width), [snaps]);
  const lo = widths[0] ?? width;
  const hi = widths[widths.length - 1] ?? width;
  const startIndex = nearestSnapIndex(widths, width);

  const pressX = useSharedValue(0);
  const mouse = useSharedValue(0);
  const active = useSharedValue(0);
  const cancelled = useSharedValue(0);
  const index = useSharedValue(0);
  const live = useSharedValue(0);
  const snapX = useSharedValue(0);

  const [shown, setShown] = useState<Shown | null>(null);
  // the zone's height (onLayout, no render): the shield stays inside the row
  const heightRef = useRef(0);
  const begin = useCallback((y: number, i: number) => {
    holdBody(true);
    const top = Math.max(SHIELD_GAP, Math.min(y - SHIELD_H / 2, heightRef.current - SHIELD_H - SHIELD_GAP));
    setShown({ top, index: i });
  }, []);
  const near = useCallback((i: number) => setShown((s) => (s ? { ...s, index: i } : s)), []);
  const end = useCallback(() => {
    holdBody(false);
    setShown(null);
    releaseFocus();
  }, []);
  const commit = useCallback(
    (w: number) => {
      if (Math.round(w) !== Math.round(width)) onCommit(w);
    },
    [onCommit, width],
  );
  // Esc while dragging: nothing is stored, the edge goes back (every other key rests meanwhile)
  const cancel = useCallback(() => {
    cancelled.value = 1;
    active.value = 0;
    end();
  }, [active, cancelled, end]);
  useGestureKeyLock(shown !== null, cancel);
  useEffect(() => () => holdBody(false), []);

  const gesture = useMemo(() => {
    const startW = width;
    // the pointer at ax: the panel's width it asks for (between narrow and the most), the edge at it, the nearest snap point
    const follow = (ax: number) => {
      'worklet';
      const w = Math.min(hi, Math.max(lo, startW + dir * (ax - pressX.value)));
      live.value = dir * (w - startW);
      const i = nearestSnapIndex(widths, w);
      if (i === index.value) return;
      index.value = i;
      snapX.value = dir * (widths[i] - startW);
      scheduleOnRN(near, i);
    };
    const pan = Gesture.Pan()
      .minDistance(2)
      .onBegin((e) => {
        'worklet';
        // only a mouse drags the edge (requirement 1): a finger or a pen on it does nothing
        mouse.value = (e.pointerType as number) === MOUSE ? 1 : 0;
        pressX.value = e.absoluteX;
        cancelled.value = 0;
      })
      .onStart((e) => {
        'worklet';
        if (!mouse.value) return;
        active.value = 1;
        index.value = startIndex;
        live.value = 0;
        snapX.value = dir * (widths[startIndex] - startW);
        scheduleOnRN(begin, e.y, startIndex);
        follow(e.absoluteX);
      })
      .onUpdate((e) => {
        'worklet';
        if (!active.value || cancelled.value) return;
        follow(e.absoluteX);
      })
      .onEnd(() => {
        'worklet';
        if (!active.value || cancelled.value) return;
        // the last shown snap point (the drop rule: never anew from the end position)
        scheduleOnRN(commit, widths[index.value]);
      })
      .onFinalize(() => {
        'worklet';
        if (!active.value) return;
        active.value = 0;
        live.value = 0;
        scheduleOnRN(end);
      });
    // a double click sets narrow (requirement 4); a single press changes nothing
    const double = Gesture.Tap()
      .numberOfTaps(2)
      .maxDuration(TAP_ANY_DURATION_MS)
      .maxDelay(DOUBLE_TAP_MS)
      .maxDistance(6)
      .runOnJS(true)
      .onEnd((e, ok) => {
        if (!ok || (e.pointerType as number) !== MOUSE) return;
        commit(lo);
        releaseFocus();
      });
    return Gesture.Exclusive(pan, double);
  }, [width, widths, lo, hi, dir, startIndex, near, begin, end, commit, pressX, mouse, active, cancelled, index, live, snapX]);

  const onKeyDown = useCallback(
    (e: KeyEvent) => {
      const key = e.key ?? e.nativeEvent?.key;
      let to: number | undefined;
      if (key === 'ArrowLeft' || key === 'ArrowRight') to = snapStep(widths, width, (key === 'ArrowRight') === !right ? 1 : -1);
      else if (key === 'Home' || key === 'Enter') to = lo;
      else if (key === 'End') to = hi;
      if (to === undefined) return;
      e.preventDefault?.();
      e.stopPropagation?.();
      commit(to);
    },
    [widths, width, right, lo, hi, commit],
  );

  const dragLine = useAnimatedStyle(() => ({ opacity: active.value, transform: [{ translateX: live.value }] }));
  const snapLine = useAnimatedStyle(() => ({ opacity: active.value, transform: [{ translateX: snapX.value }] }));
  const shieldMove = useAnimatedStyle(() => ({ transform: [{ translateX: live.value }] }));

  const value = snaps[nearestSnapIndex(widths, width)];
  const webProps = WEB
    ? ({
        dataSet: { paneledge: mark, paneledgeside: edge, ...(shown ? { paneledgeactive: '1' } : null) },
        role: 'separator',
        tabIndex: 0,
        'aria-label': label,
        'aria-orientation': 'vertical',
        'aria-valuenow': Math.round(width),
        'aria-valuemin': lo,
        'aria-valuemax': hi,
        'aria-valuetext': value ? snapText({ ...value, width: Math.round(width) }) : `${Math.round(width)} px`,
        onKeyDown,
        ...KEEP_FOCUS,
      } as object)
    : null;
  return (
    <GestureDetector gesture={gesture} touchAction="none" userSelect="none">
      <View
        {...webProps}
        onLayout={(e) => {
          heightRef.current = e.nativeEvent.layout.height;
        }}
        style={[styles.zone, WEB ? styles.cursor : null, right ? { right: at - PANEL_EDGE_ZONE } : { left: at }]}
      >
        <View {...(WEB ? { dataSet: { paneledgeline: '1' } } : null)} style={[styles.line, { backgroundColor: theme.c.accent }]} />
        <Animated.View style={[styles.snapLine, { borderColor: theme.c.accent }, snapLine]} />
        <Animated.View {...(WEB ? { dataSet: { paneledgedrag: '1' } } : null)} style={[styles.line, { backgroundColor: theme.c.accent }, dragLine]} />
        {shown ? (
          <Animated.View style={[styles.shieldHost, right ? styles.shieldLeft : styles.shieldRight, { top: shown.top }, shieldMove]}>
            <Shield theme={theme} snaps={snaps} index={shown.index} right={right} />
          </Animated.View>
        ) : null}
      </View>
    </GestureDetector>
  );
}

/**
 * The shield: „Breite“, the snap points in the order the edge passes them (a right panel grows to the left: its widest point on the
 * left), the nearest one in the accent, then its words. On the board the points are the columns beside (two points with the same
 * columns show once).
 */
function Shield({ theme, snaps, index, right }: { theme: Theme; snaps: readonly PanelSnap[]; index: number; right: boolean }) {
  const pick = snaps[index];
  const board = pick?.columns !== undefined;
  const items: { key: string; text: string; on: boolean }[] = [];
  for (const s of right ? [...snaps].reverse() : snaps) {
    const text = board ? String(s.columns) : String(s.width);
    if (items.some((i) => i.text === text)) continue;
    items.push({ key: text, text, on: board ? s.columns === pick?.columns : s.width === pick?.width });
  }
  // the board's words follow its numbers („3 4 5 Spalten · 650 px“); in px a dot parts the list from the chosen width („384 · 528 px“)
  const words: ReactNode = pick ? (board ? `${pick.columns === 1 ? 'Spalte' : 'Spalten'} · ${pick.width} px` : `· ${pick.width} px`) : null;
  return (
    <View {...(WEB ? { dataSet: { paneledgeshield: '1' } } : null)} style={[styles.shield, { backgroundColor: theme.c.surface2, borderColor: theme.c.borderStrong, boxShadow: theme.c.shadow2 }]}>
      <Text numberOfLines={1} style={[styles.shieldName, { color: theme.c.ink, fontFamily: FONT.uiSemibold }]}>
        Breite
      </Text>
      {items.map((i) => (
        <View key={i.key} style={[styles.pick, i.on && { backgroundColor: theme.c.accentFill }]} {...(WEB && i.on ? { dataSet: { paneledgepick: i.text } } : null)}>
          <Text numberOfLines={1} style={[styles.shieldNum, { color: i.on ? theme.c.accentContrast : theme.c.ink2, fontFamily: i.on ? FONT.monoSemibold : FONT.mono }]}>
            {i.text}
          </Text>
        </View>
      ))}
      <Text numberOfLines={1} style={[styles.shieldNum, { color: theme.c.ink2, fontFamily: FONT.mono }]}>
        {words}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // the zone: the full height of the row, on the right of the edge's line, above the view and an overlay
  zone: { position: 'absolute', top: 0, bottom: 0, width: PANEL_EDGE_ZONE, zIndex: 30 },
  cursor: { cursor: 'ew-resize' } as object,
  // the line on the edge (2 px, centred on it: the zone begins at the edge)
  line: { position: 'absolute', top: 0, bottom: 0, left: -1, width: 2, pointerEvents: 'none' },
  // the nearest snap point while dragging: a dashed line where the edge will rest (B)
  snapLine: { position: 'absolute', top: 0, bottom: 0, left: -1, width: 0, borderLeftWidth: 2, borderStyle: 'dashed', pointerEvents: 'none' },
  shieldHost: { position: 'absolute', height: SHIELD_H, pointerEvents: 'none' },
  // beside the line on the view's side: a left panel's view lies right of it, a right panel's left
  shieldRight: { left: SHIELD_GAP },
  shieldLeft: { right: PANEL_EDGE_ZONE + SHIELD_GAP },
  shield: { height: SHIELD_H, borderRadius: SHIELD_H / 2, borderWidth: 1, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 6 },
  shieldName: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  pick: { height: SHIELD_PICK_H, minWidth: SHIELD_PICK_H, borderRadius: SHIELD_PICK_H / 2, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center' },
  shieldNum: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, fontVariant: ['tabular-nums'] },
});
