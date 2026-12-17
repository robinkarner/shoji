// The timeline of the day plan (r14-tp3, Auftrag runde14-1.1-tagesplan Paket TP3 requirements 1, 5, 6 and 7; TP-E13): the rows of
// TP1 (core/dayplan/timeline timelineRows) – the time on the left in mono, the rail with its marks, the row on the right:
//  - a range: its name larger, „bis 12:00“ (not on the phone), its load on the right (rangeText, the calendar's numbers), below a
//    3-px stroke (ink2, too full `bad`);
//  - an element with a clock time: a capsule at the rail in its column's colour, start and end on the left, 1 px a minute between 60
//    (phone 58) and 140 px (core/dayplan/dayRows capsuleHeight); a routine's capsule square-cornered, its repeat sign under the time;
//  - an element of a range without a clock time: a dot at the rail;
//  - free time: a quiet row without a frame and a dashed rail, „frei · 2 h“ (gapText);
//  - the now line: 2 px in `now` with its time on the left, in the free time where it falls – the time in `ink` (the now colour as
//    text reaches 3.5:1 in Lite; its line and dot are no text); a running element carries it across its capsule up to its card,
//    its time on the left at the line's height (Nachbesserung, R14-TP3-G3: RunNow, core runLabels).
// Nachbesserung r14-tp3: the card of a row with a clock time stands as high as its capsule, the start time on its title's line
// (R14-TP3-G1); a past free span keeps only the rail's step (R14-TP3-G2, core gapHeight).
// The past (a row before now, a past day) at 60 % without lowering its text below 4.5:1 (dayLook.ts). Each row subscribes to its own
// row of the day's source (daySource.ts): a check renders that row, a tick of the clock only the row with the now line and the
// running one. Taken from the prototype's RowView, RailLine, RangeRow, GapRow, NowRow, NowLine and TimedRow (Zweig
// varianten/tagesplan, 5399ce25, DayPlanA2.tsx); corrected: narrow subscriptions instead of one for the whole day, corners from the
// RADIUS roles, type from TYPE, every text in ink or ink2 (muted never for text), the now time in ink, the free time's own text rule
// (core gapText) and its text below the now line instead of under it, the drop targets left to TP6a.

import { Repeat } from 'lucide-react-native';
import { memo } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { clockEndOf } from '@/core/dayplan/dayEntry';
import { CAPSULE_INSET_PX, capsuleHeight, gapHeight, NOW_LINE_PX, runLabels, START_LINE_PX, timeTop } from '@/core/dayplan/dayRows';
import { gapText, rangeText } from '@/core/dayplan/dayText';
import type { DayRow, GapRow as GapRowData, ItemRow as ItemRowData } from '@/core/dayplan/timeline';
import { hhmmOf } from '@/core/domain/isoWeek';
import type { Id } from '@/core/domain/types';
import { DENSITY, type Density } from '@/core/layout/density';
import { useRenderProbe } from '@/dev/renderProbe';
import { Text } from '@/ui/common/AppText';
import { useAppStore } from '@/ui/state/appStore';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { DayCard } from './DayCard';
import { PAST_KEEP, pastTheme, RAIL_W, TIME_W, TIME_W_PHONE } from './dayLook';
import { useDayRow, useDayRowKeys } from './daySource';

/** What every row is drawn with (stable props: a row renders only for its own row). */
export interface RowLook {
  theme: Theme;
  density: Density;
  touch: boolean;
  /** The phone's layout (no „bis …“, the capsule's least 58 px, the narrower time). */
  compact: boolean;
  onSelect: (id: Id) => void;
}

const web = (data: Record<string, string>) => (Platform.OS === 'web' ? ({ dataSet: data } as object) : {});
/** A heading below the day's title (its level 1): the ranges and the list without a clock time (ShortcutsDialog's way). */
export const SUBHEAD = { accessibilityRole: 'header' as const, ...(Platform.OS === 'web' ? { 'aria-level': 2 } : {}) };
const RAIL_MARK = web({ dayrail: '1' });
/** The height of the now line's row, and of its mark inside a row. */
const NOW_H = NOW_LINE_PX;
/** The time column's gap to the rail, the card's gap to the rail (px). */
const TIME_PAD = 8;
const CARD_GAP = 6;
/** The repeat sign under the times: its gap and height (px). */
const REPEAT_GAP = 4;
const REPEAT_H = 16;

/** The timeline: one row per key of the day's source. */
export const DayRail = memo(function DayRail(look: RowLook) {
  useRenderProbe('DayRail');
  const keys = useDayRowKeys();
  if (!keys) return null;
  return (
    <View style={[styles.rail, styles.pass]} {...RAIL_MARK}>
      {keys.split('\n').map((k) => (
        <DayRowView key={k} rowKey={k} {...look} />
      ))}
    </View>
  );
});

const DayRowView = memo(function DayRowView({ rowKey, ...look }: RowLook & { rowKey: string }) {
  useRenderProbe('DayRowView');
  const row = useDayRow(rowKey);
  if (!row) return null;
  return <RowOf row={row} look={look} />;
});

function RowOf({ row, look }: { row: DayRow; look: RowLook }) {
  if (row.kind === 'range') return <RangeRow row={row} look={look} />;
  if (row.kind === 'gap') return <GapRow row={row} look={look} />;
  if (row.kind === 'now') return <NowRow at={row.at} look={look} />;
  return <ItemRow row={row} look={look} />;
}

function RailLine({ theme, dashed, faded }: { theme: Theme; dashed?: boolean; faded?: boolean }) {
  return <View style={[styles.railLine, dashed ? [styles.railDashed, { borderColor: theme.c.borderStrong }] : { backgroundColor: theme.c.border }, faded ? styles.faded : null]} />;
}

function RangeRow({ row, look }: { row: Extract<DayRow, { kind: 'range' }>; look: RowLook }) {
  const { theme, compact } = look;
  const { load, range } = row;
  const over = load.overMin > 0;
  const text = rangeText(load);
  const spoken = [range.name, `${range.from} bis ${range.to}`, rangeText(load, true)].filter(Boolean).join(', ');
  return (
    <View style={[styles.row, styles.quiet]} {...web({ dayrow: 'range', range: range.id })}>
      <View style={[styles.timeCol, { width: compact ? TIME_W_PHONE : TIME_W }, styles.rangeTimeCol]}>
        <Text style={[styles.time, { color: theme.c.ink, fontFamily: FONT.monoSemibold }]}>{range.from}</Text>
      </View>
      <View style={styles.railCol}>
        <RailLine theme={theme} />
        <View style={[styles.rangeMark, { backgroundColor: theme.c.ground, borderColor: theme.c.ink }]} />
      </View>
      <View style={styles.rangeBand} accessible {...SUBHEAD} accessibilityLabel={spoken}>
        {/* the name whole (no „…“): where name and load do not fit beside each other the load goes below, on the right */}
        <View style={styles.rangeTop}>
          <Text style={[styles.rangeName, { color: theme.c.ink, fontFamily: FONT.uiSemibold }]}>{range.name}</Text>
          {compact ? null : <Text style={[styles.rangeSpan, { color: theme.c.ink2, fontFamily: FONT.mono }]}>bis {range.to}</Text>}
          {text ? (
            <Text style={[styles.rangeLoad, { color: over ? theme.c.bad : theme.c.ink2, fontFamily: over ? FONT.uiSemibold : FONT.ui }]} {...web({ rangeload: over ? 'over' : 'ok' })}>
              {text}
            </Text>
          ) : null}
        </View>
        <View style={[styles.loadTrack, { backgroundColor: theme.c.border }]}>
          <View style={[styles.loadFill, { width: `${Math.round(Math.min(1, load.fill) * 100)}%`, backgroundColor: over ? theme.c.bad : theme.c.ink2 }]} />
        </View>
      </View>
    </View>
  );
}

function GapRow({ row, look }: { row: GapRowData; look: RowLook }) {
  const { theme, compact } = look;
  // R14-TP3-G2: a past span (no text) only the rail's step, never an empty band (core/dayplan/dayRows gapHeight)
  const h = gapHeight(row.from, row.to, row.past);
  const text = gapText(row);
  const timeW = compact ? TIME_W_PHONE : TIME_W;
  const label = (
    <View style={[styles.gap, { minHeight: row.now === undefined ? h : Math.max(26, h * (1 - share(row))) }]}>
      {text ? <Text style={[styles.gapText, { color: theme.c.ink2, fontFamily: FONT.ui }]}>{text}</Text> : null}
    </View>
  );
  const rail = <RailLine theme={theme} dashed faded={row.past} />;
  if (row.now === undefined) {
    return (
      <View style={[styles.row, styles.quiet, { minHeight: h }]} {...web({ dayrow: 'gap', ...(row.past ? { past: '1' } : {}) })}>
        <View style={[styles.timeCol, { width: timeW }, row.past ? styles.pastGapTime : null]}>{row.labelled ? <Text style={[styles.gapTime, { color: theme.c.ink2, fontFamily: FONT.mono }]}>{hhmmOf(row.from)}</Text> : null}</View>
        <View style={styles.railCol}>{rail}</View>
        {label}
      </View>
    );
  }
  // the now line splits the span: the time before it is gone, the text speaks of what is left after it
  const before = Math.max(4, Math.round((h - NOW_H) * share(row)));
  return (
    <View style={[styles.gapNowRow, styles.quiet]} {...web({ dayrow: 'gap', now: String(row.now) })}>
      <View style={[styles.row, { height: before }]}>
        <View style={{ width: timeW }} />
        <View style={styles.railCol}>
          <RailLine theme={theme} dashed faded />
        </View>
      </View>
      <NowLine at={row.now} theme={theme} timeW={timeW} />
      <View style={styles.row}>
        <View style={{ width: timeW }} />
        <View style={styles.railCol}>{rail}</View>
        {label}
      </View>
    </View>
  );
}

const share = (row: Pick<GapRowData, 'from' | 'to' | 'now'>) => (row.now === undefined ? 0 : (row.now - row.from) / Math.max(1, row.to - row.from));

function NowRow({ at, look }: { at: number; look: RowLook }) {
  return (
    <View style={styles.quiet} {...web({ dayrow: 'now' })}>
      <NowLine at={at} theme={look.theme} timeW={look.compact ? TIME_W_PHONE : TIME_W} />
    </View>
  );
}

/** The now line: its time on the left (ink, mono), a dot on the rail and the 2-px stroke in `now` across the row. */
function NowLine({ at, theme, timeW }: { at: number; theme: Theme; timeW: number }) {
  return (
    <View style={styles.nowLine} accessibilityLabel={`Jetzt ${hhmmOf(at)}`} {...web({ daynow: hhmmOf(at) })}>
      <Text style={[styles.nowTime, { width: timeW, color: theme.c.ink, fontFamily: FONT.monoSemibold }]}>{hhmmOf(at)}</Text>
      <View style={styles.nowRail}>
        <View style={[styles.nowDot, { backgroundColor: theme.c.now }]} />
      </View>
      <View style={[styles.nowRule, { backgroundColor: theme.c.now }]} />
    </View>
  );
}

function ItemRow({ row, look }: { row: ItemRowData; look: RowLook }) {
  const { theme, compact } = look;
  const entry = row.entry;
  const colorKey = useAppStore((s) => s.columns.find((c) => c.id === entry.columnId)?.colorKey ?? 'blue');
  const timed = row.start !== undefined && row.end !== undefined;
  const routine = !!entry.routine || !!entry.item?.recurrenceId;
  const run = row.run;
  const past = row.past && !run;
  const cat = theme.cat(colorKey);
  const soft = theme.catSoft(colorKey);
  const minHeight = timed ? capsuleHeight(row.start!, row.end!, compact) : undefined;
  const timeW = compact ? TIME_W_PHONE : TIME_W;
  // R14-TP3-G1: the start time on the line of the card's title (the card stands as high as its capsule)
  const startTop = timeTop(DENSITY[look.density].cardPaddingVertical);
  // R14-TP3-G3: a running element's now time on the left at the line's height; start, end and the repeat sign give way where it
  // would touch them
  const labels = run && minHeight ? runLabels(run.share, minHeight, startTop) : undefined;
  const repeatTop = startTop + START_LINE_PX + REPEAT_GAP;
  const repeatGone = !!labels && labels.nowTop < repeatTop + REPEAT_H && labels.nowTop + NOW_LINE_PX > repeatTop;
  const mark = web({ dayrow: 'item', rowfor: entry.id, ...(past ? { past: '1' } : {}), ...(run ? { run: String(Math.round(run.share * 100)) } : {}) });
  return (
    <View style={[styles.row, styles.pass, minHeight ? { minHeight } : null]} {...mark}>
      <View style={[styles.timeCol, styles.quiet, { width: timeW }, timed ? { paddingTop: startTop } : null]}>
        {timed ? (
          <>
            <Text style={[styles.time, { color: past ? theme.c.ink2 : theme.c.ink, fontFamily: FONT.monoSemibold }, labels && !labels.start ? styles.gone : null]}>{hhmmOf(row.start!)}</Text>
            <Text style={[styles.timeEnd, { color: theme.c.ink2, fontFamily: FONT.mono }, labels ? [styles.timeEndRun, { right: TIME_PAD }] : null, labels && !labels.end ? styles.gone : null]}>{hhmmOf(row.end!)}</Text>
          </>
        ) : null}
        {routine ? (
          <View style={[styles.repeat, repeatGone ? styles.gone : null]} {...web({ dayroutine: '1' })}>
            <Repeat size={12} color={theme.c.ink2} strokeWidth={2} />
          </View>
        ) : null}
      </View>
      <View style={[styles.railCol, styles.quiet]}>
        <RailLine theme={theme} faded={past} />
        {timed ? (
          <View style={[styles.capsuleBox, past ? styles.faded : null]}>
            <View style={[styles.capsule, routine ? styles.capsuleRoutine : null, { borderColor: cat, backgroundColor: entry.done || run ? cat : soft }]} {...web({ capsule: routine ? 'routine' : 'plain' })}>
              {run ? <View style={[styles.capsuleRest, { height: `${Math.round((1 - run.share) * 100)}%`, backgroundColor: soft }]} /> : null}
            </View>
          </View>
        ) : (
          <View style={[styles.dot, routine ? styles.dotRoutine : null, { borderColor: cat, backgroundColor: entry.done ? cat : theme.c.ground }, past ? styles.faded : null]} {...web({ daydot: routine ? 'routine' : 'plain' })} />
        )}
      </View>
      {run ? <RunNow share={run.share} at={clockEndOf(row.end!) - run.left} theme={theme} timeW={timeW} /> : null}
      <View style={[styles.cardCol, styles.pass, timed ? styles.cardColTimed : null]}>
        <DayCard entry={entry} theme={past ? pastTheme(theme) : theme} density={look.density} touch={look.touch} onSelect={look.onSelect} fill={timed} />
      </View>
    </View>
  );
}

/**
 * R14-TP3-G3 (TP-E13 „Jetzt-Linie: 2 px now mit Uhrzeit links“): the now line of a running element – its time on the left in mono at
 * the line's height (as the now line's in the free time), a dot on the capsule and the 2-px stroke in `now` up to the card's edge.
 * Over the capsule's span (CAPSULE_INSET_PX from the row's ends), so the line stays on the capsule's share however tall the row grows.
 */
function RunNow({ share, at, theme, timeW }: { share: number; at: number; theme: Theme; timeW: number }) {
  return (
    <View style={[styles.runSpan, { width: timeW + RAIL_W + CARD_GAP }]}>
      <View style={[styles.runLine, { top: `${Math.round(share * 1000) / 10}%` }]} accessibilityLabel={`Jetzt ${hhmmOf(at)}`} {...web({ daynow: hhmmOf(at), runtick: '1' })}>
        <Text style={[styles.nowTime, { width: timeW, color: theme.c.ink, fontFamily: FONT.monoSemibold }]}>{hhmmOf(at)}</Text>
        <View style={styles.nowRail}>
          <View style={[styles.nowDot, { backgroundColor: theme.c.now }]} />
        </View>
        <View style={[styles.runRule, { backgroundColor: theme.c.now }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  rail: { paddingTop: 2 },
  row: { flexDirection: 'row', alignItems: 'stretch' },
  // touches: only the cards take them – the rows pass them through, time, rail, ranges and free time take none
  pass: { pointerEvents: 'box-none' },
  quiet: { pointerEvents: 'none' },
  faded: { opacity: PAST_KEEP },
  timeCol: { paddingRight: TIME_PAD, paddingTop: 8, alignItems: 'flex-end' },
  // R14-TP3-G2: a past span's time (rare: a span that starts inside its range) in its 20-px row
  pastGapTime: { paddingTop: 0 },
  // R14-TP3-G3: in a running row the end stands at the capsule's end; a label the now time would touch gives way (its place stays)
  timeEndRun: { position: 'absolute', bottom: CAPSULE_INSET_PX },
  gone: { opacity: 0 },
  // the range's time on the line of its name (band 10 + padding 6, the name's line 24 against the time's 18)
  rangeTimeCol: { paddingTop: 19 },
  time: { fontSize: TYPE.chip, lineHeight: LINE.chip, fontVariant: ['tabular-nums'] },
  timeEnd: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, fontVariant: ['tabular-nums'] },
  repeat: { marginTop: REPEAT_GAP, height: REPEAT_H, justifyContent: 'center' },
  railCol: { width: RAIL_W, alignItems: 'center' },
  railLine: { position: 'absolute', top: 0, bottom: 0, left: RAIL_W / 2 - 1, width: 2 },
  railDashed: { width: 0, borderLeftWidth: 2, borderStyle: 'dashed' },
  // the range's mark: a ring on the line, in the middle of its name's line (10 + 6 + 12 − 7)
  rangeMark: { width: 14, height: 14, borderRadius: 7, borderWidth: 2.5, marginTop: 21 },
  rangeBand: { flex: 1, minWidth: 0, marginLeft: 6, marginTop: 10, marginBottom: 6, paddingHorizontal: 8, paddingVertical: 6 },
  rangeTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 10, rowGap: 2 },
  rangeName: { fontSize: TYPE.h3, lineHeight: LINE.h3, flexShrink: 1 },
  rangeSpan: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, fontVariant: ['tabular-nums'] },
  rangeLoad: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, marginLeft: 'auto', textAlign: 'right' },
  loadTrack: { height: 3, marginTop: 6, borderRadius: RADIUS.part, overflow: 'hidden' },
  loadFill: { height: 3, borderRadius: RADIUS.part },
  gap: { flex: 1, minWidth: 0, marginLeft: 6, paddingHorizontal: 8, justifyContent: 'center' },
  gapText: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  gapTime: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, paddingTop: 2, fontVariant: ['tabular-nums'] },
  gapNowRow: {},
  nowLine: { flexDirection: 'row', alignItems: 'center', height: NOW_H },
  nowTime: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, paddingRight: TIME_PAD, textAlign: 'right', fontVariant: ['tabular-nums'] },
  nowRail: { width: RAIL_W, alignItems: 'center' },
  nowDot: { width: 10, height: 10, borderRadius: 5 },
  nowRule: { flex: 1, height: 2, marginLeft: -RAIL_W / 2 + 5 },
  // the capsule: 12 px wide, round (a routine's square-cornered: RADIUS.part), CAPSULE_INSET_PX from its row's ends
  capsuleBox: { flex: 1, width: RAIL_W, marginVertical: CAPSULE_INSET_PX, alignItems: 'center' },
  capsule: { flex: 1, width: 12, borderRadius: RADIUS.block, borderWidth: 1.5, overflow: 'hidden' },
  capsuleRoutine: { borderRadius: RADIUS.part },
  capsuleRest: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  // R14-TP3-G3: the running row's now line over the capsule's span, from the time column to the card's edge
  runSpan: { position: 'absolute', left: 0, top: CAPSULE_INSET_PX, bottom: CAPSULE_INSET_PX, pointerEvents: 'none' },
  runLine: { position: 'absolute', left: 0, right: 0, height: NOW_LINE_PX, marginTop: -NOW_LINE_PX / 2, flexDirection: 'row', alignItems: 'center' },
  runRule: { flex: 1, height: 2, marginLeft: -RAIL_W / 2 + 5 },
  // without a clock time: a dot in the middle of the card's first line (a routine's square-cornered)
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 2, marginTop: 18 },
  dotRoutine: { borderRadius: RADIUS.part },
  cardCol: { flex: 1, minWidth: 0, paddingVertical: 4, paddingLeft: CARD_GAP },
  // R14-TP3-G1: the card of a row with a clock time as high as its capsule (both CAPSULE_INSET_PX from the row's ends)
  cardColTimed: { paddingVertical: CAPSULE_INSET_PX },
});
