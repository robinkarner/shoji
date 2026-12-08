// How full a time range is on a day (r13-kd7, Auftrag runde13-los-m Paket KD7 requirement 6; KV-09, KD-E8 A; Robin N112 „Ja,
// wahlweise, mit Füllstand (Empfehlung)“): a line of about 4 px in the section's bottom padding over its width, filled as far as
// the planned minutes reach (core/layout/rangeLoad), full above 100 %; the text „2 h 30 / 4 h“ in a line that is free already
// (KD7-E1: no section grows, „+ n weitere“ never comes sooner), above 100 % „+30 min“ in a strong neutral tone – never the accent
// (the accent is never a warning or a load colour). Neither is a target: every press goes through to the section. One view per
// section and data state, drawn with the day column's render – no work per frame. Nothing planned = nothing drawn.
// Assistive technology reads the line as a meter („Belegung Nachmittag“, its value „2 h 30 von 4 h geplant, 2 ohne Dauer“): the
// section's own label stays its range's name (a generic container's label is not read, and the name is what finds the section).

import { Platform, StyleSheet, View } from 'react-native';

import type { IsoDate } from '@/core/domain/types';
import { fittingParts, loadParts, loadSentence, loadShown, type RangeLoad } from '@/core/layout/rangeLoad';
import { Text } from '@/ui/common/AppText';
import { labelWidth } from '@/ui/common/measureText';
import { FONT, LINE, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { useCreateSpot } from './createFlow';

/** The line's height: it lies in the section's 4-px bottom padding, 1 px clear of the blocks (Gestaltungsdetail). */
export const LOAD_LINE_H = 3;

export interface SectionLoadProps {
  date: IsoDate;
  /** The range's name (the meter's label). */
  name: string;
  load: RangeLoad | undefined;
  /** The text has a free line below the blocks (sectionFreeHeight) – else only the line. */
  textRoom: boolean;
  /** The section's inner width (the text's room). */
  inner: number;
  /** The section's side and bottom padding: the line spans the inner width, the text stands right above it. */
  padX: number;
  padBottom: number;
  theme: Theme;
}

export function SectionLoad({ date, name, load, textRoom, inner, padX, padBottom, theme }: SectionLoadProps) {
  // r14-ak (R14-AK-G5): while a place of this day is chosen, the day's loads step back – pieces of line and text showed beside the
  // ring and the bar. Only these small views render for it, never the day
  const away = useCreateSpot((s) => s.spot?.date === date);
  if (!loadShown(load)) return null;
  const quiet = away ? styles.away : null;
  const over = load.overMin > 0;
  const parts = textRoom ? fittingParts(loadParts(load), inner, (t) => labelWidth(t, TYPE.eyebrow)) : null;
  const web = Platform.OS === 'web';
  return (
    <>
      <View
        role="progressbar"
        aria-label={`Belegung ${name}`}
        aria-valuemin={0}
        aria-valuemax={load.capacityMin}
        aria-valuenow={Math.min(load.plannedMin, load.capacityMin)}
        aria-valuetext={loadSentence(load, true)}
        {...(web ? { dataSet: { sectionload: `${load.plannedMin}/${load.capacityMin}` } } : null)}
        style={[styles.track, { left: padX, right: padX, backgroundColor: theme.c.border }, quiet]}
      >
        <View {...(web ? { dataSet: { loadfill: String(load.fill) } } : null)} style={[styles.fill, { width: `${load.fill * 100}%`, backgroundColor: over ? theme.c.ink2 : theme.c.muted }]} />
      </View>
      {parts ? (
        <Text aria-hidden numberOfLines={1} {...(web ? { dataSet: { loadtext: '' } } : null)} style={[styles.text, { right: padX, bottom: padBottom, fontFamily: FONT.ui, color: theme.c.ink2 }, quiet]}>
          {parts.amount}
          {parts.over ? (
            <Text {...(web ? { dataSet: { loadover: '' } } : null)} style={{ fontFamily: FONT.uiSemibold, color: theme.c.ink }}>
              {`${parts.amount ? ' ' : ''}${parts.over}`}
            </Text>
          ) : null}
          {parts.without ? ` ${parts.without}` : ''}
        </Text>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  // pointerEvents as a style (Plan §6.7 Nr. 9): never a target, the section's presses go through
  track: { position: 'absolute', bottom: 0, height: LOAD_LINE_H, borderRadius: LOAD_LINE_H / 2, overflow: 'hidden', pointerEvents: 'none' },
  away: { opacity: 0 },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: LOAD_LINE_H / 2 },
  text: { position: 'absolute', fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, fontVariant: ['tabular-nums'], pointerEvents: 'none' },
});
