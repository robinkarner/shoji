// The details' building blocks of where and when an item stands (r14-mw, Auftrag runde14-1.0.2-teil-c Paket MW requirement 2, E25;
// Robin N222, N237): the day choice („–“ and Mo to So of the item's week), the time switch „Nur Tag · Zeitbereich · Uhrzeit“ with the
// range chips under it or the clock fields Von – Bis, and the column chips. Taken out of Inspector.tsx once, so the details and the
// sheet „Verschieben nach“ (MoveSheet.tsx) draw the very same parts – form, size and colour – and pick by the same rules (itemPicks:
// dayPick, timeModePick, rangePick, columnPatch). Each part reports a pick; its host applies it as one undo entry (the details quietly
// as before, the sheet with the toast of the item menu). The clock fields keep their drafts in their host (the details' draft rules,
// the sheet's own); the check of a typed clock time is one rule for both (timeDraftResult).

import { Plus } from 'lucide-react-native';
import { type RefObject, useMemo, useState } from 'react';
import { Platform, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import { dragDuration, keptDuration } from '@/core/domain/duration';
import { dayLongLabel, dayNumberLabel, dayParts, isHHMM, minutesOf, weekDays } from '@/core/domain/isoWeek';
import { placeAtTime } from '@/core/domain/moveRules';
import { byStart } from '@/core/domain/timeRangeEdit';
import type { Column, Id, Item, TimeRange } from '@/core/domain/types';
import { textWidth } from '@/core/layout/textWidth';
import { Text, type TextInput } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { Field } from '@/ui/common/Field';
import { isTouchPointer } from '@/ui/common/IconButton';
import { Segmented } from '@/ui/common/Segmented';
import { columnPatch, dayPick, type ItemPick, rangePick, timeModeOf, timeModePick } from '@/ui/state/itemPicks';
import { notePickedColumn } from '@/ui/state/pickedColumn';
import { FONT, LINE, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { FORM_FIELD_TEXT } from './DetailsForm';
import { DETAILS_ROW_H, detailsRowHeight } from './detailsRow';

/** Letzte Minute des Tages: ein Termin endet spätestens um 23:59 (Plan §5.2). */
const LAST_MINUTE = 23 * 60 + 59;

/**
 * Web: the day choice's track reaches into the padding (r14-sl1) – marked for the tests, in one `dataSet` with its part mark
 * (Sammelrunde Los 1.0.2-C, R14-PW-B2: spread after it, partMark's `dataSet` replaced this one and the guard lost the exception).
 */
const DAY_REACH_MARK = (Platform.OS === 'web' ? { dataSet: { placepart: 'day', dayreach: '1' } } : {}) as object;
/** Web: the parts are marked for the tests' measure of their likeness (MW requirement 7 h). */
const partMark = (part: string): object => (Platform.OS === 'web' ? { dataSet: { placepart: part } } : {});
/** A locked part (the time switch without a day in the sheet): disabled for assistive technology, its cells out of the tab order. */
const LOCKED = (Platform.OS === 'web' ? { 'aria-disabled': true, dataSet: { placepart: 'timemode', locked: '1' } } : { accessibilityState: { disabled: true } }) as object;

/**
 * Uhrzeit-Entwurf prüfen (Plan §5.2: keine stille Umdeutung ungültiger Eingaben). Wurde nur „Von“ geändert und läge das Ende
 * davor, wandert das Ende mit und die Dauer bleibt (Google/Apple Kalender, Befund desk-zeit-start-nach-ende) – das ist die
 * Bedeutung der Eingabe „Termin beginnt später“, keine Reparatur. Rückgabe: Patch (oder null = nichts zu tun) bzw. Meldung.
 */
export function timeDraftResult(item: Item, start: string, end: string, defaultDurationMin: number): { patch: Partial<Item> | null; label: string } | { error: string } {
  if (!item.date) return { patch: null, label: '' };
  // r13-kd7 (KV-10 rows 3 to 5): the clock time's duration stays as the estimate; a new clock time takes the item's own duration
  if (!start && !end) return { patch: item.start ? { start: undefined, end: undefined, ...keptDuration(item) } : null, label: 'Uhrzeit entfernt' };
  if (!isHHMM(start) || (end !== '' && !isHHMM(end))) return { error: 'Uhrzeit als HH:MM eingeben, z. B. 09:00.' };
  const s = minutesOf(start);
  let e = end ? minutesOf(end) : s + dragDuration(item, defaultDurationMin);
  const onlyStartMoved = !!item.start && !!item.end && end === item.end && start !== item.start;
  if (onlyStartMoved && e - s < 15) e = s + (minutesOf(item.end!) - minutesOf(item.start!));
  if (e - s < 15) return { error: 'Das Ende muss mindestens 15 Minuten nach dem Start liegen.' };
  if (e > LAST_MINUTE) return { error: 'Ein Termin endet spätestens um 23:59.' };
  return { patch: placeAtTime(item, item.date, s, e - s), label: 'Uhrzeit gesetzt' };
}

/**
 * „Tag“: „–“ and the seven days of the item's week, each in two lines – the weekday over the day's number (r12c/p18, Robin N025;
 * „1.11.“ where the week changes its month). r14-sl1 (requirement 1 „Tag-Wahl … in jeder Stufe einzeilig“): at the touch the track
 * reaches `reach` px into the padding on both sides (dayTrackReach) so that its eight targets stand in one row.
 */
export function DayChoice({ theme, item, width, reach = 0, onPick }: { theme: Theme; item: Item; width: number; reach?: number; onPick: (p: ItemPick) => void }) {
  const days = weekDays(item.week);
  return (
    <View style={reach > 0 ? { marginHorizontal: -reach } : null} {...(reach > 0 ? DAY_REACH_MARK : partMark('day'))}>
      <Segmented
        theme={theme}
        size="s"
        stretch
        widthHint={width + 2 * reach}
        value={item.date ?? 'none'}
        options={[
          { value: 'none', label: '–', accessibilityLabel: 'kein Tag' },
          ...days.map((dte) => {
            const parts = dayParts(dte);
            return { value: dte, label: parts.weekdayShort, sub: dayNumberLabel(parts), accessibilityLabel: dayLongLabel(dte) };
          }),
        ]}
        onChange={(v) => {
          const p = dayPick(item, v === 'none' ? null : v);
          if (p) onPick(p);
        }}
      />
    </View>
  );
}

/**
 * „Zeitbereich“ chosen on the switch while there is no range at all (r14-ko, KE4: „Noch keine Zeitbereiche.“ with the „+“ – before, the
 * press did nothing): nothing to write yet, so the place remembers it for this item until a range is there or another stage is chosen.
 */
export function useRangeAsked(item: Pick<Item, 'id' | 'date'> | undefined, timeRanges: readonly TimeRange[]): [boolean, (on: boolean) => void] {
  const [askedFor, setAskedFor] = useState<Id | null>(null);
  const id = item?.id;
  const asked = !!item?.date && timeRanges.length === 0 && askedFor === id;
  return [asked, (on) => setAskedFor(on && id ? id : null)];
}

/**
 * „Nur Tag · Zeitbereich · Uhrzeit“ – only with a day (r13-kd7); with a mouse as high as every control of the details (r14-gf8).
 * `locked` (the sheet, E25 „ohne Tag gesperrt“): without a day it stands dimmed and takes no press instead of being left out.
 * `asked`, `onAsk` (r14-ko, useRangeAsked): „Zeitbereich“ chosen while there is no range.
 */
export function TimeModeSwitch({ theme, item, touch, width, timeRanges, defaultDurationMin, locked, asked, onAsk, onPick }: { theme: Theme; item: Item; touch: boolean; width: number; timeRanges: readonly TimeRange[]; defaultDurationMin: number; locked?: boolean; asked?: boolean; onAsk?: (on: boolean) => void; onPick: (p: ItemPick) => void }) {
  if (!item.date && !locked) return null;
  const off = !item.date;
  return (
    <View {...partMark('timemode')} {...(off ? LOCKED : null)} style={off ? styles.locked : null}>
      <Segmented
        theme={theme}
        size="s"
        // r14-gf8 Nachbesserung (R14-GF8-G2): with a mouse as high as the repeat editor's switches and every chip of the details
        height={touch ? undefined : DETAILS_ROW_H}
        stretch
        widthHint={width}
        value={off ? 'none' : asked ? 'range' : timeModeOf(item)}
        options={[
          { value: 'none', label: 'Nur Tag' },
          { value: 'range', label: 'Zeitbereich' },
          { value: 'time', label: 'Uhrzeit' },
        ]}
        onChange={(v) => {
          onAsk?.(v === 'range' && timeRanges.length === 0);
          const p = timeModePick(item, v, timeRanges[0]?.id, defaultDurationMin);
          if (p) onPick(p);
        }}
      />
    </View>
  );
}

/** The sheet's row at the end of the ranges (r14-ko, KE4). */
export const NEW_RANGE_ROW = 'Neuer Zeitbereich';
/** Without a range (r14-ko; until then „Keine Zeitbereiche definiert (Einstellungen).“). */
const NO_RANGES = 'Noch keine Zeitbereiche.';

/**
 * The time ranges as a list (r14-gf8 Nachbesserung, R14-GF8-G4): every chip the content's width, the name at its start, the bounds
 * at its end in one column; a long name ends in „…“, the time stays whole (Überläufe Fund 5). `bounds` false (the sheet, E25 and its
 * mock-up: the names whole – MW Abnahme (d) –, the chosen range's bounds stand quietly in the section's head): the name alone, the
 * bounds for assistive technology only. `onNew` (r14-ko, KE4: the sheet): a last row „Neuer Zeitbereich“ with the „+“ of the chips
 * „+ Kategorie“; the details have their „+“ in the row's name (RangeAdd).
 */
export function RangeChips({ theme, item, timeRanges, bounds = true, flush, newRef, onNew, onPick }: { theme: Theme; item: Item; timeRanges: readonly TimeRange[]; bounds?: boolean; flush?: boolean; newRef?: RefObject<View | null>; onNew?: () => void; onPick: (p: ItemPick) => void }) {
  // R14-KO-G3: in time order, as the window „Zeitbereiche“ beside it and the calendar (before: a new range stood at the end)
  const sorted = useMemo(() => [...timeRanges].sort(byStart), [timeRanges]);
  return (
    // r14-dz (E45): `flush` – in a row of the details' form, level with its name (no space above the list); Nachbesserung
    // (R14-DZ-B2): there the chips carry the field's edge (controlEdge) as every control of the form – the sheet keeps its chips
    <View style={[styles.rangeList, flush && styles.flush]} {...partMark('ranges')}>
      {sorted.map((tr) => (
        <Chip
          key={tr.id}
          label={tr.name}
          trail={bounds ? `${tr.from}–${tr.to}` : undefined}
          spread
          fieldEdge={flush}
          accessibilityLabel={`${tr.name} ${tr.from}–${tr.to}`}
          theme={theme}
          active={tr.id === item.timeRangeId}
          onPress={() => {
            const p = rangePick(item, tr.id);
            if (p) onPick(p);
          }}
        />
      ))}
      {timeRanges.length === 0 ? (
        // in a row of the form on the line of its name
        <Text style={[styles.note, flush && { lineHeight: detailsRowHeight(isTouchPointer()) }, { color: theme.c.muted, fontFamily: FONT.ui }]}>{NO_RANGES}</Text>
      ) : null}
      {onNew ? (
        <Chip ref={newRef} label={NEW_RANGE_ROW} theme={theme} spread glyph={(color) => <Plus size={14} color={color} strokeWidth={2} />} glyphSize={14} popup={DIALOG_POPUP} webData={NEW_RANGE_MARK} onPress={onNew} />
      ) : null}
    </View>
  );
}

/** „Neuer Zeitbereich“ opens the window of the ranges (a dialog). */
const DIALOG_POPUP = { open: false, kind: 'dialog' } as const;
const NEW_RANGE_MARK = { rangenew: '1' } as const;

/** A chip's padding (2 × 10), its frame (2) and the gap between name and bounds (6): Chip size 'm' with `spread` and `trail`. */
const RANGE_CHIP_FRAME = 2 * 10 + 2 + 6;

/**
 * Nachbesserung r14-dz (R14-DZ-G3): the width the widest range chip needs with its name whole – the name in Inter medium, the
 * bounds in mono (advance 0.6 em) – so the details' form knows whether the list keeps its names whole beside the column (rowPlace).
 */
export function rangeListNeed(timeRanges: readonly TimeRange[], bounds = true): number {
  return Math.ceil(Math.max(0, ...timeRanges.map((tr) => textWidth(tr.name, 'medium', TYPE.chip) + (bounds ? `${tr.from}–${tr.to}`.length * 0.6 * TYPE.chip : 0) + RANGE_CHIP_FRAME)));
}

export interface ClockFieldsProps {
  theme: Theme;
  start: string;
  end: string;
  onStartChange: (v: string) => void;
  onEndChange: (v: string) => void;
  /** Leaving a field takes the draft over (onBlur). */
  onCommit: () => void;
  /** Esc in a field: back to the stored value. */
  onCancelStart: () => void;
  onCancelEnd: () => void;
  /** The field „Von“ (it takes the focus on request). */
  vonRef?: RefObject<TextInput | null>;
  /** Natively: where the field „Von“ lays out in its row (the sheet keeps it above the on-screen keyboard). */
  onRowLayout?: (y: number, height: number) => void;
  /**
   * r14-dz (E45): in a row of the details' form – no space above, „→“ between the fields („[09:30] → [10:15]“), Nachbesserung
   * (R14-DZ-G4): their text in the size of the form's values (FORM_FIELD_TEXT); the sheet keeps „–“ and the field's size.
   */
  flush?: boolean;
}

/** „Von – Bis“ of a clock time: two mono fields of the details' one height (DETAILS_ROW_H, 44 at the touch through Field). */
export function ClockFields({ theme, start, end, onStartChange, onEndChange, onCommit, onCancelStart, onCancelEnd, vonRef, onRowLayout, flush }: ClockFieldsProps) {
  return (
    <View style={[styles.rowWrap, flush && styles.flush]} {...partMark('clock')} onLayout={onRowLayout ? (e) => onRowLayout(e.nativeEvent.layout.y, e.nativeEvent.layout.height) : undefined}>
      <Field ref={vonRef} theme={theme} mono center width={80} height={DETAILS_ROW_H} style={flush ? FORM_FIELD_TEXT : undefined} value={start} onChangeText={onStartChange} onBlur={onCommit} onCancel={onCancelStart} placeholder="09:00" accessibilityLabel="Von" />
      <Text style={[styles.dash, { color: theme.c.muted, fontFamily: FONT.mono }]}>{flush ? '→' : '–'}</Text>
      <Field theme={theme} mono center width={80} height={DETAILS_ROW_H} style={flush ? FORM_FIELD_TEXT : undefined} value={end} onChangeText={onEndChange} onBlur={onCommit} onCancel={onCancelEnd} placeholder="10:00" accessibilityLabel="Bis" />
    </View>
  );
}

/**
 * The column chips (colour dot and whole name, wrapping): the item's column chosen. `hidden` – the columns the board hides leave out
 * of the sheet, except the item's own (E25); the details list every column as before.
 */
export function ColumnChips({ theme, item, columns, hidden, height, style, onPick }: { theme: Theme; item: Item; columns: readonly Column[]; hidden?: readonly Id[]; height: number; style?: StyleProp<ViewStyle>; onPick: (p: ItemPick) => void }) {
  const off = hidden && hidden.length > 0 ? new Set(hidden) : undefined;
  return (
    <View style={[styles.rowWrap, style]} {...partMark('columns')}>
      {columns
        .filter((c) => !off?.has(c.id) || c.id === item.columnId)
        .map((c) => (
          <Chip
            key={c.id}
            label={c.name}
            color={theme.cat(c.colorKey)}
            theme={theme}
            height={height}
            active={c.id === item.columnId}
            onPress={() => {
              // r14-al2 (requirement 2, SA-K5): a column chosen where one sees it – the calendar's next new item goes there
              notePickedColumn(c.id);
              // r13-kd3: the same change as the detail card's „Spalte · Fach“ (itemPicks columnPatch)
              const p = columnPatch(item, c.id);
              if (p) onPick(p);
            }}
          />
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginTop: 12 },
  // the time ranges under each other, each chip the content's width (R14-GF8-G4)
  rangeList: { gap: 6, marginTop: 12 },
  flush: { marginTop: 0 },
  dash: { fontSize: TYPE.body, lineHeight: LINE.body },
  note: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  // as a disabled chip or button of the app (Chip, IconButton: 0.45), no press
  locked: { opacity: 0.45, pointerEvents: 'none' },
});
