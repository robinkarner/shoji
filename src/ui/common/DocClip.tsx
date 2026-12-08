// The paperclip of an item with documents (r12c/p16b1, Auftrag runde12-los-c Paket 16b Anf. 2; Konzept §15 „Kasterl mit Dokumenten
// zeigen eine kleine Büroklammer mit Zahl“): a 12-px paperclip in ink2 with the number – in the meta line of the board card and
// the phone card, at the end of the tray chip; the calendar block shows the symbol alone (`count` undefined). Purely a view: the
// host selects the number (docCountByItem, a primitive) and passes it. Web: the tooltip names the documents, read from the store
// only when the pointer enters (no subscription to titles or links – a rename never renders a card).

import { Paperclip } from 'lucide-react-native';
import { useEffect, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { attachedLabel } from '@/core/domain/documents';
import type { Id } from '@/core/domain/types';
import { Text } from '@/ui/common/AppText';
import { useAppStore } from '@/ui/state/appStore';
import { FONT, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

/** Size of the symbol (Anf. 2: 12 px). */
export const DOC_CLIP_SIZE = 12;

/** Between the symbol and its number. */
const COUNT_GAP = 2;
/** Inter's tabular digits are a little wider than its proportional ones (0.62 em). */
const TABULAR_DIGIT_EM = 0.63;

/** The width of the paperclip with its number in a meta line (r14-zz, core/layout/secondLine). */
export function docClipWidth(count: number): number {
  return DOC_CLIP_SIZE + COUNT_GAP + String(count).length * TABULAR_DIGIT_EM * TYPE.chip;
}

/** The titles of the item's documents in their order (for the tooltip; read at hover, never subscribed). */
export function attachedTitles(itemId: Id): string[] {
  const s = useAppStore.getState();
  return (s.docLinks.get(itemId) ?? []).map((l) => s.docIndex.get(l.documentId)?.title ?? '').filter(Boolean);
}

export interface DocClipProps {
  itemId: Id;
  theme: Theme;
  /** The number beside the symbol; undefined = the symbol alone (calendar block). */
  count?: number;
  /** Line height of the host's line (the meta line, the chip's text). */
  lineHeight: number;
}

export function DocClip({ itemId, theme, count, lineHeight }: DocClipProps) {
  const ref = useRef<View>(null);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = ref.current as unknown as HTMLElement | null;
    if (!el) return;
    const enter = () => {
      el.title = attachedLabel(attachedTitles(itemId));
    };
    el.addEventListener('pointerenter', enter);
    return () => el.removeEventListener('pointerenter', enter);
  }, [itemId]);
  return (
    <View ref={ref} style={[styles.clip, { height: lineHeight }]} {...(Platform.OS === 'web' ? { dataSet: { docclip: count ?? '' } } : {})}>
      <Paperclip size={DOC_CLIP_SIZE} color={theme.c.ink2} strokeWidth={2} />
      {count !== undefined ? <Text style={[styles.count, { color: theme.c.ink2, fontFamily: FONT.ui, lineHeight }]}>{count}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { flexDirection: 'row', alignItems: 'center', gap: COUNT_GAP, flexShrink: 0 },
  count: { fontSize: TYPE.chip, fontVariant: ['tabular-nums'] },
});
