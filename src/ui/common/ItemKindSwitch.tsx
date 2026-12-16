// The switch „Aufgabe · Termin“ (r13-u6, Auftrag runde13-oberflaeche U-E10, U6 requirement 2): since r13-g8 (G8-E1) in the details'
// head in front, where the eyebrow „Element“ stood (panel, overlay and the phone's details page – one Inspector). Two quiet segments, the item's kind chosen; a press on the
// other makes the item that kind with one undo entry (appStore.setItemKind – to an appointment the check goes with it, the toast
// says so). Web: the key K in the tooltip over the whole switch (the segments carry no title of their own, so the browser shows
// the switch's). A building block for the series of appointments (Los W, W2): it takes the kind and a callback, nothing else.

import { useCallback } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import type { KindChoice } from '@/core/domain/itemKind';
import { Segmented } from '@/ui/common/Segmented';
import { setWebTitle } from '@/ui/common/webTitle';
import type { Theme } from '@/ui/theme/useTheme';

/** Tooltip of the switch (web, a mouse at hand): what it does and its key. */
export const KIND_SWITCH_TITLE = 'Aufgabe oder Termin (Taste K)';

const OPTIONS: { value: KindChoice; label: string; accessibilityLabel: string }[] = [
  { value: 'task', label: 'Aufgabe', accessibilityLabel: 'Aufgabe' },
  { value: 'event', label: 'Termin', accessibilityLabel: 'Termin' },
];

/** Web: `data-kindswitch` on the switch (tests). */
const MARK = (Platform.OS === 'web' ? { dataSet: { kindswitch: '1' } } : {}) as object;

export interface ItemKindSwitchProps {
  theme: Theme;
  value: KindChoice;
  onChange: (choice: KindChoice) => void;
  /** Without the key in the tooltip (touch: no keyboard at hand). */
  touch?: boolean;
  /**
   * The track's height with a mouse instead of the small size's 28 (r14-gf8 Nachbesserung, R14-GF8-G2: the details' head holds it
   * at 32 like its bin and X and every switch of the details below it); at the touch the 38-px track in its 44-px cells stays.
   */
  height?: number;
}

export function ItemKindSwitch({ theme, value, onChange, touch = false, height }: ItemKindSwitchProps) {
  const title = touch ? undefined : KIND_SWITCH_TITLE;
  const ref = useCallback((node: View | null) => setWebTitle(node, title), [title]);
  return (
    // a group of two pressed-state buttons (Segmented: role button, aria-pressed) named for what it chooses
    <View ref={ref} style={styles.wrap} role="group" aria-label="Aufgabe oder Termin" {...MARK}>
      {/* r13-g10 (R13-G8-B2): at the touch the 44-px cells hold a 38-px track – in the 48-px head it stands free like the bin and
          the X beside it (before, the track filled the head to 1.5 px) */}
      <Segmented theme={theme} size="s" height={touch ? undefined : height} start inset={touch ? 3 : 0} value={value} options={OPTIONS} onChange={(v) => v !== value && onChange(v)} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'flex-start' },
});
