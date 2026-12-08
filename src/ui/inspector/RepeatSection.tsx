// The section „Wiederholen“ of the details (r13-w3, W3 requirements 1 to 3, 7 and 8; panel, overlay and the phone's details page –
// one Inspector), below Tag and Zeit. An ordinary item: „Nicht wiederholen ▾“ opens the templates (WDH-09) and „Benutzerdefiniert
// …“; a template makes the series at once (one undo entry, the toast says so). A recurrence: its rule in one line („Täglich ·
// seit 12.10. · ohne Ende“) with „Ändern …“ and the time of the rule (asks „Nur <Tag> · Ab hier · Ganze Routine“, W-E6), „Als
// Routine zählen“ and the goal (no question). r13-g8 (G8-E3): the kind has one place, the switch in the details' head – at a
// recurrence it asks W-E6 there (appStore.setItemKind); the section shows no switch of its own any more. r13-w4 adds below, after the opening glide: the numbers of a
// routine, the grid of the last 12 weeks, the exceptions and „Pausieren …“ / „Fortsetzen“ (RoutineHistory.tsx).
// Details-Latenz (requirement 8): the first frame holds only the row (a chip, or the line with its switches); the list and the
// editor mount on demand, and a request of the item menu („Wiederholen …“) waits until the panel stands open.
// r13-kb2 (KB2-E2): below the rule a week item says when its week is skipped as a whole or lies after the end („diese Woche
// ausgelassen“, „beendet“) – one line of text in the first frame, one primitive from the cached face.
// r14-dz (Auftrag runde14-1.0.2-teil-d Paket DZ, E45; Robin N283): no heading „Wiederholen“ any more – the section is the last row
// of the details' form (DetailsForm.tsx) under „Dauer“: the name in the form's column, „Nicht wiederholen ˅“ as a choice over the
// controls' width with the field's edge, a routine's rule with „Ändern …“; the editor and a routine's rows stand under the row.
// Nachbesserung (R14-DZ-B1, -G1, -B3, -G5): those rows in the form's grid (their labels in the name column, their controls at the
// controls' edge, useSubGrid), „Ändern …“ under the rule where only that keeps it in one line (changePlace), the list of
// „Nicht wiederholen ˅“ at its choice's left edge.

import { Repeat, SlidersHorizontal } from 'lucide-react-native';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';

import { isHHMM, minutesOf } from '@/core/domain/isoWeek';
import { isEvent } from '@/core/domain/itemKind';
import type { Id, IsoDate, Item, Recurrence, RecurrenceGoal, RecurrenceGoalAt } from '@/core/domain/types';
import { changePlace, SUB_GAP } from '@/core/layout/detailsForm';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { textWidth } from '@/core/layout/textWidth';
import { draftOf, draftOfSeries, type DraftResult, type RepeatDraft, ruleEditOfDraft, seriesSummary, shownSection } from '@/core/recurrence/editor';
import { ROUTINE_NOTE_TEXT } from '@/core/recurrence/face';
import { patternTakesTime, repeatTemplates, templatePattern } from '@/core/recurrence/templates';
import { anchorOf } from '@/ui/board/popupFocus';
import { Text, type TextInput } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { ContextMenu, type ContextMenuItem, SUBMENU_WIDTH } from '@/ui/common/ContextMenu';
import { Field, normalizeTimeInput } from '@/ui/common/Field';
import { useAppStore } from '@/ui/state/appStore';
import { useRecurrenceAsk, useRepeatRequest } from '@/ui/state/recurrenceAsk';
import { askRuleEdit, askTimeChange, hereFor } from '@/ui/state/recurrenceCommands';
import { useRoutineNote } from '@/ui/state/routineView';
import { FONT, LINE, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { FORM_FIELD_TEXT, FormRow, GHOST_ALIGN, useFormLayout, useSubGrid } from './DetailsForm';
import { DETAILS_ROW_H, detailsRowHeight } from './detailsRow';
import { GoalRow, RepeatEditor } from './RepeatEditor';
import { RoutineExceptions, RoutineGrid, RoutineNumbers, RoutinePause } from './RoutineHistory';

const ROW_H = DETAILS_ROW_H;
// r13-gk1 (N187 R9): 80 as the details' own time fields – at 72 „10:00“ in mono was 1 px wider than the field (it scrolled)
const TIME_W = 80;
/** The last minute of a day (a time ends by 23:59, Plan §5.2). */
const LAST_MINUTE = 23 * 60 + 59;

/** Web: marks for tests and the latency tool (`data-repeat` = the section, its state). */
function sectionMark(state: string): object {
  return Platform.OS === 'web' ? { dataSet: { repeat: state } } : {};
}

export interface RepeatSectionProps {
  theme: Theme;
  item: Item;
  touch: boolean;
  /** The panel stands open (useSettledAfterGlide): only then a request of the item menu opens the list or the editor. */
  settled: boolean;
  /** Scrolls the details so that the section stands in view (its top in the scroll content). */
  reveal: (y: number) => void;
  /** The details' content width: the editor's weekday rows stand from the first frame (r14-gf8). */
  width?: number;
}

/** The start of „Benutzerdefiniert …“: „Wöchentlich am <Tag>“ (Google's custom default). */
export function customDraft(item: Item, today: IsoDate): RepeatDraft {
  return draftOf(templatePattern('weekly', repeatTemplates(item, today)[0]?.pattern.from ?? today));
}

/**
 * The rows of „Nicht wiederholen ▾“ (WDH-09): the templates – one makes the series at once (one undo entry, the toast says so) – and
 * „Benutzerdefiniert …“ (`onCustom` with its start). r14-kl: one list for the details and the calendar's detail card.
 */
export function templateMenuRows(item: Item, today: IsoDate, onCustom: (draft: RepeatDraft) => void): ContextMenuItem[] {
  return [
    ...repeatTemplates(item, today).map((t) => ({ key: t.key, Icon: Repeat, label: t.label, onPress: () => void useAppStore.getState().createRecurrence(item.id, t.pattern) })),
    { key: 'custom', Icon: SlidersHorizontal, label: 'Benutzerdefiniert …', ruleBefore: true, onPress: () => onCustom(customDraft(item, today)) },
  ];
}

export function RepeatSection({ theme, item, touch, settled, reveal, width }: RepeatSectionProps) {
  const sid = item.recurrenceId;
  const sections = useAppStore((s) => (sid ? s.seriesSections.get(sid) : undefined));
  const today = useAppStore((s) => s.today);
  const [editing, setEditing] = useState<{ itemId: Id; draft: RepeatDraft } | undefined>(undefined);
  const [menuAt, setMenuAt] = useState<{ itemId: Id; rect: AnchorRect; el: HTMLElement | null } | undefined>(undefined);
  // r13-w4: the pause row open (its own button, or the item menu's „Pausieren …“)
  const [pauseFor, setPauseFor] = useState<Id | undefined>(undefined);
  const chipRef = useRef<View>(null);
  const top = useRef(0);
  const editor = editing?.itemId === item.id ? editing : undefined;
  const menuOpen = menuAt?.itemId === item.id;
  const routine = !!sid && !!sections;

  // the item menu's „Wiederholen …“ / „Wiederholung bearbeiten …“ (requirement 7): once the panel stands open
  const request = useRepeatRequest(useShallow((s) => (s.itemId === item.id ? s.mode : undefined)));
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  useEffect(() => {
    if (!settled || !request) return;
    // taken once: clearing it re-runs this effect, which then does nothing (no cleanup cancels the opening below)
    useRepeatRequest.getState().clear(item.id);
    reveal(top.current);
    if (routine && sections) {
      // r13-w4: the item menu's „Pausieren …“ opens the pause row; „Wiederholung bearbeiten …“ the editor
      // eslint-disable-next-line react-hooks/set-state-in-effect -- a request opens the pause row or the editor once
      if (request === 'pause') return void setPauseFor(item.id);
      const here = hereFor(item) ?? today;
      const draft = draftOfSeries(sections, here);
      if (draft) setEditing({ itemId: item.id, draft });
      return;
    }
    // r14-kl: the detail card's „Benutzerdefiniert …“ – the editor with its start (customDraft), as the list's own row
    if (request === 'custom') return void setEditing({ itemId: item.id, draft: customDraft(item, today) });
    // the list under its button once the scroll stands (the next frame)
    const id = item.id;
    requestAnimationFrame(() => {
      if (mounted.current) anchorOf(chipRef.current, (rect, el) => setMenuAt({ itemId: id, rect, el }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per request
  }, [settled, request, item.id]);

  const openCustom = (draft: RepeatDraft) => setEditing({ itemId: item.id, draft });
  const close = () => setEditing(undefined);

  // a new recurrence: the templates, or the editor with „Wöchentlich am <Tag>“ as its start (Google's custom default)
  const menuRows: ContextMenuItem[] = menuOpen ? templateMenuRows(item, today, openCustom) : [];

  const onDone = (result: Extract<DraftResult, { pattern: unknown }>) => {
    if (!routine) {
      void useAppStore
        .getState()
        .createRecurrence(item.id, result.pattern, { counts: result.counts, goal: result.goal })
        .then((done) => done && close());
      return;
    }
    if (!editor) return;
    const edit = ruleEditOfDraft(editor.draft, result.pattern);
    // nothing of the rule changed: no question (Robin N071 „Nur wo nötig“)
    if (!edit) return close();
    askRuleEdit(item.id, edit, 'Wiederholung geändert', { title: 'Wiederholung ändern?', onDone: (done) => done && close() });
  };

  const sectionState = editor ? 'edit' : routine ? 'routine' : 'none';
  // r14-dz (E45): the row „Wiederholen“ of the details' form – an ordinary item's choice „Nicht wiederholen ˅“ over the controls'
  // width, a routine's rule with „Ändern …“, while the editor is open what it edits; the editor and a routine's rows under the row.
  // Nachbesserung (R14-DZ-B1, -G1): they stand at the block's edge in the form's grid (useSubGrid) – their labels in the name
  // column, their controls at the controls' edge; only a wide piece that does not fit there takes the block's width
  const layout = useFormLayout();
  const rowH = detailsRowHeight(touch);
  const change = () => {
    if (!sections) return;
    const draft = draftOfSeries(sections, hereFor(item) ?? today);
    if (draft) openCustom(draft);
  };
  const summary = routine && sections ? seriesSummary(sections, today) : '';
  // R14-DZ-B3, -G2 (Anf. 4): „Ändern …“ under the rule where only that keeps the rule in one line
  const changeBelow = !!layout && !!summary && changePlace(Math.ceil(textWidth(summary, 'medium', TYPE.chip)), CHANGE_W, layout.control) === 'below';
  return (
    <View
      {...sectionMark(sectionState)}
      style={styles.repeat}
      onLayout={(e) => {
        top.current = e.nativeEvent.layout.y;
      }}
    >
      <FormRow theme={theme} name="Wiederholen">
        {editor ? (
          <View style={[styles.summaryRow, { minHeight: rowH }]}>
            <Text numberOfLines={2} style={[styles.summary, { fontFamily: FONT.ui, color: theme.c.ink }]}>
              {routine && sections ? seriesSummary(sections, today) : 'Benutzerdefiniert'}
            </Text>
          </View>
        ) : routine && sections ? (
          <View style={changeBelow ? styles.summaryBelow : [styles.summaryRow, { minHeight: rowH }]}>
            {/* below: the rule's one line on the name's middle line (FormRow), „Ändern …“ under it with its text at the rule's edge */}
            <Text {...(Platform.OS === 'web' ? { dataSet: { repeatsummary: '1' } } : {})} numberOfLines={2} style={[changeBelow ? [styles.summaryText, { paddingTop: (rowH - LINE.chip) / 2 }] : styles.summary, { fontFamily: FONT.ui, color: theme.c.ink }]}>
              {summary}
            </Text>
            <View style={changeBelow ? GHOST_ALIGN : null}>
              <Chip label="Ändern …" theme={theme} variant="ghost" height={rowH} onPress={change} webData={{ repeatchange: '1' }} />
            </View>
          </View>
        ) : (
          <Chip
            ref={chipRef}
            label="Nicht wiederholen"
            theme={theme}
            height={rowH}
            chevron
            spread
            fieldEdge
            popup={{ open: menuOpen }}
            accessibilityLabel="Wiederholen: nicht wiederholen"
            webData={{ repeatpick: '1' }}
            onPress={() => anchorOf(chipRef.current, (rect, el) => setMenuAt({ itemId: item.id, rect, el }))}
          />
        )}
      </FormRow>
      {editor ? (
        <RepeatEditor theme={theme} today={today} initial={editor.draft} isNew={!routine} event={isEvent(item)} onDone={onDone} onCancel={close} widthHint={width} />
      ) : routine && sections ? (
        <RoutineRows theme={theme} item={item} touch={touch} today={today} settled={settled} pauseOpen={pauseFor === item.id} onPauseOpen={(open) => setPauseFor(open ? item.id : undefined)} />
      ) : null}
      {menuOpen ? (
        <ContextMenu open anchor={{ button: menuAt.rect, align: 'start' }} onClose={() => setMenuAt(undefined)} label="Wiederholen" entries={menuRows} width={SUBMENU_WIDTH} returnTo={{ current: menuAt.el }} />
      ) : null}
    </View>
  );
}

/**
 * A recurrence's rows under its rule (requirement 3; r14-dz: the rule with „Ändern …“ is the form's row „Wiederholen“): the rule's
 * time, counting and goal (the kind: the head, r13-g8).
 */
interface RoutineRowsProps {
  theme: Theme;
  item: Item;
  touch: boolean;
  today: string;
  /** The panel stands open: the numbers, the grid, the exceptions and the pause row mount (r13-w4, Details-Latenz). */
  settled: boolean;
  pauseOpen: boolean;
  onPauseOpen: (open: boolean) => void;
}

/**
 * r14-dz Nachbesserung (R14-DZ-B1, -G1): under the form's row the routine's rows stand in the form's grid (useSubGrid) – „Uhrzeit“,
 * „wie oft“, „bis“, „danach“, the numbers and „Ausnahmen“ in the name column, their values at the controls' edge, „Als Routine
 * zählen“, „Ziel“ and „Pausieren …“ at that edge too; only the week's grid takes the block's width where it does not fit there.
 */
function RoutineRows({ theme, item, touch, today, settled, pauseOpen, onPauseOpen }: RoutineRowsProps) {
  const sid = item.recurrenceId!;
  const sections = useAppStore((s) => s.seriesSections.get(sid))!;
  const here = hereFor(item) ?? today;
  const shown = shownSection(sections, here);
  const counts = sections.some((r) => r.counts);
  const event = isEvent(item);
  const grid = useSubGrid();
  // r13-kb2 (KB2-E2): this week item's week skipped as a whole or after the end – said here, below the rule, in the words of the
  // card's today row (the card itself gets no line; R13-W4-B3)
  const weekNote = useRoutineNote(sid, item.week);
  return (
    <View style={styles.rows}>
      {weekNote ? (
        <Text {...(Platform.OS === 'web' ? { dataSet: { repeatweek: weekNote } } : {})} style={[styles.label, { fontFamily: FONT.ui, color: theme.c.ink2, marginLeft: grid.edge }]}>
          {ROUTINE_NOTE_TEXT[weekNote]}
        </Text>
      ) : null}
      {shown && patternTakesTime(shown) ? <RuleTime key={`${sid}|${shown.id}|${shown.start ?? ''}|${shown.end ?? ''}|${shown.timeRangeId ?? ''}`} theme={theme} item={item} start={shown.start ?? ''} end={shown.end ?? ''} rangeLabel={shown.timeRangeId ? useAppStore.getState().timeRanges.find((t) => t.id === shown.timeRangeId)?.name : undefined} /> : null}
      {!event ? (
        <View style={[styles.row, { marginLeft: grid.edge }]}>
          {/* r14-gf8 Nachbesserung (R14-GF8-G1): as high as the goal's chip and field under it – 44 at the touch */}
          <Chip label="Als Routine zählen" theme={theme} toggle active={counts} height={detailsRowHeight(touch)} webData={{ repeatcounts: '1' }} onPress={() => void useAppStore.getState().setRecurrenceFields(sid, { counts: !counts })} />
        </View>
      ) : null}
      {!event && counts && shown ? <SeriesGoal key={sid} theme={theme} seriesId={sid} today={today} from={seriesStart(sections)} goal={shown.goal} /> : null}
      {settled ? (
        <>
          {/* r13-w4 (W4 requirements 1 to 4): numbers of a routine, the grid (no checks at an appointment series), exceptions, pause */}
          {!event && counts ? <RoutineNumbers theme={theme} sections={sections} seriesId={sid} today={today} /> : null}
          {!event ? <RoutineGrid theme={theme} sections={sections} seriesId={sid} today={today} touch={touch} /> : null}
          <RoutineExceptions theme={theme} sections={sections} seriesId={sid} today={today} touch={touch} />
          <RoutinePause key={sid} theme={theme} sections={sections} seriesId={sid} today={today} open={pauseOpen} onOpen={onPauseOpen} />
        </>
      ) : null}
    </View>
  );
}

/**
 * The rule's time (W-E6: asks when it changes); both fields empty = without a time. One question per edit, when the focus leaves
 * both fields (R13-W3-B2): Enter only gives the focus up (the blur asks), nothing asks while a question is open or for the value
 * already asked – the window takes the focus and gives it back on closing, a second question would start that over and over.
 */
function RuleTime({ theme, item, start, end, rangeLabel }: { theme: Theme; item: Item; start: string; end: string; rangeLabel?: string }) {
  const [from, setFrom] = useState(start);
  const [to, setTo] = useState(end);
  const [error, setError] = useState('');
  const vonRef = useRef<TextInput>(null);
  const bisRef = useRef<TextInput>(null);
  /** The field that had the focus last (web: the window gives it back there). */
  const lastField = useRef<TextInput | null>(null);
  /** The value of the open question (`<from>|<to>`), until it closes. */
  const asked = useRef<string | undefined>(undefined);
  const focused = (ref: RefObject<TextInput | null>) => {
    lastField.current = ref.current;
  };
  const reset = () => {
    setFrom(start);
    setTo(end);
  };
  // the question closed (cancelled or run): the fields show the rule again – a changed rule mounts this anew with its value
  const settle = () => {
    asked.current = undefined;
    reset();
  };
  const ask = (time: Pick<Item, 'start' | 'end'>) => {
    const key = `${time.start ?? ''}|${time.end ?? ''}`;
    if (asked.current === key) return;
    asked.current = key;
    const returnTo = Platform.OS === 'web' ? (lastField.current as unknown as HTMLElement | null) : null;
    askTimeChange(item.id, time, { onCancel: settle, onDone: settle, returnTo });
  };
  const commit = () => {
    // a question is open (this one, or another): the blur its window caused asks nothing
    if (useRecurrenceAsk.getState().request) return;
    // untouched: nothing to ask (Robin N071 „Nur wo nötig“) – also with a time range, whose fields stand empty
    if (from === start && to === end) return setError('');
    const a = from.trim() ? normalizeTimeInput(from) : '';
    const b = to.trim() ? normalizeTimeInput(to) : '';
    if (a === null || b === null) return setError('Uhrzeit als HH:MM eingeben, z. B. 18:00.');
    if (!a && !b) {
      setError('');
      if (start || end || rangeLabel) ask({});
      return;
    }
    if (!a || !isHHMM(a)) return setError('Erst „Von“ eingeben.');
    const s = minutesOf(a);
    const e = b ? minutesOf(b) : s + useAppStore.getState().settings.defaultDurationMin;
    if (e - s < 15) return setError('Das Ende muss mindestens 15 Minuten nach dem Start liegen.');
    if (e > LAST_MINUTE) return setError('Eine Uhrzeit endet spätestens um 23:59.');
    const endText = `${String(Math.floor(e / 60)).padStart(2, '0')}:${String(e % 60).padStart(2, '0')}`;
    setError('');
    setFrom(a);
    setTo(endText);
    if (a === start && endText === end) return;
    ask({ start: a, end: endText });
  };
  // one question when the focus leaves both fields (web: the next focus is known after the blur)
  const onBlur = () => {
    setTimeout(() => {
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const active = document.activeElement;
        if (active && (active === (vonRef.current as unknown) || active === (bisRef.current as unknown))) return;
      }
      commit();
    }, 0);
  };
  const grid = useSubGrid();
  return (
    <View style={styles.timeBlock}>
      <View style={styles.line}>
        {/* r14-gf8 Nachbesserung (R14-GF8-G2, G4): the label in the column of the goal's „bis“ and „danach“, the fields 32 high
            with a mouse like every control of the details; r14-dz Nachbesserung (R14-DZ-B1, -G4): that column is the form's name
            column (useSubGrid), the fields in the form's text size and „→“ between them, as the form's row „Uhrzeit“ */}
        <Text style={[styles.label, { width: grid.label, fontFamily: FONT.ui, color: theme.c.ink2 }]}>Uhrzeit</Text>
        <View style={[styles.row, styles.fill]}>
          {/* Enter / Return: a single-line field gives the focus up (blurOnSubmit), the blur asks – no onSubmitEditing (R13-W3-B2) */}
          <Field ref={vonRef} theme={theme} mono center width={TIME_W} height={ROW_H} style={FORM_FIELD_TEXT} value={from} onChangeText={setFrom} onFocus={() => focused(vonRef)} onBlur={onBlur} onCancel={reset} placeholder={rangeLabel ? '' : '–'} accessibilityLabel="Uhrzeit der Wiederholung von" />
          <Text style={[styles.arrow, { fontFamily: FONT.mono, color: theme.c.muted }]}>→</Text>
          <Field ref={bisRef} theme={theme} mono center width={TIME_W} height={ROW_H} style={FORM_FIELD_TEXT} value={to} onChangeText={setTo} onFocus={() => focused(bisRef)} onBlur={onBlur} onCancel={reset} placeholder={rangeLabel ? '' : '–'} accessibilityLabel="Uhrzeit der Wiederholung bis" />
          {rangeLabel ? <Text style={[styles.label, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>{rangeLabel}</Text> : null}
        </View>
      </View>
      {error ? (
        <Text accessibilityLiveRegion="polite" style={[styles.label, { fontFamily: FONT.ui, color: theme.c.bad, marginLeft: grid.label + SUB_GAP }]}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

/** The series' start: the earliest section's (a goal's „bis“ cannot lie before it, G29-E1). */
function seriesStart(sections: readonly Recurrence[]): IsoDate {
  return sections.reduce((m, r) => (r.from < m ? r.from : m), sections[0].from);
}

/**
 * The goal of a routine (W-E5, no question): set when its number is typed, removed when switched off. r13-g29 (G29-E1): „bis“ is
 * a date picker's trigger – a pick writes at once (one setRecurrenceFields, one undo entry), nothing waits for a blur any more;
 * „Ohne Datum“ removes the day; nothing before today or the series' start can be picked. The fields follow the stored goal (an
 * undo, another device) without a remount, so the trigger the focus returns to after a pick stays the same element.
 */
function SeriesGoal({ theme, seriesId, today, from, goal }: { theme: Theme; seriesId: Id; today: IsoDate; from: IsoDate; goal?: RecurrenceGoal }) {
  const [on, setOn] = useState(!!goal);
  const [target, setTarget] = useState(String(goal?.target ?? 30));
  const [by, setBy] = useState<IsoDate | undefined>(goal?.by);
  const [at, setAt] = useState<RecurrenceGoalAt>(goal?.atGoal ?? 'continue');
  const [error, setError] = useState('');
  // the stored goal changed (this write, an undo, a sync): the fields show it (React's „adjust state on a prop change“)
  const stored = JSON.stringify(goal ?? null);
  const [shownStored, setShownStored] = useState(stored);
  if (shownStored !== stored) {
    setShownStored(stored);
    setOn(!!goal);
    setTarget(String(goal?.target ?? 30));
    setBy(goal?.by);
    setAt(goal?.atGoal ?? 'continue');
    setError('');
  }
  const write = (next: { on: boolean; target: string; by: IsoDate | undefined; at: RecurrenceGoalAt }) => {
    const s = useAppStore.getState();
    if (!next.on) {
      setError('');
      if (goal) void s.setRecurrenceFields(seriesId, { goal: undefined });
      return;
    }
    const n = Number(next.target);
    if (!Number.isInteger(n) || n < 1 || n > 999) return setError('Ziel muss 1–999 sein.');
    setError('');
    if (goal && goal.target === n && goal.by === next.by && goal.atGoal === next.at) return;
    void s.setRecurrenceFields(seriesId, { goal: { target: n, by: next.by, atGoal: next.at, since: goal?.since } });
  };
  const grid = useSubGrid();
  return (
    <View style={styles.timeBlock}>
      <GoalRow
        theme={theme}
        today={today}
        min={from > today ? from : today}
        on={on}
        onToggle={() => {
          const next = !on;
          setOn(next);
          write({ on: next, target, by, at });
        }}
        target={target}
        onTarget={setTarget}
        by={by}
        onBy={(v) => {
          setBy(v);
          write({ on, target, by: v, at });
        }}
        at={at}
        onAt={(v) => {
          setAt(v);
          write({ on, target, by, at: v });
        }}
        onCommit={() => write({ on, target, by, at })}
      />
      {error ? (
        <Text accessibilityLiveRegion="polite" style={[styles.label, { fontFamily: FONT.ui, color: theme.c.bad, marginLeft: grid.label + SUB_GAP }]}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

/** The ghost chip „Ändern …“ (size m: padding 10, frame 1, its label medium): its width beside the rule (changePlace). */
const CHANGE_W = Math.ceil(textWidth('Ändern …', 'medium', TYPE.chip)) + 2 * 10 + 2;

const styles = StyleSheet.create({
  // r14-dz: the form's row and, under it, the editor or a routine's rows
  repeat: { gap: 10 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  rows: { gap: 10 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  // R14-DZ-B3: the rule in its own line, „Ändern …“ under it
  summaryBelow: { gap: 2 },
  summary: { flex: 1, minWidth: 0, fontSize: TYPE.chip, lineHeight: LINE.chip },
  summaryText: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  label: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  // R14-DZ-B1: the routine's time „Uhrzeit [18:30] → [19:15]“ – its label in the grid's column (width from useSubGrid)
  line: { flexDirection: 'row', alignItems: 'center', gap: SUB_GAP },
  fill: { flex: 1, minWidth: 0 },
  // as ClockFields' „→“ in the form's row „Uhrzeit“
  arrow: { fontSize: TYPE.body, lineHeight: LINE.body },
  timeBlock: { gap: 6 },
});
