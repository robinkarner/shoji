// The corner dots of an element (r14-gp, Auftrag runde14-1.0.2-teil-c Paket GP, E35; Robin N265: „diese 2 Reihen vertikalen
// Punkte, ganz oben dezent im Eck, ganz klein … kaum Breite nehmend … für alle größeren Devices“): 2 × 2 dots of 2 px with 2 px
// between in `muted` – the form before r14-ks (Robin V040: „die punkte in der ecke 2 reichen“), now without any grip.
// - Where: in the padding of the element's top right corner, as core/layout/cardCheckbox.ts places them (cardGripDots).
// - When: gripDotsOpacity – with a mouse only while the pointer is over the element, at the touch always quiet (0.35), never in
//   the phone's operation (the caller draws nothing then).
// - Where not (r14-gk, E41, Robin N293: „Kalender würde ich sie eher ganz weglassen“): nowhere in the calendar – blocks, all-day
//   items, sections, tray chips and its drag ghost draw none; the board's cards (CardView, also a routine's and the ghost) keep them.
// - What they are not: no target (pointerEvents 'none' – a press goes to the element beneath, its lift, tap and checkbox as after
//   r14-ks), no name for assistive tech, no room (absolute: title, checkbox and line breaks stay exactly as without them).

import { Platform, StyleSheet, View } from 'react-native';

import { GRIP_DOTS_SIZE, type GripDotsRect } from '@/core/layout/cardCheckbox';

/** Web: hidden from assistive tech (natively the props below). */
const HIDDEN = (Platform.OS === 'web' ? { 'aria-hidden': true } : {}) as object;

export interface GripDotsProps {
  /** The dots' box in the host's outer coordinates (cardCheckbox.ts). */
  place: GripDotsRect;
  /** The host's border: absolute children start inside it. */
  border: number;
  /** `theme.c.muted`. */
  color: string;
  /** gripDotsOpacity: 0 hidden (a mouse not over the element), 1 over it, 0.35 at the touch. */
  opacity: number;
}

export function GripDots({ place, border, color, opacity }: GripDotsProps) {
  return (
    <View
      style={[styles.place, { top: place.top - border, right: place.right - border, opacity }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      {...HIDDEN}
      {...(Platform.OS === 'web' ? { dataSet: { gripdots: place.corner } } : null)}
    >
      {/* two rows of two (Robin V040: „die punkte in der ecke 2 reichen 3 untereinander ist unnötig“) */}
      {[0, 1].map((r) => (
        <View key={r} style={styles.row}>
          <View style={[styles.dot, { backgroundColor: color }]} />
          <View style={[styles.dot, { backgroundColor: color }]} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // pointerEvents as a style (RN-Web deprecates the prop, Plan §6.7 Nr. 9): the dots never take a press
  place: { position: 'absolute', width: GRIP_DOTS_SIZE, height: GRIP_DOTS_SIZE, gap: 2, pointerEvents: 'none' },
  row: { flexDirection: 'row', gap: 2 },
  dot: { width: 2, height: 2, borderRadius: 1 },
});
