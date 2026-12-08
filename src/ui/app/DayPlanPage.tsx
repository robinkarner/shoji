// The day plan's page in 1.0 (r13-gk3; Robin N187 „eine neue Page quasi, die leer ist, wo einfach, wenn man die öffnet, steht, this
// will be implemented in the future version … das soll dann diese Tagesansicht sein, dieser Tagesfokus, ähnlich zu Structured“;
// SPEZ N187 §5, R5-E1): on the table tone, centred a little above the middle – a quiet sketch of a day (a timeline with four blocks
// in the categories' soft fills, no text, the now line with its dot and „frei · 1 h 15“; hidden from screen readers), the badge
// „Kommt in einer späteren Version“, the heading (not on the phone: the switcher names the view) and one sentence of what the view
// will do. No button; its menu „Ansicht“ is disabled; undo works app-wide. Robin's English placeholder comes German (CLAUDE.md §9).
// r14-ph (ME20): the frame (page, badge, heading, sentence, the sketch's card and rail) is the one PlaceholderPage the photos page
// uses too; only the day's sketch and the sentence stay here – the page is pixel for pixel as before.

import { StyleSheet, View } from 'react-native';

import type { CategoryColorKey } from '@/core/domain/types';
import { PlaceholderPage, SKETCH_RAIL_W, SKETCH_TIME_W, SketchCard } from '@/ui/app/PlaceholderPage';
import { Text } from '@/ui/common/AppText';
import { categorySoft, FONT, RADIUS } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

export { PLACEHOLDER_BADGE as DAYPLAN_BADGE } from '@/ui/app/PlaceholderPage';
/** The page's sentence (SPEZ §5, wörtlich). */
export const DAYPLAN_TEXT = 'Hier planst du bald deinen Tag Stunde für Stunde: Termine, Aufgaben und Routinen auf einer Zeitleiste – mit den Lücken dazwischen und dem, was gerade dran ist.';

/** The sketch's four blocks (SPEZ §5): time, the category's colour key, width in % of the block column. */
const SKETCH_BLOCKS: readonly { time: string; category: CategoryColorKey; width: `${number}%` }[] = [
  { time: '07:00', category: 'green', width: '46%' },
  { time: '09:30', category: 'blue', width: '78%' },
  { time: '13:00', category: 'violet', width: '64%' },
  { time: '18:30', category: 'green', width: '38%' },
];
/** The now line stands between the second and the third block. */
const NOW_AFTER = 1;

/** The page (web mark `data-dayplan`, set by PlaceholderPage). */
export function DayPlanPage({ compact }: { compact: boolean }) {
  const theme = useTheme();
  return <PlaceholderPage view="dayplan" text={DAYPLAN_TEXT} sketch={<DaySketch theme={theme} />} compact={compact} />;
}

/**
 * A day as a picture in the sketch's card (SketchCard: 360 wide, lane, laneEdge, RADIUS.surface 6, padding 18 20 18 16, the rail): columns
 * 44 (the times, centred) · 14 (the rail) · the rest (the blocks), rows 26 with 8 between them; after the second block the now line
 * (2 px `now`, its dot 8 on the rail) and „frei · 1 h 15“. No words but the times.
 */
function DaySketch({ theme }: { theme: Theme }) {
  const mono = { fontFamily: FONT.mono, color: theme.c.muted };
  return (
    <SketchCard theme={theme}>
      {SKETCH_BLOCKS.map((b, i) => (
        <View key={b.time}>
          <View style={[styles.sketchRow, i > 0 ? { marginTop: i === NOW_AFTER + 1 ? AFTER_FREE : GAP } : null]}>
            <Text style={[styles.sketchTime, mono]}>{b.time}</Text>
            <View style={styles.sketchBlocks}>
              <View style={[styles.sketchBlock, { width: b.width, backgroundColor: categorySoft(b.category, theme.name), borderLeftColor: theme.cat(b.category) }]} />
            </View>
          </View>
          {i === NOW_AFTER ? (
            <>
              <View style={styles.nowRow}>
                <View style={[styles.nowDot, { backgroundColor: theme.c.now }]} />
                <View style={[styles.nowLine, { backgroundColor: theme.c.now }]} />
              </View>
              <Text style={[styles.sketchFree, mono]}>frei · 1 h 15</Text>
            </>
          ) : null}
        </View>
      ))}
    </SketchCard>
  );
}

const TIME_W = SKETCH_TIME_W;
const RAIL_W = SKETCH_RAIL_W;
const GAP = 8;
const ROW_H = 26;
/** The now line 5 px under the second block, „frei“ 4 px under it, the third block 7 px under that (the mock-up's rhythm). */
const NOW_GAP = 5;
const FREE_GAP = 4;
const AFTER_FREE = 7;
const DOT = 8;

const styles = StyleSheet.create({
  sketchRow: { flexDirection: 'row', alignItems: 'center', height: ROW_H },
  sketchTime: { width: TIME_W, fontSize: 11, lineHeight: 16, textAlign: 'center' },
  sketchBlocks: { flex: 1, marginLeft: RAIL_W },
  // a calendar block in small: the block's corner (it never follows the surfaces)
  sketchBlock: { height: ROW_H, borderRadius: RADIUS.block, borderLeftWidth: 3 },
  nowRow: { flexDirection: 'row', alignItems: 'center', height: DOT, marginTop: NOW_GAP, paddingLeft: TIME_W + (RAIL_W - DOT) / 2 },
  nowDot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
  // the line starts where the blocks start
  nowLine: { flex: 1, height: 2, marginLeft: (RAIL_W - DOT) / 2 },
  sketchFree: { marginTop: FREE_GAP, marginLeft: TIME_W + RAIL_W + 4, fontSize: 11, lineHeight: 16 },
});
