// The signs at the end of a calendar block's title or time line (moved out of DayColumn.tsx with r13-kd7, which keeps it from
// growing – Auftrag runde13-los-m „Für alle Pakete“ 10): the label's symbol (r13-u11), a short note's sign (r13-g31), `Repeat` of a
// series' week item, the paperclip (r13-w5); r13-kd3: `named` – the label with its name (after the time, KV-14). r13-kd7 (KV-09,
// KD7 requirement 5): the estimate „~1 h“ first (DurationSign) – only where compactItemSize found room for it (durationSignFits).
// r14-zz (KE14): beside a time the block hands only the signs that fit whole (core/layout/secondLine blockLine).

import { Repeat } from 'lucide-react-native';
import { Platform, StyleSheet, View } from 'react-native';

import type { Id, Label } from '@/core/domain/types';
import { DOC_CLIP_SIZE, DocClip } from '@/ui/common/DocClip';
import { DurationSign } from '@/ui/common/DurationSign';
import { LabelTag } from '@/ui/common/LabelTag';
import { NoteSign } from '@/ui/common/NoteSign';
import { TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

/** The gap between the parts of a block's line: the time, each sign (core/layout/secondLine blockLine reckons with it). */
export const BLOCK_LINE_GAP = 4;

export function BlockSigns({ itemId, theme, docs, repeat, label, named = false, note, duration, lineHeight }: { itemId: Id; theme: Theme; docs: boolean; repeat: boolean; label?: Label; named?: boolean; note: boolean; duration?: string; lineHeight: number }) {
  return (
    <View style={[styles.blockSigns, named ? styles.blockSignsNamed : null, { height: lineHeight }]}>
      {duration ? <DurationSign text={duration} theme={theme} lineHeight={lineHeight} /> : null}
      {label ? <LabelTag label={label} theme={theme} lineHeight={lineHeight} named={named} fontSize={named ? TYPE.eyebrow : undefined} /> : null}
      {note ? <NoteSign itemId={itemId} theme={theme} lineHeight={lineHeight} /> : null}
      {repeat ? (
        <View aria-hidden {...(Platform.OS === 'web' ? { dataSet: { blockrepeat: '' } } : null)}>
          <Repeat size={DOC_CLIP_SIZE} color={theme.c.ink2} strokeWidth={2} />
        </View>
      ) : null}
      {docs ? <DocClip itemId={itemId} theme={theme} lineHeight={lineHeight} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // r13-w5: Repeat and paperclip side by side (each DOC_CLIP_SIZE + 4, compactBlock's clipReserve)
  blockSigns: { flexDirection: 'row', alignItems: 'center', gap: BLOCK_LINE_GAP, flexShrink: 0 },
  // r13-kd3: with the label's name the signs may give way (the name first, down to its symbol – LabelTag)
  blockSignsNamed: { flexShrink: 1, minWidth: 0 },
});
