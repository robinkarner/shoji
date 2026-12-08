// „Benutzerdefiniert …“ of the section „Wiederholen“ (r13-w3, W3 requirements 2 and 3; G1, WDH-09): „Alle [n] [Tage · Wochen ·
// Monate · Jahre]“, at weeks the days Mo–So as switches (44 px at the touch) or „[x]-mal pro Woche“ or „ohne festen Tag“, at months
// „am 28.“ · „am 4. Mittwoch“ · „am letzten Mittwoch“, the start, the end „nie · am [Datum] · nach [n] Mal“, and – for a new
// recurrence – „Als Routine zählen“ with its goal below. „Fertig“ checks the draft (the reason stands in the editor, nothing is
// repaired silently, Plan §5.2) and hands its pattern on; „Abbrechen“ and Esc in a field leave everything as it was. Mounted only
// on demand – after the details stand open (W3 requirement 8). Every field is a plain row of chips and fields: no measuring, no
// render beyond its own state. r13-g26 (V431, G26-E7): the start and the end „am Datum“ are date pickers' triggers (DateButton)
// holding valid IsoDates – opening a window renders only its trigger, a picked day this editor. The end's window shows the band
// from the start and does not let a day before the start be picked („vor Beginn“); a start moved after the end leaves the end
// where it is, draws its trigger's edge in `bad`, and „Fertig“ names the reason (draftPattern), nothing is repaired silently.
// An end never picked lies on the start when „am Datum“ is chosen (R13-G26-B6); its window opens on the start's month when the
// end lies before it (DatePicker).
// r13-g29 (G29-E1): the goal's „bis“ is a date picker's trigger as well (GoalRow), kept in the draft until „Fertig“.
// r14-gf8 (Auftrag runde14-1.0.1 Paket GF8 requirement 7; Überläufe Fund 12): at the touch the weekdays stand in one row or as
// 4 + 3 – „So“ never alone in a second row (seven 44-px targets need 332 px, the 320-px panel has 288) – as rows of their own
// with even cells, measured like the day choice (useRowWidth, `widthHint` until then). With a mouse every control of the editor
// is ROW_H high – chips, fields, switches, date buttons – so „Alle [Feld] [Einheit]“ and „Ziel [Feld] bis [Datum]“ are one height
// (before: field 40 beside a switch of 28 and a chip of 32); at the touch all are 44.
// r14-gf8 Nachbesserung (R14-GF8-G1, G4, B2): at the touch the chips too are 44 high (the weekdays, „Als Routine zählen“, „Ziel“,
// „Abbrechen“, „Fertig“ were 32 between fields and switches of 44); the goal's „bis [Datum]“ and „danach [weiter | beenden]“ are
// rows of the label column like „Beginn“ and „Ende“ (before: „bis“ hung at the end of the line, the date broke alone, „danach“
// stood indented on its own); the switches' faces pad 5, so „An Tagen | x-mal pro Woche | Ohne Tag“ (273 px) stays inside the
// 277-px content beside a scroll bar.
// r14-dz Nachbesserung (R14-DZ-B1, -G4): in the details' form with its names left the labels stand in the form's name column and
// the controls at its controls' edge (useSubGrid; the mode switch and the weekdays there where they fit, else at the block's edge),
// the fields' text in the form's value size (FORM_FIELD_TEXT).

import { useCallback, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import type { PickValue } from '@/core/domain/datePick';
import { WEEKDAYS_LONG, WEEKDAYS_SHORT } from '@/core/domain/isoWeek';
import { RECURRENCE_EVERY_MAX } from '@/core/domain/limits';
import type { IsoDate, RecurrenceGoalAt, RecurrenceMonthBy, RecurrenceUnit, Weekday } from '@/core/domain/types';
import { SUB_GAP, wideStart } from '@/core/layout/detailsForm';
import { quietFaceWidth, quietTrackWidth } from '@/core/layout/segmented';
import { rowCells, splitRows } from '@/core/layout/segmentRows';
import { textWidth } from '@/core/layout/textWidth';
import { draftPattern, type DraftResult, type EndMode, monthChoices, type RepeatDraft, type WeekMode } from '@/core/recurrence/editor';
import { useRenderProbe } from '@/dev/renderProbe';
import { Text, type TextInput } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { DateButton } from '@/ui/common/DateButton';
import { Field } from '@/ui/common/Field';
import { isTouchPointer } from '@/ui/common/IconButton';
import { Segmented } from '@/ui/common/Segmented';
import { useRowWidth } from '@/ui/common/useRowWidth';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { FONT, LINE, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { FORM_FIELD_TEXT, useSubGrid } from './DetailsForm';
import { DETAILS_ROW_H, detailsRowHeight } from './detailsRow';

/** Visible height of every control of the editor with a mouse (chips, fields, switches, date buttons); 44 at the touch. */
const ROW_H = DETAILS_ROW_H;
const NUMBER_W = 56;
/** Gap between two weekday switches. */
const DAY_GAP = 4;
// A row's label („Beginn“, „Ende“, „bis“, „danach“) shares one width, so the controls after it stand in one column: the details'
// form's name column where its names stand left, else SUB_LABEL_W (52; useSubGrid).

/**
 * r14-dz (E45): the width the weekdays need in one row – with a mouse seven small chips (the label's medium width, 2 × 8 padding,
 * the frame) and their gaps, at the touch seven 44-px cells. The details' form sets the weekdays at its controls' edge only where
 * this fits there (detailsForm wideStart), else at the block's edge: „So“ never wraps alone.
 */
export function weekdayRowNeed(touch: boolean): number {
  if (touch) return 7 * TOUCH_TARGET_MIN + 6 * DAY_GAP;
  return WEEKDAYS_SHORT.reduce((sum, l) => sum + Math.ceil(textWidth(l, 'medium', TYPE.chip)) + 2 * 8 + 2, 0) + 6 * DAY_GAP;
}

/** A switch's height with a mouse (Segmented `height` sets the track outright – at the touch its own 44 stays). */
const switchHeight = (): number | undefined => (isTouchPointer() ? undefined : ROW_H);
/**
 * The editor's switches pad their faces by 5 (the small size's 10 elsewhere): „An Tagen | x-mal pro Woche | Ohne Tag“ needed 292 px
 * at the touch and ran past the 320-px panel's content beside a scroll bar (r14-gf8, requirement 3); with 6 it was 279 of 277 px
 * (R14-GF8-B2), with 5 it is 273.
 */
const SWITCH_PAD = 5;

const UNITS: { value: RecurrenceUnit; label: string }[] = [
  { value: 'day', label: 'Tage' },
  { value: 'week', label: 'Wochen' },
  { value: 'month', label: 'Monate' },
  { value: 'year', label: 'Jahre' },
];
// „Ohne Tag“ keeps the three in one row of the 320-px overlay (the full name for assistive technology)
const WEEK_MODES: { value: WeekMode; label: string; accessibilityLabel: string }[] = [
  { value: 'days', label: 'An Tagen', accessibilityLabel: 'An Tagen' },
  { value: 'times', label: 'x-mal pro Woche', accessibilityLabel: 'x-mal pro Woche' },
  { value: 'noDay', label: 'Ohne Tag', accessibilityLabel: 'Ohne festen Tag' },
];
const END_MODES: { value: EndMode; label: string }[] = [
  { value: 'never', label: 'nie' },
  { value: 'until', label: 'am Datum' },
  { value: 'count', label: 'nach Anzahl' },
];
const GOAL_AT: { value: RecurrenceGoalAt; label: string }[] = [
  { value: 'continue', label: 'weiter' },
  { value: 'end', label: 'beenden' },
];

/** Web: marks for tests (`data-repeateditor`, `data-weekday`). */
const EDITOR_MARK = (Platform.OS === 'web' ? { dataSet: { repeateditor: '1' } } : {}) as object;

/** Web: a focused field scrolls into view inside the details (the phone's keyboard must not cover it). */
function revealOnFocus(e: unknown): void {
  if (Platform.OS !== 'web') return;
  const el = (e as { target?: HTMLElement }).target;
  el?.scrollIntoView?.({ block: 'nearest' });
}

export interface RepeatEditorProps {
  theme: Theme;
  today: string;
  /** The draft to start from (a template's, or the series' values). */
  initial: RepeatDraft;
  /** A new recurrence: „Als Routine zählen“ and the goal stand in the editor (an existing one has them in the section, W3 Anf. 3). */
  isNew: boolean;
  /** An appointment never counts (W-E12): no switch. */
  event: boolean;
  /** „Fertig“ with a valid draft; the editor closes when the caller says so. */
  onDone: (result: Extract<DraftResult, { pattern: unknown }>, draft: RepeatDraft) => void;
  onCancel: () => void;
  /** The editor's width until it is measured (the details' content width): the weekday rows stand from the first frame. */
  widthHint?: number;
}

export function RepeatEditor({ theme, today, initial, isNew, event, onDone, onCancel, widthHint }: RepeatEditorProps) {
  useRenderProbe('RepeatEditor');
  const touch = isTouchPointer();
  // r14-dz Nachbesserung (R14-DZ-B1): the details' form's grid; the weekdays at its controls' edge where all seven fit there
  const grid = useSubGrid();
  const dayStart = wideStart(grid, weekdayRowNeed(touch));
  // every chip of the editor as high as its fields and switches: 32 with a mouse, 44 at the touch (R14-GF8-G1)
  const chipH = detailsRowHeight(touch);
  const [unit, setUnit] = useState(initial.unit);
  const [every, setEvery] = useState(String(initial.every));
  const [weekMode, setWeekMode] = useState(initial.weekMode);
  const [weekdays, setWeekdays] = useState<Weekday[]>(initial.weekdays);
  const [times, setTimes] = useState(String(initial.timesPerWeek));
  const [monthBy, setMonthBy] = useState<RecurrenceMonthBy>(initial.monthBy);
  // r13-g26 (V431): start and end are the days the date picker hands on – always valid dates, nothing to read from text
  const [from, setFrom] = useState<IsoDate>(initial.from);
  const [endMode, setEndMode] = useState(initial.endMode);
  const [until, setUntil] = useState<IsoDate>(initial.until);
  const [count, setCount] = useState(String(initial.count));
  const [counts, setCounts] = useState(initial.counts);
  const [goalOn, setGoalOn] = useState(initial.goalOn);
  const [goal, setGoal] = useState(String(initial.goalTarget));
  // r13-g29 (G29-E1): the goal's „bis“ is the day the date picker hands on, undefined = „ohne Datum“
  const [goalBy, setGoalBy] = useState<IsoDate | undefined>(initial.goalBy);
  const [goalAt, setGoalAt] = useState(initial.goalAt);
  const [error, setError] = useState('');
  const everyRef = useRef<TextInput>(null);
  const times7 = unit === 'week' && weekMode === 'times';
  // at the touch: as many weekdays per row as fit at 44 px, the rows balanced (7 → 7 or 4 + 3, never 6 + 1)
  const dayRowRef = useRef<View>(null);
  const dayRow = useRowWidth(dayRowRef, touch && unit === 'week' && weekMode === 'days', widthHint !== undefined ? widthHint - dayStart : undefined);
  const daysPerRow = touch && dayRow.width > 0 ? rowCells(7, dayRow.width + DAY_GAP, TOUCH_TARGET_MIN + DAY_GAP) : 7;
  const muted = { fontFamily: FONT.ui, color: theme.c.ink2 };
  // the end's window: days before the start cannot be picked (G26-E7)
  const beforeStart = useCallback((d: IsoDate) => (d < from ? 'vor Beginn' : undefined), [from]);
  const pickFrom = useCallback((v: PickValue) => ('date' in v ? setFrom(v.date) : undefined), []);
  // R13-G26-B6: an end never picked (the draft's stand-in, the template's start) is no choice of the user's – switching to „am
  // Datum“ lays it on the start as it is then, instead of showing it red before the start; a picked end is never moved
  const untilPicked = useRef(initial.endMode === 'until');
  const pickUntil = useCallback((v: PickValue) => {
    if (!('date' in v)) return;
    untilPicked.current = true;
    setUntil(v.date);
  }, []);
  const changeEndMode = (mode: EndMode) => {
    if (mode === 'until' && !untilPicked.current) setUntil(from);
    setEndMode(mode);
  };

  const toggleDay = (wd: Weekday) => setWeekdays((list) => (list.includes(wd) ? list.filter((d) => d !== wd) : [...list, wd].sort((a, b) => a - b)));
  // compact face (size s) so seven fit a 288-px row at the mouse; at the touch each is a 44-px target (Chip) filling its cell
  const weekdayChip = (i: number) => {
    const wd = (i + 1) as Weekday;
    return <Chip key={WEEKDAYS_SHORT[i]} label={WEEKDAYS_SHORT[i]} theme={theme} size="s" height={chipH} active={weekdays.includes(wd)} accessibilityLabel={WEEKDAYS_LONG[i]} onPress={() => toggleDay(wd)} webData={{ weekday: String(wd) }} />;
  };

  const done = () => {
    const parsedFrom = from;
    const parsedUntil = endMode === 'until' ? until : parsedFrom;
    const draft: RepeatDraft = {
      every: Number(every),
      unit,
      weekMode,
      weekdays,
      timesPerWeek: Number(times),
      monthBy,
      from: parsedFrom,
      endMode,
      until: parsedUntil,
      count: Number(count),
      counts: !event && counts,
      goalOn: !event && counts && goalOn,
      goalTarget: Number(goal),
      goalBy,
      goalAt,
    };
    const result = draftPattern(draft);
    if ('error' in result) return setError(result.error);
    setError('');
    onDone(result, draft);
  };

  // r14-dz Nachbesserung (R14-DZ-B1): the labels in the details' form's name column and the controls at its controls' edge where
  // the names stand left (useSubGrid); the mode switch and the weekdays there where they fit, else at the block's edge
  const labelW = { width: grid.label };
  const atEdge = { marginLeft: grid.edge };
  // the switch's track with its frame (1 px on each side) – where it would touch the right edge it rather takes the block's
  const modeStart = wideStart(grid, quietTrackWidth(WEEK_MODES.map((m) => quietFaceWidth(m.label, 's', SWITCH_PAD))) + 2);
  return (
    <View {...EDITOR_MARK} style={styles.editor} role="group" aria-label="Benutzerdefiniert wiederholen">
      <View style={styles.lineTop}>
        {/* the label „Alle“ as wide as its word outside the form's grid (before r14-dz); field and switch wrap together, the label
            on the middle line of their first row */}
        <Text style={[styles.label, grid.room !== undefined && labelW, { marginTop: (chipH - LINE.chip) / 2 }, muted]}>Alle</Text>
        <View style={[styles.row, styles.fill]}>
          <Field ref={everyRef} theme={theme} mono center width={NUMBER_W} height={ROW_H} style={FORM_FIELD_TEXT} value={times7 ? '1' : every} editable={!times7} onChangeText={setEvery} keyboardType="number-pad" accessibilityLabel={`Alle wie viele (1–${RECURRENCE_EVERY_MAX[unit]})`} onFocus={revealOnFocus} onCancel={() => setEvery(String(initial.every))} />
          <Segmented theme={theme} size="s" height={switchHeight()} padX={SWITCH_PAD} value={unit} options={UNITS} onChange={setUnit} />
        </View>
      </View>
      {unit === 'week' ? (
        <>
          <View style={{ marginLeft: modeStart }}>
            <Segmented theme={theme} size="s" height={switchHeight()} padX={SWITCH_PAD} start value={weekMode} options={WEEK_MODES} onChange={setWeekMode} />
          </View>
          {weekMode === 'days' ? (
            touch ? (
              // r14-gf8: rows of their own with even cells – one row of seven, or four and three
              <View ref={dayRowRef} onLayout={dayRow.onLayout} style={[styles.dayRows, { marginLeft: dayStart }]} role="group" aria-label="Wochentage">
                {splitRows(7, daysPerRow).map((row, r) => (
                  <View key={r} style={styles.dayRow}>
                    {row.map((i) => (
                      <View key={i} style={styles.dayCell}>
                        {weekdayChip(i)}
                      </View>
                    ))}
                    {Array.from({ length: daysPerRow - row.length }, (_, k) => (
                      <View key={`fill-${k}`} style={styles.dayCell} />
                    ))}
                  </View>
                ))}
              </View>
            ) : (
              <View style={[styles.days, { marginLeft: dayStart }]} role="group" aria-label="Wochentage">
                {WEEKDAYS_SHORT.map((_, i) => weekdayChip(i))}
              </View>
            )
          ) : null}
          {weekMode === 'times' ? (
            <View style={[styles.row, atEdge]}>
              <Field theme={theme} mono center width={NUMBER_W} height={ROW_H} style={FORM_FIELD_TEXT} value={times} onChangeText={setTimes} keyboardType="number-pad" accessibilityLabel="Wie oft pro Woche (1–7)" onFocus={revealOnFocus} onCancel={() => setTimes(String(initial.timesPerWeek))} />
              <Text style={[styles.label, muted]}>-mal pro Woche</Text>
            </View>
          ) : null}
        </>
      ) : null}
      {unit === 'month' ? (
        // chips that wrap: „am letzten Mittwoch“ does not fit one segmented row of the overlay
        <View style={[styles.row, atEdge]} role="group" aria-label="Monatlich am">
          {monthChoices(from).map((c) => (
            <Chip key={c.value} label={c.label} theme={theme} size="s" height={chipH} active={(monthChoices(from).some((x) => x.value === monthBy) ? monthBy : 'weekday') === c.value} onPress={() => setMonthBy(c.value)} />
          ))}
        </View>
      ) : null}
      <View style={styles.row}>
        <Text style={[styles.label, labelW, muted]}>Beginn</Text>
        <DateButton theme={theme} label="Beginn" value={from} today={today} onPick={pickFrom} picker={{ quick: 'start' }} height={ROW_H} />
      </View>
      <View style={styles.row}>
        <Text style={[styles.label, labelW, muted]}>Ende</Text>
        <Segmented theme={theme} size="s" height={switchHeight()} padX={SWITCH_PAD} value={endMode} options={END_MODES} onChange={changeEndMode} />
      </View>
      {endMode !== 'never' ? (
        <View style={[styles.row, { marginLeft: grid.label + SUB_GAP }]}>
          {endMode === 'until' ? (
            <DateButton theme={theme} label="Ende" value={until} today={today} onPick={pickUntil} invalid={until < from} picker={{ quick: 'end', rangeFrom: from, disabled: beforeStart }} height={ROW_H} />
          ) : (
            <>
              <Text style={[styles.label, muted]}>nach</Text>
              <Field theme={theme} mono center width={NUMBER_W} height={ROW_H} style={FORM_FIELD_TEXT} value={count} onChangeText={setCount} keyboardType="number-pad" accessibilityLabel="Ende nach wie vielen Malen" onFocus={revealOnFocus} onCancel={() => setCount(String(initial.count))} />
              <Text style={[styles.label, muted]}>Mal</Text>
            </>
          )}
        </View>
      ) : null}
      {isNew && !event ? (
        <>
          <View style={[styles.row, atEdge]}>
            <Chip label="Als Routine zählen" theme={theme} toggle active={counts} height={chipH} onPress={() => setCounts((c) => !c)} webData={{ repeatcounts: '1' }} />
          </View>
          {counts ? <GoalRow theme={theme} today={today} min={from > today ? from : today} on={goalOn} onToggle={() => setGoalOn((g) => !g)} target={goal} onTarget={setGoal} by={goalBy} onBy={setGoalBy} at={goalAt} onAt={setGoalAt} /> : null}
        </>
      ) : null}
      {error ? (
        <Text accessibilityLiveRegion="polite" style={[styles.label, atEdge, { fontFamily: FONT.ui, color: theme.c.bad }]}>
          {error}
        </Text>
      ) : null}
      <View style={styles.buttons}>
        <Chip label="Abbrechen" theme={theme} height={chipH} onPress={onCancel} />
        <Chip label="Fertig" theme={theme} filled height={chipH} onPress={done} webData={{ repeatdone: '1' }} />
      </View>
    </View>
  );
}

export interface GoalRowProps {
  theme: Theme;
  today: IsoDate;
  /** Nothing before it can be picked: the later of today and the start (G29-E1). */
  min: IsoDate;
  on: boolean;
  onToggle: () => void;
  target: string;
  onTarget: (v: string) => void;
  /** „bis“: the day the date picker handed on; undefined = „ohne Datum“. */
  by: IsoDate | undefined;
  onBy: (v: IsoDate | undefined) => void;
  at: RecurrenceGoalAt;
  onAt: (v: RecurrenceGoalAt) => void;
  /** The number's field was left or submitted (an existing routine writes it). */
  onCommit?: () => void;
}

/**
 * „Ziel“ (W-E5): a number of done occurrences, optionally „bis“ a date, „danach: weiter · beenden“. r13-g29 (G29-E1, V431): „bis“
 * is a date picker's trigger with the quick choices of a deadline („Ohne Datum“ first, „In 30 Tagen“, „In 3 Monaten“, „Bis
 * Jahresende“), nothing before `min`; empty it shows „ohne Datum“. A pick goes to the caller at once (`onBy`): the editor keeps it
 * in its draft, an existing routine writes it (SeriesGoal).
 */
export function GoalRow({ theme, today, min, on, onToggle, target, onTarget, by, onBy, at, onAt, onCommit }: GoalRowProps) {
  const muted = { fontFamily: FONT.ui, color: theme.c.ink2 };
  const pickBy = useCallback((v: PickValue) => onBy('date' in v ? v.date : undefined), [onBy]);
  // r14-dz Nachbesserung (R14-DZ-B1): the labels in the details' form's name column, „Ziel“ at its controls' edge (useSubGrid)
  const grid = useSubGrid();
  const fixed = { width: grid.label };
  return (
    <View style={styles.goal}>
      {/* the chip as high as the fields of the rows: 32 with a mouse, 44 at the touch (R14-GF8-G1); a switch row of its own, as
          „Als Routine zählen“ above it */}
      <View style={[styles.row, { marginLeft: grid.edge }]}>
        <Chip label="Ziel" theme={theme} toggle active={on} height={detailsRowHeight(isTouchPointer())} onPress={onToggle} webData={{ repeatgoal: '1' }} />
      </View>
      {on ? (
        <>
          {/* Sammelrunde Los 1.0.1 (R14-GF8-B5, G2 Raster): „wie oft [30]“ is a row of the label column too – beside the 63-px chip
              „✓ Ziel“ the field stood 11 px right of the column („06:15“, „ohne Datum“, „weiter“ above and below it) */}
          <View style={styles.line}>
            <Text style={[styles.label, fixed, muted]}>wie oft</Text>
            <Field theme={theme} mono center width={NUMBER_W} height={ROW_H} style={FORM_FIELD_TEXT} value={target} onChangeText={onTarget} onBlur={onCommit} onSubmitEditing={onCommit} keyboardType="number-pad" accessibilityLabel="Ziel: wie oft geschafft (1–999)" onFocus={revealOnFocus} />
          </View>
          {/* „bis [Datum]“ and „danach [weiter | beenden]“: rows of the label column, never broken after „bis“ (R14-GF8-G1, G4) */}
          <View style={styles.line}>
            <Text style={[styles.label, fixed, muted]}>bis</Text>
            <DateButton theme={theme} label="Ziel bis" value={by} placeholder="ohne Datum" today={today} onPick={pickBy} picker={{ quick: 'deadline', min, allowNone: true }} height={ROW_H} />
          </View>
          <View style={styles.line}>
            <Text style={[styles.label, fixed, muted]}>danach</Text>
            <Segmented theme={theme} size="s" height={switchHeight()} padX={SWITCH_PAD} value={at} options={GOAL_AT} onChange={onAt} />
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  editor: { gap: 10 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  // a row of the label column that never wraps: the label, then its control
  line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  // the weekday switches with a mouse: seven in a row, wrapping on a narrow panel
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: DAY_GAP },
  // at the touch (r14-gf8): rows of their own, each cell an even share of the row (at least 44 px), the chip filling it
  dayRows: { gap: DAY_GAP },
  dayRow: { flexDirection: 'row', gap: DAY_GAP },
  dayCell: { flex: 1, minWidth: TOUCH_TARGET_MIN },
  label: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  // the row labels share one width (useSubGrid), so the fields after them line up; „Alle“'s controls wrap in their own column
  lineTop: { flexDirection: 'row', alignItems: 'flex-start', gap: SUB_GAP },
  fill: { flex: 1, minWidth: 0 },
  // the goal's rows as far apart as the editor's (10)
  goal: { gap: 10 },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
});
