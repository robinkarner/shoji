// „Heute ohne Uhrzeit“ (an anderen Tagen „Ohne Uhrzeit“) of the day plan (r14-tp3, Auftrag runde14-1.1-tagesplan Paket TP3
// requirement 2, TP-E5): a quiet surface on the day's ground with its count – the day's elements without a clock time and without a
// range, all-day appointments first, on today also the open tasks of an earlier day of this week („seit Di“). Empty: „Nichts ohne
// Uhrzeit.“ Each card subscribes to its own entry of the day's source (daySource.ts useLooseEntry).
// Taken from the prototype's LooseBox (Zweig varianten/tagesplan, 5399ce25, DayPlanA2.tsx); corrected: its corner RADIUS.surface (the
// prototype took RADIUS.slot, the corner of a board's compartments), the count and the hint in ink2 (muted is no text colour), the
// drop target left to TP6a.

import { Sunrise } from 'lucide-react-native';
import { memo } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import type { Id } from '@/core/domain/types';
import { useRenderProbe } from '@/dev/renderProbe';
import { Text } from '@/ui/common/AppText';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';

import { DayCard } from './DayCard';
import { pastTheme } from './dayLook';
import { useLooseEntry, useLooseKeys } from './daySource';
import { type RowLook, SUBHEAD } from './DayTimeline';

const web = (data: Record<string, string>) => (Platform.OS === 'web' ? ({ dataSet: data } as object) : {});

/** The list's head: „Heute ohne Uhrzeit“ on today, else „Ohne Uhrzeit“. */
export function looseTitle(today: boolean): string {
  return today ? 'Heute ohne Uhrzeit' : 'Ohne Uhrzeit';
}

/** The text of an empty list. */
export const LOOSE_EMPTY = 'Nichts ohne Uhrzeit.';

export const DayLoose = memo(function DayLoose({ today, past, ...look }: RowLook & { today: boolean; past: boolean }) {
  useRenderProbe('DayLoose');
  const keys = useLooseKeys();
  const ids = keys ? keys.split('\n') : [];
  const { theme } = look;
  const title = looseTitle(today);
  return (
    <View style={[styles.box, { backgroundColor: theme.c.lane, borderColor: theme.c.laneEdge }]} {...web({ dayloose: String(ids.length) })}>
      <View style={styles.head} accessible {...SUBHEAD} accessibilityLabel={`${title}, ${ids.length}`}>
        <Sunrise size={15} color={theme.c.ink2} strokeWidth={2} />
        <Text style={[styles.name, { color: theme.c.ink, fontFamily: FONT.uiSemibold }]}>{title}</Text>
        <Text style={[styles.count, { color: theme.c.ink2, fontFamily: FONT.mono }]} {...web({ loosecount: String(ids.length) })}>
          {ids.length}
        </Text>
      </View>
      {ids.length === 0 ? (
        <Text style={[styles.hint, { color: theme.c.ink2, fontFamily: FONT.ui }]}>{LOOSE_EMPTY}</Text>
      ) : (
        <View style={styles.cards}>
          {ids.map((id) => (
            <LooseCard key={id} id={id} past={past} {...look} />
          ))}
        </View>
      )}
    </View>
  );
});

const LooseCard = memo(function LooseCard({ id, past, theme, density, touch, onSelect }: RowLook & { id: Id; past: boolean }) {
  useRenderProbe('LooseCard');
  const entry = useLooseEntry(id);
  if (!entry) return null;
  return (
    <View style={styles.pass} {...web({ dayrow: 'loose', rowfor: id, ...(past ? { past: '1' } : {}) })}>
      <DayCard entry={entry} theme={past ? pastTheme(theme) : theme} density={density} touch={touch} onSelect={onSelect} />
    </View>
  );
});

// the box and its rows pass touches through to the cards (box-none); head and hint take none
const styles = StyleSheet.create({
  box: { borderWidth: 1, borderRadius: RADIUS.surface, padding: 12, gap: 8, pointerEvents: 'box-none' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 24, pointerEvents: 'none' },
  name: { fontSize: TYPE.control, lineHeight: LINE.control, flexShrink: 1 },
  count: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, fontVariant: ['tabular-nums'] },
  hint: { fontSize: TYPE.chip, lineHeight: LINE.chip, pointerEvents: 'none' },
  cards: { gap: 6, pointerEvents: 'box-none' },
  pass: { pointerEvents: 'box-none' },
});
