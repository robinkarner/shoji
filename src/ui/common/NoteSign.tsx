// The sign of a short note (r13-g31, Auftrag runde13-gestaltung Paket G31, G31-E1 to E3): Lucide `TextAlignStart` (in lucide 1.53
// the name behind the alias `AlignLeft`; not `StickyNote`, which means the pinboard's note) in DOC_CLIP_SIZE and ink2 – before the
// paperclip in the meta line of the board and phone card, among a calendar block's signs and in the tray chip. Purely a view: the
// host knows whether the item shows a note (a boolean, core/domain/shortNote hasShortNote) and passes nothing else. Web: the
// tooltip shows the start of the note (notePreview: up to 200 characters, „…“), read from the store only when the pointer enters
// – like the paperclip's titles (DocClip attachedTitles): no subscription to the text, so writing a note never renders a card.
// Hidden from assistive tech: the host's name says „, mit Kurznotiz“.

import { TextAlignStart } from 'lucide-react-native';
import { useEffect, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { notePreview, SERIES_NOTE_HINT } from '@/core/domain/shortNote';
import type { Id } from '@/core/domain/types';
import { DOC_CLIP_SIZE } from '@/ui/common/DocClip';
import { shownNoteNow } from '@/ui/state/seriesNotes';
import type { Theme } from '@/ui/theme/useTheme';

/**
 * The tooltip of an item's note sign: the start of the note it shows (read when the pointer enters, never subscribed); r13-g24
 * (G24-E1): a week item without its own shows its series' note, said first („Gilt für alle Wochen: …“) – a routine day of the
 * calendar as well (R13-G24-B1, shownNoteNow).
 */
export function noteHint(itemId: Id): string {
  const { note, series } = shownNoteNow(itemId);
  const preview = notePreview(note);
  return series ? `${SERIES_NOTE_HINT}: ${preview}` : preview;
}

export interface NoteSignProps {
  itemId: Id;
  theme: Theme;
  /** Line height of the host's line (the meta line, the chip's text, the block's line). */
  lineHeight: number;
}

export function NoteSign({ itemId, theme, lineHeight }: NoteSignProps) {
  const ref = useRef<View>(null);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = ref.current as unknown as HTMLElement | null;
    if (!el) return;
    const enter = () => {
      el.title = noteHint(itemId);
    };
    el.addEventListener('pointerenter', enter);
    return () => el.removeEventListener('pointerenter', enter);
  }, [itemId]);
  return (
    <View ref={ref} aria-hidden style={[styles.sign, { height: lineHeight }]} {...(Platform.OS === 'web' ? { dataSet: { notesign: itemId } } : {})}>
      <TextAlignStart size={DOC_CLIP_SIZE} color={theme.c.ink2} strokeWidth={2} />
    </View>
  );
}

const styles = StyleSheet.create({
  sign: { flexDirection: 'row', alignItems: 'center', flexShrink: 0 },
});
