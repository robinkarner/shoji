// The line of a short note below a card's title (r13-g32, Auftrag runde13-gestaltung Paket G32, G32-E2; Robin N098 V433 „vl sogar
// in felder einblenbar machen“): with „Kurznotizen im Kasterl“ on, a board or phone card with a note shows exactly one line of it –
// the start of the note (core/layout/cardNote cardNoteText) in ink2, in the meta line's size and line height, cut with „…“. Its box
// has the fixed height the layout adds (cardNoteLineHeight: the meta line's margin and height), so the text never moves a card.
// The line reads its text from the store by the item's id – a string of its own: writing in a note renders this line and no card
// (the card subscribes only to whether there is a note, G31-E4). Hidden from assistive tech: the card's name says „, mit
// Kurznotiz“. Web: `data-cardnote` carries the item's id. Render probe „CardNoteLine“ (the counter case of the switch and of writing).

import { Platform, StyleSheet, View } from 'react-native';

import { seriesNoteOf, shownNote } from '@/core/domain/shortNote';
import type { Id } from '@/core/domain/types';
import { cardNoteText } from '@/core/layout/cardNote';
import { DENSITY, type Density } from '@/core/layout/density';
import { useRenderProbe } from '@/dev/renderProbe';
import { Text } from '@/ui/common/AppText';
import { useAppStore } from '@/ui/state/appStore';
import { FONT, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

export interface CardNoteLineProps {
  itemId: Id;
  theme: Theme;
  density: Density;
}

export function CardNoteLine({ itemId, theme, density }: CardNoteLineProps) {
  useRenderProbe('CardNoteLine');
  const m = DENSITY[density];
  // a primitive: only a change of the shown text renders the line (r13-g24: its own note, else its series', G24-E1)
  const text = useAppStore((s) => {
    const item = s.items[itemId];
    return item ? cardNoteText(shownNote(item, seriesNoteOf(s.recurrences, item.recurrenceId))) : '';
  });
  return (
    <View aria-hidden style={[styles.box, { marginTop: m.metaMarginTop, height: m.metaLineHeight }]} {...(Platform.OS === 'web' ? { dataSet: { cardnote: itemId } } : {})}>
      <Text numberOfLines={1} ellipsizeMode="tail" selectable={false} style={[styles.text, { fontFamily: FONT.ui, lineHeight: m.metaLineHeight, color: theme.c.ink2 }]}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden', minWidth: 0 },
  text: { fontSize: TYPE.chip },
});
