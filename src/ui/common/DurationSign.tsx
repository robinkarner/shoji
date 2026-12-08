// The estimate „~1 h“ at an item (r13-kd7, Auftrag runde13-los-m Paket KD7 requirement 5; KV-09, V141 „im Board gleich“): small,
// in the time's mono face and tone – the tilde tells the estimate from a fixed time („09:00–10:00“). One view for the calendar's
// block (BlockSigns, where compactItemSize found room: durationSignFits), the tray chip, and the board's and the phone's meta line
// (CardView). Hidden from assistive technology: the item's label says „Dauer etwa 1 h“ (duration.ts estimateSpoken).
// r14-zz (requirement 6): the spaces stand in the UI font – a narrow one between number and unit („~2 h“), a word's between hours and
// minutes („~1 h 30“); in mono every space was as wide as a digit (7 px, „~2  h“). The width reckons the same pieces.

import { Platform, StyleSheet } from 'react-native';

import { NARROW_SPACE } from '@/core/layout/textWidth';
import { Text } from '@/ui/common/AppText';
import { monoTextWidth, uiTextWidth } from '@/ui/common/measureText';
import { FONT, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

/** The gap before a sign in its row (the block's signs and clip row). */
const SIGN_GAP = 4;

/** The drawn pieces of an estimate: its words in mono, the spaces between them in the UI font. */
function pieces(text: string): { text: string; space: boolean }[] {
  return text.split(' ').flatMap((word, i, all) => {
    if (i === 0) return [{ text: word, space: false }];
    // after a number comes its unit; after the unit the minutes („1 h 30“)
    return [{ text: /\d$/.test(all[i - 1]) ? NARROW_SPACE : ' ', space: true }, { text: word, space: false }];
  });
}

/** The width of the estimate's text as it is drawn. */
export function estimateWidth(text: string): number {
  return pieces(text).reduce((w, p) => w + (p.space ? uiTextWidth(p.text, TYPE.eyebrow) : monoTextWidth(p.text, TYPE.eyebrow)), 0);
}

/** The room the estimate takes at a block's title end: its text and the gap before it (compactTextWidth `duration`). */
export function durationSignWidth(text: string): number {
  return text ? Math.ceil(estimateWidth(text)) + SIGN_GAP : 0;
}

/** `data-duration` on the web for tests. */
export function DurationSign({ text, theme, lineHeight }: { text: string; theme: Theme; lineHeight: number }) {
  return (
    <Text aria-hidden numberOfLines={1} {...(Platform.OS === 'web' ? { dataSet: { duration: text } } : null)} style={[styles.duration, { lineHeight, fontFamily: FONT.mono, color: theme.c.ink2 }]}>
      {pieces(text).map((p, i) =>
        p.space ? (
          <Text key={i} style={styles.space}>
            {p.text}
          </Text>
        ) : (
          p.text
        ),
      )}
    </Text>
  );
}

const styles = StyleSheet.create({
  duration: { fontSize: TYPE.eyebrow, flexShrink: 0, fontVariant: ['tabular-nums'] },
  // on the web the space's own line box would lift the line (two faces on one baseline, r13-gk1): it takes none
  space: { fontFamily: FONT.ui, ...(Platform.OS === 'web' ? ({ lineHeight: 0 } as object) : null) },
});
