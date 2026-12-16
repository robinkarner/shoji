// The quiet calendar sign of an appointment (r13-u6, Auftrag runde13-oberflaeche U-E10, FT §3 „leises Kalender-Symbol ohne Ring,
// nicht antippbar“). Where a task carries its round check – board card, phone card, tray chip, the pinboard's item card and their
// drag ghosts, the details' title row, the detail card – an appointment shows this sign in the same `size × size` box, so the
// title's width and every height stay (cardTextWidth, chipTextReserve: no new measurement, no jump when the kind changes).
// - Never a target (U6 requirement 1: „nicht antippbar, ohne eigenes Ziel“): no role, hidden from assistive tech – the card's own
//   name says „Termin“ (cardA11yLabel) –, no pointer events: a press on it is a press on the card beneath (select, drag, menu).
// - Ink `muted`, the tone of the open ring it replaces: ≥ 3:1 on every category fill and on the panels, computed from the tokens
//   (tests/unit/contrast.test.ts „Termin-Zeichen“). Lucide `Calendar`, its strokes 1.5 px at every size like the ring
//   (`absoluteStrokeWidth`), the glyph a little smaller than the circle (eventGlyphSize) – it reads as a quiet mark, not a button.
// - A building block for the series of appointments (Los W, W2): it takes nothing but size, theme and the web mark.
// `usePastEvent`: an appointment of a past day reads slightly quieter (U6 requirement 3, BM-10) – one boolean per card from the
// store's day, re-rendered only when that changes (the day turns, the item moves).

import { Calendar } from 'lucide-react-native';
import { Platform, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import { isEvent, isPastEvent } from '@/core/domain/itemKind';
import type { Item } from '@/core/domain/types';
import { EVENT_MARK_STROKE, eventGlyphSize } from '@/core/layout/cardCheckbox';
import { useAppStore } from '@/ui/state/appStore';
import type { Theme } from '@/ui/theme/useTheme';

/** What the sign means, for texts that name it (the card's accessible name, the detail card's row). */
export const EVENT_MARK_LABEL = 'Termin';

/** Web: hidden from assistive tech (RN-Web passes aria-* through; natively the props below). */
const HIDDEN = (Platform.OS === 'web' ? { 'aria-hidden': true } : {}) as object;

export interface EventMarkProps {
  theme: Theme;
  /** Edge of the box (the checkbox's visual diameter it replaces: card 20, chip 14, details 20). */
  size: number;
  /** Web: data attributes for the DOM (tests: `data-eventmark` with the item's id). */
  dataSet?: Record<string, string>;
  style?: StyleProp<ViewStyle>;
}

export function EventMark({ theme, size, dataSet, style }: EventMarkProps) {
  return (
    <View
      style={[styles.box, { width: size, height: size }, style]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      {...HIDDEN}
      {...(Platform.OS === 'web' && dataSet ? { dataSet } : null)}
    >
      <Calendar size={eventGlyphSize(size)} color={theme.c.muted} strokeWidth={EVENT_MARK_STROKE} absoluteStrokeWidth />
    </View>
  );
}

/** The item is an appointment of a past day (r13-u6): its title reads quieter. Tasks answer false without reading the day. */
export function usePastEvent(item: Pick<Item, 'kind' | 'date' | 'week'>): boolean {
  return useAppStore((s) => isEvent(item) && isPastEvent(item, s.today));
}

const styles = StyleSheet.create({
  // centred in its box like the circle; never a target (pointerEvents as a style, Plan §6.7 Nr. 9)
  box: { alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' },
});
