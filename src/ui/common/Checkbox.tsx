// Round checkbox (Plan §7.4: round = state; Robin N038 Punkt 1, r12s/p04): one building block for the board card, the phone
// card, the calendar block, the tray chip, their drag ghosts and the details. Open = ring, done = `good` fill with a tick in
// `goodContrast`; the change runs as the spring SPRINGS.toggle (only opacity and transform, no React render per frame): 99 % of
// the way after ≈ 156 ms by the formula; measured in Chrome 138–141 ms from its first frame, 176–191 ms from the click (the
// first frame waits for the store commit) – README r12s/p04, Zahlen.
// Interactive with `onToggle` (role checkbox, aria-checked – RN-Web 0.21 drops accessibilityState, L-10 –, label „Erledigt“,
// the item's title as description – on the web in the tooltip –, Space toggles as on every checkbox, Enter via RN-Web's press
// handling); without it purely decorative (ghost, card view). The hit area is the Pressable itself, sized by the caller
// (`controlSize`: 44 px at touch, D7) – hitSlop does not work in RN-Web. Web touch: the host passes its own touch-action, so a swipe that starts on the checkbox does
// what one on the host does (P04-B1: with a fixed `manipulation` a sideways swipe on the board went back in history).
// Hover and press (Zustandsleiter Plan §7.1): on cards a soft ink wash behind the circle (works on every category fill) and a
// stronger ring; in the details the square button surface like the other title-row buttons.
// Face (r12fs/fs7): a `size × size` view without a border holds the ring and the fill as absolute layers over its full box, the
// tick centred in the fill at `checkTickSize` – whole-pixel coordinates natively and on the web (before, the fill sat at
// −1.5 px inside the ring's border and an odd tick in an even circle left half a pixel, ≈ 0.7 px too high).
// r13-u8 (U8 requirement 2; Robin N061 „statt dem haken ist immer ein pfleil nach unten … im letzten dann in abgekrüuzelten
// zustand“): in an open stage of a project the same ring carries an arrow down (`advance`) and the press moves the card into the
// next stage – a button „Weiter nach „Do““, not a checkbox; in the last stage it is the checkbox again. The same Pressable stays
// mounted when the arrow leads into the last stage, so the fill springs in over the arrow as on any check.

import { ArrowDown, Check } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { type GestureResponderEvent, Platform, Pressable, type PressableStateCallbackType, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { CARD_CHECKBOX_SIZE, checkTickSize, pressReleasedOn } from '@/core/layout/cardCheckbox';
import { SPRINGS } from '@/core/physics/springs';
import { RADIUS } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

/** Ring width of the open checkbox (WCAG 1.4.11: the ring is the control's boundary, ≥ 3:1 – tests/unit/contrast.test.ts). */
const RING = 1.5;
/** Ink wash behind the circle on cards: hover and pressed (like the press wash in DayColumn, but as a state layer). */
const WASH_HOVER = 0.07;
const WASH_PRESSED = 0.14;
/** Pressed: the circle gives a little (transform only). */
const PRESS_SCALE = 0.9;
/** The fill grows in from this scale while it fades in. */
const FILL_FROM = 0.55;

export const CHECKBOX_LABEL = 'Erledigt';

const WEB_POINTER = (Platform.OS === 'web' ? { cursor: 'pointer', userSelect: 'none' } : {}) as object;

/**
 * Web touch-action of the hit area: the host's own value (P04-B1). `manipulation` (default) only drops the double-tap zoom.
 * 'pan-x pan-y': the board card while the board scrolls sideways (r12s/p11, P11-B11).
 */
export type CheckboxTouchAction = 'manipulation' | 'pan-y' | 'pan-x' | 'pan-x pan-y' | 'none';
const WEB_TOUCH: Record<CheckboxTouchAction, object | null> =
  Platform.OS === 'web'
    ? { manipulation: { touchAction: 'manipulation' }, 'pan-y': { touchAction: 'pan-y' }, 'pan-x': { touchAction: 'pan-x' }, 'pan-x pan-y': { touchAction: 'pan-x pan-y' }, none: { touchAction: 'none' } }
    : { manipulation: null, 'pan-y': null, 'pan-x': null, 'pan-x pan-y': null, none: null };

export interface CheckboxProps {
  checked: boolean;
  theme: Theme;
  /** Visual diameter (card 20, calendar and chip 14, details 20). */
  size?: number;
  /**
   * Ring tone and hover style: 'card' (ring `muted` – ≥ 3:1 on every category fill –, ink wash) or 'panel' (ring
   * `controlEdge` like the input fields on surface/surface2, square button surface).
   */
  tone?: 'card' | 'panel';
  /** Toggle; without it the checkbox is decorative: no role, hidden from assistive tech, no pointer events. */
  onToggle?: () => void;
  /** Size and position of the hit area (the Pressable); the visual sits in it at `inset` (missing axis: centred). */
  hitStyle?: StyleProp<ViewStyle>;
  inset?: { right?: number; bottom?: number; top?: number };
  /**
   * Tab stop: in the details yes; on cards, blocks and chips no – one tab stop per card (CardView), the D key toggles there
   * and screen readers still reach the checkbox.
   */
  tabStop?: boolean;
  /** Mouse hover in and out (the card keeps its own hover while the pointer is on its checkbox). */
  onHoverChange?: (hovered: boolean) => void;
  /**
   * Web touch: the host's touch-action (board card and calendar block 'pan-y', tray chip in the mobile web 'pan-x'); a swipe
   * that starts here must not become a browser gesture the host does not allow (P04-B1).
   */
  touchAction?: CheckboxTouchAction;
  /** Web: data attributes for the DOM (tests, context menu). */
  dataSet?: Record<string, string>;
  label?: string;
  /**
   * Accessible description, e.g. the item's title (P04-B3): every checkbox is named „Erledigt“ (req. 5); the description tells
   * them apart in a screen reader's list of controls. Web: appended to the tooltip (`title`, which the accessible-name
   * computation takes as the description when the name comes from aria-label) – no extra text in the DOM, which lookups of
   * the title would find a second time (a hidden aria-describedby text broke getByText in round10.spec.ts). Native:
   * accessibilityHint.
   */
  description?: string;
  /**
   * r13-u8: an open stage of a project – the ring shows an arrow down; with `onAdvance` the press moves the card on (role button,
   * named `label`, e.g. „Weiter nach „Do““). Only while not checked; without `onAdvance` and `onToggle` decorative (the ghost).
   */
  advance?: { label: string; onAdvance?: () => void };
}

/** Web: tooltip through the DOM attribute (RN-Web 0.21 does not pass `title` on Pressable). */
function useWebTitle(text: string | undefined) {
  const ref = useRef<View | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' || text === undefined) return;
    const el = ref.current as unknown as HTMLElement | null;
    if (el) el.title = text;
  }, [text]);
  return ref;
}

/**
 * Web (r13-ab, P04-B6): was the press released on the box (core/layout/cardCheckbox pressReleasedOn)? RNGH Web captures the pointer
 * at the element under it for an ancestor's gesture (since r13-gk5 the calendar body's mouse swipe), so the browser's click lands on
 * the box even after a drag far away from it. Only a click a pointer made is checked (Chrome's click is a PointerEvent with its
 * `pointerType`); a press from the keyboard (Enter: RN-Web hands over the DOM KeyboardEvent itself, without `nativeEvent`) or without a
 * position always counts.
 */
function releasedOnBox(node: View | null, e: GestureResponderEvent | undefined): boolean {
  const el = node as unknown as HTMLElement | null;
  const n = ((e as { nativeEvent?: unknown } | undefined)?.nativeEvent ?? e ?? {}) as { clientX?: unknown; clientY?: unknown; pointerType?: unknown };
  const byPointer = n.pointerType === 'mouse' || n.pointerType === 'touch' || n.pointerType === 'pen';
  if (!el?.getBoundingClientRect || !byPointer || typeof n.clientX !== 'number' || typeof n.clientY !== 'number') return true;
  const r = el.getBoundingClientRect();
  return pressReleasedOn({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }, n.clientX, n.clientY);
}

/**
 * The good fill with the tick: mounted only while done or fading out – an open checkbox (most cards) is a single ring view,
 * without a mapper. `from`: 0 when it mounts because of a check (springs in), 1 when the checkbox mounts done.
 */
function CheckFill({ checked, from, size, theme, onGone }: { checked: boolean; from: number; size: number; theme: Theme; onGone: () => void }) {
  const on = useSharedValue(from);
  useEffect(() => {
    if (on.value === (checked ? 1 : 0)) return;
    on.value = withSpring(checked ? 1 : 0, { ...SPRINGS.toggle, velocity: 0 }, (finished) => {
      'worklet';
      if (finished && !checked) scheduleOnRN(onGone);
    });
  }, [checked, on, onGone]);
  const fillStyle = useAnimatedStyle(() => ({ opacity: on.value, transform: [{ scale: FILL_FROM + (1 - FILL_FROM) * on.value }] }));
  return (
    // over the ring, the face's full box; the tick in its middle (no nudge: the tick's optical centre lies 0.44/24 below the
    // middle, its bounding box 0.5/24 above – set in the middle it reads calm)
    <Animated.View style={[styles.layer, { borderRadius: size / 2, backgroundColor: theme.c.good }, fillStyle]}>
      <Check size={checkTickSize(size)} color={theme.c.goodContrast} strokeWidth={3} />
    </Animated.View>
  );
}

function CheckboxFace({ checked, theme, size, tone, hovered, pressed, place, arrow = false }: { checked: boolean; theme: Theme; size: number; tone: 'card' | 'panel'; hovered: boolean; pressed: boolean; place: ViewStyle | null; arrow?: boolean }) {
  // the fill stays while it fades out after unchecking; a check after mounting springs it in (not on mount: every card mounts
  // in its state)
  const [prevChecked, setPrevChecked] = useState(checked);
  const [leaving, setLeaving] = useState(false);
  const [springIn, setSpringIn] = useState(false);
  if (prevChecked !== checked) {
    setPrevChecked(checked);
    setLeaving(!checked);
    if (checked) setSpringIn(true);
  }
  const gone = useCallback(() => setLeaving(false), []);
  const ring = !checked && hovered ? theme.c.ink2 : tone === 'panel' ? theme.c.controlEdge : theme.c.muted;
  const wash = tone === 'card' && (hovered || pressed) ? (pressed ? WASH_PRESSED : WASH_HOVER) : 0;
  const halo = size + 8;
  // r14-ks: the face is never the press's target – a press that began on the fill fading out after unchecking lost its end when the
  // fill unmounted under the finger (the touch's target left the DOM: no touchend, no click); the Pressable around it takes it
  return (
    <View style={[place, { width: size, height: size }, styles.faceInert, pressed ? styles.pressed : null]}>
      {wash > 0 ? <View style={[styles.halo, { width: halo, height: halo, borderRadius: halo / 2, left: -4, top: -4, backgroundColor: theme.c.ink, opacity: wash }]} /> : null}
      <View style={[styles.layer, { borderRadius: size / 2, borderWidth: RING, borderColor: ring }]} />
      {/* r13-u8: the arrow of an open stage, in the ring's tone (the same contrast as the ring); the fill covers it on the way to done */}
      {arrow ? (
        <View style={styles.layer}>
          <ArrowDown size={checkTickSize(size)} color={ring} strokeWidth={2.5} />
        </View>
      ) : null}
      {checked || leaving ? <CheckFill checked={checked} from={springIn ? 0 : 1} size={size} theme={theme} onGone={gone} /> : null}
    </View>
  );
}

export function Checkbox({ checked, theme, size = CARD_CHECKBOX_SIZE, tone = 'card', onToggle, hitStyle, inset, tabStop = false, onHoverChange, touchAction = 'manipulation', dataSet, label = CHECKBOX_LABEL, description, advance }: CheckboxProps) {
  // r13-u8: an open stage – the arrow moves on (a button); checked, it is the checkbox as everywhere
  const arrow = advance !== undefined && !checked;
  const press = arrow ? advance.onAdvance : onToggle;
  const action = arrow ? advance.label : checked ? 'Wieder offen' : 'Als erledigt markieren';
  const titleRef = useWebTitle(press ? (description ? `${action} – ${description}` : action) : undefined);
  const place: ViewStyle | null =
    inset && (inset.right !== undefined || inset.bottom !== undefined || inset.top !== undefined) ? { position: 'absolute', right: inset.right, bottom: inset.bottom, top: inset.top } : null;

  if (!press) {
    // decorative: same face, never a target, invisible to assistive tech
    return (
      <View style={[styles.hit, styles.decorative, hitStyle]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" {...(Platform.OS === 'web' ? ({ 'aria-hidden': true } as object) : null)}>
        <CheckboxFace checked={checked} theme={theme} size={size} tone={tone} hovered={false} pressed={false} place={place} arrow={arrow} />
      </View>
    );
  }

  const onKeyDown = (e: { key?: string; nativeEvent?: { key?: string }; preventDefault?: () => void; stopPropagation?: () => void }) => {
    const key = e.key ?? e.nativeEvent?.key;
    // the arrow is a button: RN-Web presses it on Space itself (keyup) – pressing here as well would move the card twice
    if (arrow || (key !== ' ' && key !== 'Spacebar')) return;
    // Space toggles (WAI-ARIA checkbox); RN-Web only handles it for role=button, and the page must not scroll
    e.preventDefault?.();
    e.stopPropagation?.();
    press();
  };
  // a button carries no aria-checked (r13-u8: the arrow); its state is in its name
  const webProps = Platform.OS === 'web' ? ({ ...(arrow ? {} : { 'aria-checked': checked }), onKeyDown, tabIndex: tabStop ? 0 : -1, dataSet: arrow ? { ...dataSet, stagearrow: '1' } : dataSet } as object) : null;
  const onPress = Platform.OS === 'web' ? (e: GestureResponderEvent) => (releasedOnBox(titleRef.current, e) ? press() : undefined) : press;
  return (
    <Pressable
      ref={titleRef}
      onPress={onPress}
      onHoverIn={onHoverChange ? () => onHoverChange(true) : undefined}
      onHoverOut={onHoverChange ? () => onHoverChange(false) : undefined}
      accessibilityRole={arrow ? 'button' : 'checkbox'}
      accessibilityLabel={arrow ? advance.label : label}
      accessibilityState={arrow ? undefined : { checked }}
      accessibilityHint={Platform.OS === 'web' ? undefined : description}
      {...webProps}
      style={({ hovered, pressed }: HoverState) => [
        styles.hit,
        WEB_POINTER,
        WEB_TOUCH[touchAction],
        tone === 'panel' ? { borderRadius: RADIUS.control, backgroundColor: pressed ? theme.c.controlPressed : hovered ? theme.c.controlHover : 'transparent' } : null,
        hitStyle,
      ]}
    >
      {({ hovered, pressed }: HoverState) => (
        <CheckboxFace checked={checked} theme={theme} size={size} tone={tone} hovered={!!hovered} pressed={pressed} place={place} arrow={arrow} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hit: { alignItems: 'center', justifyContent: 'center' },
  // pointerEvents as a style (RN-Web deprecation, Plan §6.7 Nr. 9)
  decorative: { pointerEvents: 'none' },
  faceInert: { pointerEvents: 'none' },
  pressed: { transform: [{ scale: PRESS_SCALE }] },
  halo: { position: 'absolute' },
  // ring and fill: over the face's full box
  layer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
