// "Aktuelle KW" (Robin N038 point 3, r12s/p06): replaces "Heute" in the top bar. In the current week nothing shows – the board's
// corner cell reads "WOCHE"; scrolled away, the same cell turns into this button with an arrow towards the current week (board:
// up/down; phone pager: left/right). Two short lines ("Aktuelle" / "KW" plus arrow) so it fits the narrow KW column (64 px) as
// well as the 104-px corner without crowding the first lane.
// CurrentWeekCorner: the board's corner cell. Its visibility is decided on the UI thread from the scroll position
// (core/layout/currentWeekCue, with hysteresis); only a change of that state renders – this small component, not the board.
// The cross-fade "WOCHE" ↔ button runs as Reanimated opacity (CURRENT_WEEK_FADE_MS), no layout changes: both sit in one box.
// Worklets capture single SharedValues only (CLAUDE.md rule 3). While a drag runs the pill stays frozen (no render mid-drag).
// r13-g13 (Robin V395, N088): in view but not aligned (current week's top not flush under the heads) the corner adds a small
// button „Aktuelle Woche ausrichten“ beside "WOCHE" (or in its place where both do not fit); it fades in only once the board has
// stood off its place for 250 ms (withDelay on the UI thread, restarted while the board still moves) and is usable only from
// then on – the end of the delay renders this component once.
// r14-hw (Auftrag runde14-1.0.2-teil-d Paket HW, E43; Systemanalyse N2): "WOCHE" is the button „Woche wählen“ – it opens the
// calendar's window „Springen zu“ (WeekJump; its open state is the button's own, opening renders neither the corner nor the board).
// It looks as before at rest and is usable only while the word shows; the pill and the align button stay as they were.
// Nachbesserung r14-hw (R14-HW-B2; Robin N222 „Funktionen überall gleich“): while the pill stands in its place (after every jump)
// the same window opens from the board's menu „Ansicht“ › „Woche wählen …“ (WeekJump requestBoardWeekPick) – docked under the
// menu's button, the focus back to it.
// r14-nf (E63, R14-HW-G3): "WOCHE" carries the open-arrow ˅ of the calendar's title – beside the word (16 px) in the wide corner
// (closer in the frozen 88-px pane, R14-NF-B1), in a second line under it (12 px, the lines of the pill) in the narrow one
// (core/layout/currentWeekCue weekChevronPlace). Where the align button stands beside "WOCHE" it fades in over the ˅, which is
// transparent meanwhile; nothing moves.

import { ArrowDown, ArrowUp, ChevronDown, ChevronLeft, ChevronRight, LocateFixed } from 'lucide-react-native';
import { type ComponentProps, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';
import Animated, { ReduceMotion, type SharedValue, useAnimatedReaction, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { IsoWeek } from '@/core/domain/types';
import { maxScrollY } from '@/core/layout/boardScroll';
import {
  ALIGN_SHOW_DELAY_MS,
  type AlignPlace,
  alignButtonPlace,
  cornerCue,
  CUE_ABOVE,
  CUE_IN_VIEW,
  CUE_OFFSET,
  cueShowsPill,
  CURRENT_WEEK_FADE_MS,
  type CurrentWeekCue,
  WEEK_FACE_PAD,
  type WeekChevronPlace,
  weekChevronPlace,
} from '@/core/layout/currentWeekCue';
import { useRenderProbe } from '@/dev/renderProbe';
import { Text } from '@/ui/common/AppText';
import { Eyebrow } from '@/ui/common/Eyebrow';
import { HAS_POPUP_DIALOG, listenBoardWeekPick, useWeekJump, WEEK_PICK_ACTION } from '@/ui/common/WeekJump';
import { isDragBusy, useDragShared } from '@/ui/drag/DragContext';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { FONT, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

export type CueArrow = 'up' | 'down' | 'left' | 'right';

/** Line height of the two short lines: two lines plus padding stay within the 44-px column head. */
const LINE_H = 15;
/** The columns edit mode's name in the corner, two short lines (r12s/p12, req. 5; P12-B1). */
export const EDIT_MODE_TITLE = 'Spalten\nbearbeiten';

export interface CurrentWeekButtonProps {
  theme: Theme;
  arrow: CueArrow;
  onPress: () => void;
  /** Off while faded out: not focusable, not hittable, hidden from assistive tech. */
  interactive: boolean;
  /** Accessible name; starts with the visible "Aktuelle KW" (label in name). */
  accessibilityLabel: string;
  /** Tooltip in the web (mouse). */
  tooltip?: string;
  /** Touch: hit area at least 44 × 44 (D7). */
  touch?: boolean;
  /** Narrow KW column (56 px): one step smaller text. */
  small?: boolean;
  /**
   * Web: where the keyboard focus goes when the button fades out while it holds the focus (P06-B3) – null while the target is
   * not mounted yet (the board's current row mounts during the scroll back). Without it, or if it never comes, the focus is
   * only released. Must be stable (useCallback).
   */
  focusAfterHide?: () => HTMLElement | null;
}

/**
 * How long the hand-over waits for the focus target to mount before the focus is only released: at least this many frames AND
 * this many ms (Los H Nacharbeit). The current row mounts only once the scroll back has carried it into the window – measured
 * after a 3000-px jump (Enter on the pill): 11–21 frames after the fade without throttling, 71–82 at CPU ×3, up to 147 at ×4;
 * 30 frames alone dropped the focus on <body> under load (P06-B3 red in the whole suite). The frames keep a stalled page (no
 * frames while the time runs) from giving up early. Waiting longer costs nothing: the faded button has no onPress, and Tab moves
 * on from it.
 */
const FOCUS_WAIT_FRAMES = 30;
const FOCUS_WAIT_MS = 6000;

function ArrowIcon({ arrow, color, size }: { arrow: CueArrow; color: string; size: number }) {
  const Icon = arrow === 'up' ? ArrowUp : arrow === 'down' ? ArrowDown : arrow === 'left' ? ChevronLeft : ChevronRight;
  return <Icon size={size} color={color} strokeWidth={2.4} />;
}

/** Web: RN-Web 0.21 does not pass `title` through Pressable – set it on the element (like CalendarNav). */
function useTooltip(ref: RefObject<View | null>, tooltip: string | undefined): void {
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = ref.current as unknown as HTMLElement | null;
    if (el && tooltip) el.title = tooltip;
  }, [ref, tooltip]);
}

/**
 * Faded out while focused (pressed by keyboard, the view went back): never leave the focus on an invisible button, and not on
 * <body> either (P06-B3: the next Tab started at the top bar again) – hand it to the caller's target once that is mounted.
 * Layout effect: in the same commit that hides the button, before the browser builds its accessibility tree (no "aria-hidden on a
 * focused element" warning when the target is already there). The pill and the align button (r13-g13) alike.
 */
function useFocusHandOver(ref: RefObject<View | null>, interactive: boolean, focusAfterHide: (() => HTMLElement | null) | undefined): void {
  useLayoutEffect(() => {
    if (interactive || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const el = ref.current as unknown as HTMLElement | null;
    if (!el || !el.contains(document.activeElement)) return;
    let frames = 0;
    let raf = 0;
    const start = performance.now();
    const step = () => {
      const active = document.activeElement as HTMLElement | null;
      if (!active || !el.contains(active)) return; // the focus moved on meanwhile
      const target = focusAfterHide?.() ?? null;
      if (target && target.isConnected) {
        target.focus({ preventScroll: true });
        return;
      }
      const waiting = ++frames < FOCUS_WAIT_FRAMES || performance.now() - start < FOCUS_WAIT_MS;
      if (focusAfterHide && waiting) raf = requestAnimationFrame(step);
      else active.blur();
    };
    step();
    return () => cancelAnimationFrame(raf);
  }, [ref, interactive, focusAfterHide]);
}

/** Hidden from assistive tech while it cannot be used (web: aria-hidden; natively the RN equivalents). */
function a11yHidden(hidden: boolean): object {
  return Platform.OS === 'web' ? { 'aria-hidden': hidden } : { accessibilityElementsHidden: hidden, importantForAccessibility: hidden ? ('no-hide-descendants' as const) : ('auto' as const) };
}

/** r14-hw: the face of „WOCHE“ as a button with the mouse (the head's controls are 28 px there); at the touch the hit is 44 high. */
const WEEK_FACE_MOUSE = 28;
/**
 * Nachbesserung r14-hw (R14-HW-G5): the face at the touch – inside its 44-px hit area (the corner's whole height), 4 px clear of
 * the top bar above and of the rows below; before it filled the hit and touched the bar.
 */
const WEEK_FACE_TOUCH = 36;
/** R14-HW-G5: the face keeps at least this much from the corner's left edge (the screen's edge in the narrow KW column). */
const WEEK_FACE_EDGE = 4;
/**
 * Web (Nachbesserung r14-hw, R14-HW-G4): the keyboard's ring on the button's face, inside its rounded edge (_layout.tsx
 * `data-focusinside`, as ToolButton) – the pill's hit spans the corner's width, its ring framed the whole cell and ran under the
 * first column's head.
 */
const RING_ON_FACE = (Platform.OS === 'web' ? { dataSet: { focusinside: '1' } } : {}) as object;
const FOCUS_FACE = (Platform.OS === 'web' ? { dataSet: { focusface: '1' } } : {}) as object;
/** r14-nf (E63): the ˅ of „WOCHE“, beside the word or in a second line under it (marked for the tests). */
const chevronMark = (place: 'beside' | 'below'): object => (Platform.OS === 'web' ? { dataSet: { weekchevron: place } } : { testID: `weekchevron-${place}` });
const CHEVRON_MARK = { beside: chevronMark('beside'), below: chevronMark('below') } as const;

interface WeekPickButtonProps {
  theme: Theme;
  touch: boolean;
  /** Where „WOCHE“ starts in the corner: the face reaches at most WEEK_FACE_PAD beyond it and keeps 4 px from the corner's edge. */
  textLeft: number;
  /** r14-nf (E63): where its ˅ stands, the arrow's opacity (0 under the align button beside the word) and whether that button shows. */
  chevron: WeekChevronPlace;
  chevronStyle: ComponentProps<typeof Animated.View>['style'];
  alignShown: boolean;
  /** Usable only while „WOCHE“ shows (not under the pill, the mode's name or the align button in its place). */
  interactive: boolean;
  weekInView: () => IsoWeek;
  onPick: (week: IsoWeek) => void;
  /** Web: where the focus goes when it fades out while it holds the focus (the pill in its place). */
  focusAfterHide: () => HTMLElement | null;
  /**
   * The corner's fading layer of the word (its place, fade and pointer rule). Nachbesserung r14-hw (R14-HW-B2): the window is drawn
   * beside that layer, not inside it – opened from the menu while the pill stands there, the layer is hidden and takes no pointer.
   */
  layerStyle: ComponentProps<typeof Animated.View>['style'];
}

/**
 * r14-hw (Auftrag runde14-1.0.2-teil-d Paket HW, E43; Systemanalyse N2): the corner's „WOCHE“ opens the calendar's window „Springen
 * zu“ (WeekJump) – named „Woche wählen“, a quiet face on hover and press; since r14-nf (E63) with the ˅ of the calendar's title. The
 * picked week stands on top under the column heads (Board jumpToWeek).
 */
function WeekPickButton({ theme, touch, textLeft, chevron, chevronStyle, alignShown, interactive, weekInView, onPick, focusAfterHide, layerStyle }: WeekPickButtonProps) {
  const ref = useRef<View | null>(null);
  // the narrow KW column (iPad upright: „WOCHE“ 8 px in) – the face 4 px beyond the word, never up to the screen's edge
  const pad = Math.min(WEEK_FACE_PAD, Math.max(0, textLeft - WEEK_FACE_EDGE));
  useTooltip(ref, WEEK_PICK_ACTION);
  useFocusHandOver(ref, interactive, focusAfterHide);
  const jump = useWeekJump(ref, weekInView, onPick, touch);
  // Nachbesserung r14-hw (R14-HW-B2): the menu „Ansicht“ › „Woche wählen …“ opens this window under the menu's button – also while
  // „Aktuelle KW“ stands in the place of the word (show is stable: its ref and the board's weekInView are)
  const show = jump.show;
  useEffect(() => listenBoardWeekPick((at) => show(undefined, at)), [show]);
  // the two lines of the narrow corner (30 px) need the taller face with the mouse too
  const faceH = touch || !chevron.beside ? WEEK_FACE_TOUCH : WEEK_FACE_MOUSE;
  // the face's end after the ˅; under the align button it ends after the word as before (the arrow keeps its place, transparent)
  const trail = alignShown ? pad - chevron.gap - chevron.size : Math.min(pad, chevron.facePad);
  return (
    <>
      <Animated.View style={layerStyle} aria-hidden={!interactive}>
        <Pressable
          ref={ref}
          onPress={interactive ? () => jump.show() : undefined}
          disabled={Platform.OS === 'web' ? undefined : !interactive}
          accessibilityRole="button"
          accessibilityLabel={WEEK_PICK_ACTION}
          aria-expanded={jump.openHere}
          tabIndex={interactive ? 0 : -1}
          {...HAS_POPUP_DIALOG}
          {...(interactive ? jump.keys : null)}
          {...a11yHidden(!interactive)}
          {...RING_ON_FACE}
          // R14-HW-G5: the hit area (44 px high at the touch, the corner's height) and inside it the face – 4 px from the bar above
          style={[styles.weekHit, { marginLeft: -pad, minWidth: touch ? TOUCH_TARGET_MIN : undefined, height: touch ? TOUCH_TARGET_MIN : faceH }, !interactive && styles.noHit]}
        >
          {({ hovered, pressed }: HoverState) => {
            // R14-HW-B6: lit by its own window only – the one the menu „Ansicht“ opened docks under that menu's button
            const lit = !!hovered || jump.openHere;
            const arrow = <ChevronDown size={chevron.size} color={lit ? theme.c.ink : theme.c.ink2} strokeWidth={2} />;
            return (
              <View
                {...FOCUS_FACE}
                style={[
                  styles.weekFace,
                  chevron.beside ? styles.weekRow : null,
                  { paddingLeft: pad, paddingRight: Math.max(0, trail), height: faceH, backgroundColor: pressed ? theme.c.controlPressed : lit ? theme.c.controlHover : 'transparent' },
                ]}
              >
                <Eyebrow theme={theme} style={chevron.beside ? null : styles.weekLine}>
                  Woche
                </Eyebrow>
                {chevron.beside ? (
                  <Animated.View {...CHEVRON_MARK.beside} style={[{ marginLeft: chevron.gap, width: chevron.size, marginRight: Math.min(0, trail) }, chevronStyle]}>
                    {arrow}
                  </Animated.View>
                ) : (
                  // its drawn stroke starts with the word (the outer quarter of its box is empty)
                  <View {...CHEVRON_MARK.below} style={[styles.weekLineBox, { width: chevron.size, marginLeft: -chevron.size / 4 }]}>
                    {arrow}
                  </View>
                )}
              </View>
            );
          }}
        </Pressable>
      </Animated.View>
      {/* the window beside the word's layer (R14-HW-B2): opened from the menu while that layer is hidden and takes no pointer */}
      {jump.layer}
    </>
  );
}

/** The pill itself (two lines); fading is the caller's job. */
export function CurrentWeekButton({ theme, arrow, onPress, interactive, accessibilityLabel, tooltip, touch, small, focusAfterHide }: CurrentWeekButtonProps) {
  const ref = useRef<View | null>(null);
  useTooltip(ref, tooltip);
  useFocusHandOver(ref, interactive, focusAfterHide);
  const fontSize = small ? TYPE.eyebrow - 1 : TYPE.eyebrow;
  const textStyle = [styles.text, { fontSize, fontFamily: FONT.uiMedium, color: theme.c.ink }];
  const iconSize = small ? 11 : 12;
  const leading = arrow === 'left';
  // r13-g10 (R13-K5-D11, Robin V090 „Aktuelle KW“): the pager's sideways arrow stands outside the name, beside both lines – in
  // the second line „‹ KW“ it read „Aktuelle ‹ KW“; up and down (the board's corner) keep it after „KW“, which reads in order
  const side = arrow === 'left' || arrow === 'right';
  const hidden = a11yHidden(!interactive);
  return (
    <Pressable
      ref={ref}
      onPress={interactive ? onPress : undefined}
      // web: RN-Web renders this as a <button>, and `disabled` sets the HTML attribute – Chrome then drops the focus in the very
      // commit that hides it, before the hand-over above can run (P06-B3). Not hittable without it anyway: no onPress, tabindex
      // -1, pointer events off, aria-hidden.
      disabled={Platform.OS === 'web' ? undefined : !interactive}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      tabIndex={interactive ? 0 : -1}
      {...hidden}
      {...RING_ON_FACE}
      style={[styles.hit, touch ? styles.hitTouch : null, !interactive && styles.noHit]}
    >
      {({ hovered, pressed }: HoverState) => (
        <View
          // Nachbesserung r14-hw (R14-HW-G4): the keyboard's ring follows the pill's rounded face, not its hit (the corner's width)
          {...FOCUS_FACE}
          style={[
            styles.face,
            small ? styles.faceSmall : null,
            side ? styles.faceSide : null,
            {
              backgroundColor: pressed ? theme.c.controlPressed : hovered ? theme.c.controlHover : theme.c.controlBg,
              borderColor: theme.c.controlBorder,
            },
          ]}
        >
          {side ? (
            <>
              {leading ? <ArrowIcon arrow={arrow} color={theme.c.ink2} size={iconSize} /> : null}
              <View>
                <Text numberOfLines={1} style={textStyle}>
                  Aktuelle
                </Text>
                <Text numberOfLines={1} style={textStyle}>
                  KW
                </Text>
              </View>
              {leading ? null : <ArrowIcon arrow={arrow} color={theme.c.ink2} size={iconSize} />}
            </>
          ) : (
            <>
              <Text numberOfLines={1} style={textStyle}>
                Aktuelle
              </Text>
              <View style={styles.second}>
                <Text numberOfLines={1} style={textStyle}>
                  KW
                </Text>
                <ArrowIcon arrow={arrow} color={theme.c.ink2} size={iconSize} />
              </View>
            </>
          )}
        </View>
      )}
    </Pressable>
  );
}

/**
 * Opacity 0 → 1 for a visibility decided in React (phone pager): starts on the change, runs on the UI thread. Returns the
 * progress value for an animated style.
 */
export function useCueFade(visible: boolean): SharedValue<number> {
  const fade = useSharedValue(visible ? 1 : 0);
  useEffect(() => {
    fade.value = withTiming(visible ? 1 : 0, { duration: CURRENT_WEEK_FADE_MS });
  }, [visible, fade]);
  return fade;
}

/** Web: marks the align button (r13-g13) – the pill's selectors in the tests leave it out. */
const ALIGN_MARK = (Platform.OS === 'web' ? { dataSet: { weekalign: '1' } } : {}) as object;
/** The symbol on the align button (G13-E3). */
const ALIGN_ICON = 14;

interface AlignButtonProps {
  theme: Theme;
  place: AlignPlace;
  /** Height of the hit area: the face at the touch sits centred in a 44-px one. */
  hitH: number;
  /** Off until the fade-in begins and once it fades out: not focusable, not hittable, hidden from assistive tech (G13-E5). */
  interactive: boolean;
  onPress: () => void;
  currentLabel: string;
  focusAfterHide?: () => HTMLElement | null;
}

/**
 * r13-g13 (Robin V395): the small button „Aktuelle Woche ausrichten“ – the symbol `LocateFixed` on a quiet face like the pill's
 * (G13-E3): with the mouse 22 × 22 (face = hit), at the touch a 28-px face in a 44-px hit area. Fading is the caller's job.
 */
function AlignButton({ theme, place, hitH, interactive, onPress, currentLabel, focusAfterHide }: AlignButtonProps) {
  const ref = useRef<View | null>(null);
  useTooltip(ref, `Aktuelle Woche ausrichten (${currentLabel})`);
  useFocusHandOver(ref, interactive, focusAfterHide);
  return (
    <Pressable
      ref={ref}
      onPress={interactive ? onPress : undefined}
      // web: no `disabled` (see CurrentWeekButton: Chrome dropped the focus before the hand-over could run)
      disabled={Platform.OS === 'web' ? undefined : !interactive}
      accessibilityRole="button"
      accessibilityLabel={`Aktuelle ${currentLabel} ausrichten`}
      tabIndex={interactive ? 0 : -1}
      {...a11yHidden(!interactive)}
      {...ALIGN_MARK}
      style={[styles.alignHit, { width: place.hitW, height: hitH }, !interactive && styles.noHit]}
    >
      {({ hovered, pressed }: HoverState) => (
        <View
          style={[
            styles.alignFace,
            {
              marginLeft: place.faceLeft - place.hitLeft,
              width: place.face,
              height: place.face,
              backgroundColor: pressed ? theme.c.controlPressed : hovered ? theme.c.controlHover : theme.c.controlBg,
              borderColor: theme.c.controlBorder,
            },
          ]}
        >
          <LocateFixed size={ALIGN_ICON} color={theme.c.ink2} strokeWidth={2} />
        </View>
      )}
    </Pressable>
  );
}

export interface CurrentWeekCornerProps {
  theme: Theme;
  /** Width of the KW column and the board margin: the corner spans both, up to the first lane. */
  kwWidth: number;
  margin: number;
  /** Box of the corner below the table strip of the column heads. */
  top: number;
  height: number;
  /** Visible height of the board's scroll area (without the column heads), owned by the board. */
  scrollAreaH: SharedValue<number>;
  /** Index of the current week's row in the board layout; −1 = not on the board. */
  currentRow: number;
  /** Label of the current week for the accessible name ("KW 41"). */
  currentLabel: string;
  touch: boolean;
  /**
   * Columns edit mode: no button; "WOCHE" gives way to the mode's name „Spalten bearbeiten“ in two short lines (r12s/p12, req. 5:
   * „statt WOCHE den Hinweis Spalten bearbeiten“; P12-B1). On the narrow board the first "+" field leaves 36 px of the corner:
   * the corner stays empty there – „Fertig“ in the top bar names the mode (the legend that carried the name below the corner went
   * with r12fs/fs4, Robin N056 point 8).
   */
  editing: boolean;
  /** Back to the current week (Board.scrollToWeek): the pill and the align button alike (G13-E7). */
  onPress: () => void;
  /** Web: the current week's focus target once it is mounted (see CurrentWeekButton.focusAfterHide). */
  focusAfterHide?: () => HTMLElement | null;
  /** Room below the last row (touch board): with the rows, the bars and the visible height the board's largest scroll offset. */
  endReserve: number;
  /**
   * r14-hw (E43): „WOCHE“ opens the week picker – the week the board shows (read when it opens) and the picked week (the board
   * puts it on top). Absent: „WOCHE“ is the plain word, as before.
   */
  weekInView?: () => IsoWeek;
  onPickWeek?: (week: IsoWeek) => void;
}

/**
 * The board's corner cell: "WOCHE" while the current week is in view and aligned, otherwise "Aktuelle KW ↑/↓"; in view but off
 * its place (r13-g13) the small align button beside "WOCHE" – or in its place where both do not fit (G13-E6).
 */
export function CurrentWeekCorner({ theme, kwWidth, margin, top, height, scrollAreaH, currentRow, currentLabel, touch, editing, onPress, focusAfterHide, endReserve, weekInView, onPickWeek }: CurrentWeekCornerProps) {
  useRenderProbe('CurrentWeekCorner');
  // r14-hw: the pill in the place of „WOCHE“ – where the focus goes when „WOCHE“ fades out under it (web)
  const rootRef = useRef<View | null>(null);
  const pillOfCorner = useCallback((): HTMLElement | null => ((rootRef.current as unknown as HTMLElement | null)?.querySelector?.('[aria-label^="Aktuelle KW"]') as HTMLElement | null) ?? null, []);
  // single SharedValues from the drag context – never the whole object in a worklet
  const { geometry, scrollY, phase, totalHeight, scrollBars } = useDragShared();
  // what the corner shows (UI thread) and what React was told last: a change of the pill at once, the align button only once
  // its delay has run out (r13-g13, G13-E5) – until then it stays unusable
  const cueSv = useSharedValue<number>(CUE_IN_VIEW);
  const toldSv = useSharedValue<number>(CUE_IN_VIEW);
  const fade = useSharedValue(0);
  const alignFade = useSharedValue(0);
  /** Runs out with the align button's delay: its end fades the button in and makes it usable (one render). */
  const alignGate = useSharedValue(0);
  /** Scroll offset at which the delay last (re)started – a move while waiting starts it again. */
  const alignY = useSharedValue(Number.NaN);
  // last direction stays while fading out
  const [state, setState] = useState<{ cue: CurrentWeekCue; dir: CurrentWeekCue }>({ cue: CUE_IN_VIEW, dir: CUE_ABOVE });
  const onCue = useCallback((cue: CurrentWeekCue) => setState((s) => (s.cue === cue ? s : { cue, dir: cueShowsPill(cue) ? cue : s.dir })), []);
  const allowed = !editing;
  const allowedSv = useSharedValue(allowed ? 1 : 0);
  // "WOCHE" fades out in the edit mode (r12s/p12) – opacity only, nothing moves
  const modeFade = useSharedValue(editing ? 0 : 1);
  useEffect(() => {
    allowedSv.value = allowed ? 1 : 0;
    modeFade.value = withTiming(allowed ? 1 : 0, { duration: CURRENT_WEEK_FADE_MS });
  }, [allowed, allowedSv, modeFade]);

  useAnimatedReaction(
    () => {
      // while a drag runs or settles: the pill stays (it changes after the drop, not under the hand), the align button gives way
      // (G13-E7)
      if (isDragBusy(phase.value)) return cueShowsPill(cueSv.value) ? cueSv.value : CUE_IN_VIEW;
      if (allowedSv.value === 0) return CUE_IN_VIEW;
      const g = geometry.value;
      if (!g || currentRow < 0 || currentRow >= g.rowTops.length) return CUE_IN_VIEW;
      const viewH = scrollAreaH.value;
      const maxY = maxScrollY(totalHeight.value, endReserve, scrollBars.value.bottom, viewH);
      return cornerCue(g.rowTops[currentRow], g.rowHeights[currentRow], scrollY.value, viewH, maxY, cueSv.value);
    },
    (next) => {
      // compare with the shown state, not with `prev`: a reaction re-created for a new row (week list moved, midnight) starts
      // with prev = null and must still hide a button that is showing
      const was = cueSv.value;
      if (next === CUE_OFFSET && toldSv.value !== CUE_OFFSET) {
        // not shown yet: the wait (re)starts whenever the board comes off its place or moves on while off – the button fades in
        // once the board has stood off for ALIGN_SHOW_DELAY_MS (withDelay, no JS timer; the delay is no motion, so it holds under
        // „reduce motion“ too). Scrolling through the week, a glide into place (the pill) or a snap shows nothing. The end of
        // the delay starts the fade and makes the button usable in the same step (one render).
        const y = scrollY.value;
        if (was !== CUE_OFFSET || y !== alignY.value) {
          alignY.value = y;
          alignGate.value = withDelay(
            ALIGN_SHOW_DELAY_MS,
            withTiming(1, { duration: 0 }, (finished) => {
              'worklet';
              if (!finished || cueSv.value !== CUE_OFFSET) return;
              alignFade.value = withTiming(1, { duration: CURRENT_WEEK_FADE_MS });
              toldSv.value = CUE_OFFSET;
              scheduleOnRN(onCue, CUE_OFFSET);
            }),
            ReduceMotion.Never,
          );
        }
      }
      if (next === was) return;
      cueSv.value = next;
      if (cueShowsPill(next) !== cueShowsPill(was)) fade.value = withTiming(cueShowsPill(next) ? 1 : 0, { duration: CURRENT_WEEK_FADE_MS });
      if (was === CUE_OFFSET) {
        // fades out at once; a wait still running is cancelled with it (its gate reports nothing)
        alignFade.value = withTiming(0, { duration: CURRENT_WEEK_FADE_MS });
        alignGate.value = 0;
      }
      const tell = next === CUE_OFFSET ? CUE_IN_VIEW : next;
      if (tell === toldSv.value) return;
      toldSv.value = tell;
      scheduleOnRN(onCue, tell as CurrentWeekCue);
    },
    [currentRow, endReserve],
  );

  const pillShown = cueShowsPill(state.cue);
  const alignShown = state.cue === CUE_OFFSET;
  const up = state.dir === CUE_ABOVE;
  const narrow = kwWidth < 80;
  // the eyebrow keeps its place (aligned with the KW labels of the rows); the pill starts a little further left so its text does
  const textLeft = Math.min(16, Math.max(8, kwWidth - 48));
  const place = alignButtonPlace(kwWidth + margin, textLeft, touch, TOUCH_TARGET_MIN);
  const hitH = touch ? Math.max(place.face, TOUCH_TARGET_MIN) : place.face;
  // where the align button does not fit beside "WOCHE", the two cross-fade in the same place (G13-E6)
  const replace = !place.beside;
  const eyebrowStyle = useAnimatedStyle(() => ({ opacity: (1 - fade.value) * modeFade.value * (replace ? 1 - alignFade.value : 1) }), [replace]);
  const buttonStyle = useAnimatedStyle(() => ({ opacity: fade.value }));
  // the mode's name cross-fades with "WOCHE" (same place, same fade)
  const titleStyle = useAnimatedStyle(() => ({ opacity: 1 - modeFade.value }));
  const alignStyle = useAnimatedStyle(() => ({ opacity: alignFade.value }));
  // r14-nf (E63): the ˅ of „WOCHE“ – where the align button stands beside the word it fades in over the arrow's place
  const chevron = weekChevronPlace(kwWidth + margin, textLeft);
  const chevronStyle = useAnimatedStyle(() => ({ opacity: 1 - alignFade.value }));
  const titleHidden = a11yHidden(!editing);
  const weekHidden = pillShown || editing || (alignShown && replace);
  return (
    <View ref={rootRef} style={{ width: kwWidth + margin, height, marginTop: top }}>
      {weekInView && onPickWeek ? (
        <WeekPickButton
          theme={theme}
          touch={touch}
          textLeft={textLeft}
          chevron={chevron}
          chevronStyle={chevronStyle}
          alignShown={alignShown && !replace}
          interactive={!weekHidden}
          weekInView={weekInView}
          onPick={onPickWeek}
          focusAfterHide={pillOfCorner}
          layerStyle={[styles.layer, { paddingLeft: textLeft }, eyebrowStyle, weekHidden && styles.noHit]}
        />
      ) : (
        <Animated.View style={[styles.layer, { paddingLeft: textLeft }, eyebrowStyle, weekHidden && styles.noHit]} aria-hidden={weekHidden}>
          <Eyebrow theme={theme}>Woche</Eyebrow>
        </Animated.View>
      )}
      <Animated.View style={[styles.layer, { paddingLeft: narrow ? 3 : textLeft - 8 }, buttonStyle, !pillShown && styles.noHit]}>
        <CurrentWeekButton
          theme={theme}
          arrow={up ? 'up' : 'down'}
          onPress={onPress}
          interactive={pillShown}
          touch={touch}
          small={narrow}
          accessibilityLabel={`Aktuelle ${currentLabel}, ${up ? 'nach oben' : 'nach unten'}`}
          tooltip={`Zur aktuellen Woche (${currentLabel})`}
          focusAfterHide={focusAfterHide}
        />
      </Animated.View>
      {/* the mode's name after the button's layer (the "WOCHE" layer stays the button layer's previous sibling) */}
      {narrow ? null : (
        <Animated.View style={[styles.layer, styles.noHit, { paddingLeft: touch ? textLeft - 4 : textLeft }, titleStyle]} {...titleHidden}>
          {/* 88-px corner: 72 px of text with the mouse (first "+" field in the margin); at the touch the 44-px field starts at 76 –
              4 px further left there, so "bearbeiten" keeps ≥ 6 px of air to it */}
          <Text style={[styles.title, { fontSize: touch ? TYPE.eyebrow - 1 : TYPE.eyebrow, fontFamily: FONT.uiSemibold, color: theme.c.muted }]}>{EDIT_MODE_TITLE}</Text>
        </Animated.View>
      )}
      {/* r13-g13: the align button last, its fading box exactly its hit area – no covering layer (an Animated.View drops a
          'box-none' in the web, CODEKARTE Fallstricke): unusable, the box takes no pointer either */}
      <Animated.View style={[styles.alignBox, { left: place.hitLeft, top: (height - hitH) / 2 }, alignStyle, !alignShown && styles.noHit]}>
        <AlignButton theme={theme} place={place} hitH={hitH} interactive={alignShown} onPress={onPress} currentLabel={currentLabel} focusAfterHide={focusAfterHide} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  hit: { justifyContent: 'center', alignItems: 'flex-start' },
  hitTouch: { minHeight: TOUCH_TARGET_MIN, minWidth: TOUCH_TARGET_MIN },
  noHit: { pointerEvents: 'none' },
  face: { paddingHorizontal: 7, paddingVertical: 3, borderWidth: 1, borderRadius: RADIUS.control, alignItems: 'flex-start' },
  faceSmall: { paddingHorizontal: 5 },
  // the pager's pill: the sideways arrow beside both lines, a little less padding so the week's title keeps its room (R13-K5-D11)
  faceSide: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 5 },
  text: { lineHeight: LINE_H },
  title: { lineHeight: LINE_H },
  second: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  layer: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, justifyContent: 'center' },
  alignBox: { position: 'absolute' },
  // r14-hw: „WOCHE“ as a button – its face 8 px beyond the word, the word where it stood (aligned with the rows' KW labels);
  // Nachbesserung (R14-HW-G5): the hit holds the face, centred in it
  weekHit: { alignSelf: 'flex-start', justifyContent: 'center', borderRadius: RADIUS.control },
  weekFace: { justifyContent: 'center', borderRadius: RADIUS.control },
  // r14-nf (E63): the word and its ˅ on one middle line; in the narrow corner two lines as the pill's („Aktuelle“ / „KW ↑“)
  weekRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start' },
  weekLine: { lineHeight: LINE_H },
  weekLineBox: { height: LINE_H, justifyContent: 'center' },
  alignHit: { justifyContent: 'center' },
  alignFace: { borderWidth: 1, borderRadius: RADIUS.control, alignItems: 'center', justifyContent: 'center' },
});
