// A page tool's button (r13-gk2, Robin N187; docs/runde13/n187/SPEZ.md §4.2, §6.1, §7): ONE building block for the buttons that
// live on a page instead of in the top bar – the calendar head („Ablage · 4 offen“, „+ Aufgabe“, „Termin“, „Heute“), the
// pinboard's islands (Auswählen, Notiz, Dokument, Bild, the pinboard's name, the zoom) and the file list's „+ Neu ▾“. A face of a
// set height with the corner of a control (RADIUS.control; in the phone's bar a part, `radius`): symbol, label, a quieter rest
// text, ▾. Two tones – `strong` (Inter 600 in ink: a head's button) and
// `quiet` (Inter 500 in ink2, ink on hover: a tool) – and two variants, `outline` (frame controlBorder on controlBg) and `ghost`
// (nothing at rest). The state ladder is the app's: hover controlHover, pressed controlPressed, the face while its menu is open.
// A chosen tool (`selected`) speaks the language of the chosen chips: accentSoft with a line in accentLine, the label ink
// semibold, the symbol accent – its label keeps the semibold width, so choosing moves nothing. Without text the face is a square.
// Touch target (D7): the button (Pressable) is at least 44 × 44 at the touch, the face keeps its height and sits centred in it.

import { ChevronDown } from 'lucide-react-native';
import { forwardRef, type ReactNode, useCallback, useRef } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';

import { boldReserve } from '@/core/layout/textWidth';
import { Text } from '@/ui/common/AppText';
import { controlSize, isTouchPointer } from '@/ui/common/IconButton';
import { useWebTitleRef } from '@/ui/common/webTitle';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

/** Web: a menu opener for assistive technology. */
const HAS_POPUP_MENU = (Platform.OS === 'web' ? { 'aria-haspopup': 'menu' } : {}) as object;

/**
 * Web (R13-GK2-B6): the face of a `ringInside` button draws the keyboard's focus ring over its own fill (_layout.tsx) – on the
 * button the ring lay under the chosen tool's face and was invisible there.
 */
const FOCUS_FACE = (Platform.OS === 'web' ? { dataSet: { focusface: '1' } } : {}) as object;

export interface ToolButtonProps {
  theme: Theme;
  /** Height of the visible face (a head: 34 / 44, an island: 36 / 44, a list head: 28). */
  height: number;
  label?: string;
  /** Quieter text right after the label (medium, ink2): „ · 4 offen“. */
  rest?: string;
  icon?: (color: string) => ReactNode;
  variant?: 'ghost' | 'outline';
  tone?: 'strong' | 'quiet';
  /** The label in 13/18 instead of 14/20 (a list head). */
  small?: boolean;
  /** The label in JetBrains Mono with tabular digits (the zoom's value). */
  mono?: boolean;
  /** The content's distance from the face's left and right edge (default 12) and symbol ↔ text (default 6). */
  padLeft?: number;
  padRight?: number;
  gap?: number;
  /** The chosen tool: accentSoft, a line in accentLine, label ink semibold, symbol accent; announced as aria-pressed. */
  selected?: boolean;
  /** ▾ after the text, px: the button opens a menu. */
  chevron?: number;
  /**
   * r13-gk4 (SPEZ §6.1): the tool's key after its word („Pfeil P“) – JetBrains Mono 12/16 in `muted`, a 1-px edge in `border`,
   * the corner of a part (RADIUS.part), 17 px wide (core/canvas/islands ISLAND.keyChip); only with a label.
   */
  keyHint?: string;
  /** The button opens a menu; `open` = it is open (aria-expanded, the hover face shows while open). */
  popup?: { open: boolean };
  /** Widest the label may be, px: beyond it ends in „…“ (a pinboard's name). */
  labelMax?: number;
  /** Least width of the face (the zoom's value keeps its place from „50 %“ to „400 %“). */
  minWidth?: number;
  /**
   * r13-gk5 (R13-GK5-G3): the content from the left (`padLeft`), the rest of `minWidth` on the right – the tray's handle keeps its
   * symbol where the square „Ablage einklappen“ draws its own, however many digits its count has.
   */
  start?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  /** Web tooltip (a bare symbol names itself; a key hint). */
  title?: string;
  /** Web: data attributes on the button. */
  webData?: Record<string, string>;
  /**
   * Web: the keyboard's focus ring inside the button's edge instead of 2 px around it (a button in an island: no room around
   * it). Either way the ring follows the face's corner (R13-GK2-G5: before a square frame over the island's round edge).
   */
  ringInside?: boolean;
  /**
   * r14-fm2 (DURCHSICHT §3 „Neu gefunden“): the corner of face and button instead of RADIUS.control – RADIUS.part in the phone's
   * bar, where the button stands beside the view switcher's parts (the bar's rule: hollow 4, everything else 2).
   */
  radius?: number;
  /** The pressed button's host comes along (a menu anchors to it). */
  onPress?: (node: View | null) => void;
}

/** Ref points at the button (Pressable) – a menu returns the focus to it. */
export const ToolButton = forwardRef<View, ToolButtonProps>(function ToolButton(
  { theme, height, label, rest, icon, variant = 'ghost', tone = 'strong', small, mono, padLeft = 12, padRight = 12, gap = 6, selected, chevron, keyHint, popup, labelMax, minWidth, start, disabled, accessibilityLabel, title, webData, ringInside, radius, onPress },
  ref,
) {
  const data = ringInside ? { ...webData, focusinside: '1' } : webData;
  // the host for the press (a menu anchors to it) and for the caller's ref
  const own = useRef<View | null>(null);
  const forward = useCallback(
    (node: View | null) => {
      own.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );
  const hostRef = useWebTitleRef(forward, title);
  const touch = isTouchPointer();
  const bare = !label && !rest && !chevron;
  const fontSize = small ? TYPE.chip : TYPE.control;
  const lineHeight = small ? LINE.chip : LINE.control;
  const strong = tone === 'strong';
  const outline = variant === 'outline';
  return (
    <Pressable
      ref={hostRef}
      onPress={disabled || !onPress ? undefined : () => onPress(own.current)}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (label ? `${label}${rest ?? ''}` : undefined)}
      accessibilityState={{ selected: !!selected, disabled: !!disabled, expanded: popup?.open }}
      // RN-Web 0.21 does not translate accessibilityState: the chosen tool as aria-pressed (valid on role=button)
      {...(Platform.OS === 'web' && selected !== undefined ? { 'aria-pressed': selected } : {})}
      aria-expanded={popup ? popup.open : undefined}
      {...(popup ? HAS_POPUP_MENU : null)}
      {...(data && Platform.OS === 'web' ? { dataSet: data } : null)}
      style={[styles.hit, { minHeight: controlSize(height, touch), minWidth: touch ? TOUCH_TARGET_MIN : undefined }, radius !== undefined && { borderRadius: radius }, disabled && styles.disabled]}
    >
      {({ hovered, pressed }: HoverState) => {
        const lit = !disabled && (!!hovered || !!popup?.open);
        const ink = selected || strong || lit ? theme.c.ink : theme.c.ink2;
        const symbol = selected ? theme.c.accent : lit ? theme.c.ink : theme.c.ink2;
        return (
          <View
            {...(ringInside ? FOCUS_FACE : null)}
            style={[
              styles.face,
              bare ? { width: height, alignSelf: 'center' } : { paddingLeft: padLeft - 1, paddingRight: padRight - 1, gap, minWidth },
              start && styles.faceStart,
              radius !== undefined && { borderRadius: radius },
              {
                height,
                backgroundColor: selected ? theme.c.accentSoft : !disabled && pressed ? theme.c.controlPressed : lit ? theme.c.controlHover : outline ? theme.c.controlBg : 'transparent',
                borderColor: selected ? theme.c.accentLine : outline ? theme.c.controlBorder : 'transparent',
              },
            ]}
          >
            {icon ? icon(symbol) : null}
            {label ? (
              <Text
                numberOfLines={1}
                style={[
                  styles.label,
                  { fontSize, lineHeight, color: ink, fontFamily: mono ? FONT.mono : strong || selected ? FONT.uiSemibold : FONT.uiMedium },
                  mono && styles.mono,
                  // a tool that can be chosen keeps its semibold width: choosing it moves nothing
                  selected !== undefined && !strong && { minWidth: boldReserve(label, fontSize) },
                  labelMax !== undefined && { maxWidth: labelMax },
                ]}
              >
                {label}
                {rest ? <Text style={{ color: theme.c.ink2, fontFamily: FONT.uiMedium }}>{rest}</Text> : null}
              </Text>
            ) : null}
            {chevron ? <ChevronDown size={chevron} color={lit ? theme.c.ink : theme.c.ink2} strokeWidth={2} /> : null}
            {keyHint && label ? (
              <Text style={[styles.key, { color: theme.c.muted, borderColor: theme.c.border, fontFamily: FONT.mono }]} {...(Platform.OS === 'web' ? { 'aria-hidden': true } : { accessibilityElementsHidden: true })}>
                {keyHint}
              </Text>
            ) : null}
          </View>
        );
      }}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  // the button: invisible, as large as the face – at the touch at least 44 px; the face sits centred in it. Its radius is the
  // face's: the keyboard's focus ring (an outline of the button, _layout.tsx) follows it
  hit: { justifyContent: 'center', alignItems: 'stretch', flexShrink: 0, borderRadius: RADIUS.control },
  face: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: RADIUS.control, borderWidth: 1 },
  faceStart: { justifyContent: 'flex-start' },
  label: { textAlign: 'center', flexShrink: 1 },
  mono: { fontVariant: ['tabular-nums'] },
  // the key after a tool's word (r13-gk4): 17 wide, centred (ISLAND.keyChip)
  key: { width: 17, fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, borderWidth: 1, borderRadius: RADIUS.part, textAlign: 'center', overflow: 'hidden' },
  disabled: { opacity: 0.45 },
});
