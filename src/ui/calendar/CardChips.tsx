// The rows of the calendar's detail card that change the item (r13-kd3, Auftrag runde13-los-m Paket KD3 requirement 8; KV-04,
// KD3-E1; Robin N069 „eigenes detailmenü vl nach unten aufklappend … wo dann alles vollständig ist“, N037 „solche sachen bitte
// erkennen und vereinheitlichen“) – chips instead of text, built from the details' parts and rules:
// - Wann: the day (or the week, „KW 41 · ohne Tag“) opens the date picker in „week or day“ – the details' stepper's rule
//   (itemPicks weekOrDayPatch); with a day the stage opens a menu „Ganztägig · <Bereiche> · Uhrzeit …“, „Uhrzeit …“ is the item
//   menu's (the panel opens at „Zeit“, Von–Bis stay there; KD3-E1).
// - Spalte · Fach: a menu of the visible columns (the hidden ones out, the item's own kept, as „Verschieben nach … › Spalte“) and
//   the column's compartments by the details' rules (columnPatch: one patch with the target cell's sort key, the label stays
//   stored; placeInSlot; a project column's stages with the ones it may not take dimmed, U8; none in „Wochentage“ and – r13-g22,
//   G22-E3, the chip then names the column only – none in „Heute“: the day says it, slotChoiceShown).
// - r13-kd7 (KD-E8 A): „Dauer“ beside them without a clock time; the stage of a range with something planned says its load
//   („Nachmittag · 2 h 30 von 4 h geplant“, the section's numbers: core/layout/rangeLoad).
// - r14-kg2 (ME14; Robin N319 „Warum habe ich da keine Trenner?“): the chips stand in the card's form (CardForm.tsx), each in a row
//   with its name left – „Spalte“, „Tag“, „Zeitangabe“ (with the „+“ of KO, StageRow), „Dauer“ („ohne“ without a value). They stay
//   the light chips with their signs, as wide as their words. Überholt: the wrapping row „Wann“ (WhenChips, core whenRowPlan).
// Each choice is one undo entry. The open menu or picker is this chip's own state – opening it renders neither the card nor the
// calendar; menu and picker lie over the card (role menu / dialog: a press there keeps the card, R13-U2-B1).

import { CalendarDays, Clock, Square, SquareDashed, Timer, TimerOff } from 'lucide-react-native';
import { type RefObject, useCallback, useMemo, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { cardLoadLabel } from '@/core/calendar/cardLoad';
import { shortHour, stageLabel, stageParts } from '@/core/calendar/stageText';
import { quickChoicesOf, type PickValue } from '@/core/domain/datePick';
import { DURATION_CHOICES, durationAmount, estimateLabel, estimateShown } from '@/core/domain/duration';
import { hiddenAsDone } from '@/core/domain/doneFilter';
import { dayLongLabel, minutesOf, weekLabel } from '@/core/domain/isoWeek';
import { allDayPlan } from '@/core/domain/itemActions';
import { beforeOf } from '@/core/domain/moveRules';
import { byOrderThenId } from '@/core/domain/order';
import { precisionOf } from '@/core/domain/placement';
import { effectiveSlotId, slotChoiceShown, slotModeOf, slotShownLabel, slotsOf } from '@/core/domain/slots';
import { isStageSource, stageLockOf, stageRange } from '@/core/domain/stages';
import type { Column, Id, Item, TimeRange } from '@/core/domain/types';
import { type AnchorRect, MENU_EDGE } from '@/core/layout/menuPlacement';
import { loadSentence, loadShown, rangeLoads } from '@/core/layout/rangeLoad';
import { haptics } from '@/platform/haptics';
import { swatchIcon } from '@/ui/app/menuParts';
import { anchorOf } from '@/ui/board/popupFocus';
import { Chip } from '@/ui/common/Chip';
import { CONTEXT_MENU_WIDTH, ContextMenu, type ContextMenuEntry, ContextMenuTitle } from '@/ui/common/ContextMenu';
import { DatePicker } from '@/ui/common/DatePicker';
import { DatePickerLayer } from '@/ui/common/DatePickerLayer';
import { RangeAdd, type RangeWindowHandle, RangeWindowHost } from '@/ui/inspector/RangeAdd';
import { type AppState, selectVisibleColumns, useAppStore } from '@/ui/state/appStore';
import { openDurationField, openTimeField, setItemDuration } from '@/ui/state/itemCommands';
import { busyDays, columnPatch, type ItemPick, weekOrDayPatch } from '@/ui/state/itemPicks';
import { weekLocked } from '@/ui/state/recurrenceSlice';
import { TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { rememberCreateColumn } from './createFlow';
import { wantDetailsPanel } from './detailCardState';
import { routineDaysOf } from './routineDays';

/** Height of a chip in the card (mouse; at the touch the button stays 44 px) – as the label chips below. */
export const CARD_CHIP_H = 28;
/** Height of a group's head in a menu (the view menu's title rows). */
const MENU_TITLE_H = 26;

/** The gap between the time chip and its „+“. */
const PLUS_GAP = 2;

/** The day chip's words. */
const dayLabelOf = (item: Item): string => (item.date ? dayLongLabel(item.date) : `${weekLabel(item.week)} · ohne Tag`);
/** The duration chip's words: beside its name „Dauer“ the chip says „ohne“ without a value (ANFORDERUNGEN 26). */
const durationLabelOf = (item: Item): string => {
  const current = estimateShown(item);
  return current === undefined ? 'ohne' : estimateLabel(current);
};

/** One change of the card as one undo entry (the item as it is now). */
function applyPick(id: Id, pick: ItemPick | undefined): void {
  const item = useAppStore.getState().items[id];
  if (!pick || !item) return;
  void useAppStore.getState().applyAction(pick.label, [{ itemId: id, before: beforeOf(item, pick.after), after: pick.after }], pick.toast);
}

/** An open menu or picker of one chip: where its chip stood, (web) the element the focus goes back to. */
interface Opened {
  itemId: Id;
  rect: AnchorRect;
  el: HTMLElement | null;
}

/** The chip's open window for this item (another item in the same card drops it). */
function useOpened(itemId: Id) {
  const [opened, setOpened] = useState<Opened | null>(null);
  const ref = useRef<View>(null);
  const shown = opened?.itemId === itemId ? opened : null;
  const open = useCallback(() => anchorOf(ref.current, (rect, el) => setOpened({ itemId, rect, el })), [itemId]);
  const close = useCallback(() => setOpened(null), []);
  return { ref, shown, open, close };
}

/**
 * „Zeitangabe“ (r14-kg2, ME14 requirement 6): the time chip (its menu „Ganztägig · <Bereiche> · Uhrzeit …“) and, while a time range
 * is chosen, the „+“ of KO beside it (RangeAdd, r14-ko KE4; `panel` – the card, the window stands beside it). The row is at most the
 * controls' width: the range's name gives way, the „+“ stays whole.
 */
export function StageRow({ item, theme, timeRanges, panel }: { item: Item; theme: Theme; timeRanges: readonly TimeRange[]; panel: RefObject<View | null> }) {
  const plus = precisionOf(item) === 2;
  const rangeHost = useRef<RangeWindowHandle | null>(null);
  return (
    <View style={styles.stage}>
      <View style={styles.stageChip}>
        <StageChip item={item} theme={theme} timeRanges={timeRanges} />
      </View>
      {plus ? (
        // the 44-px target of the touch over the face's 28: it reaches into the gaps around it
        <View style={styles.plus}>
          <RangeAdd theme={theme} itemId={item.id} host={rangeHost} size={CARD_CHIP_H} />
        </View>
      ) : null}
      <RangeWindowHost key={`ranges-${item.id}`} ref={rangeHost} itemId={item.id} panel={panel} onPick={(p) => applyPick(item.id, p)} />
    </View>
  );
}

/** r13-kd7: „Dauer“ – the estimate („~1 h“) or „ohne“; its menu „Ohne Dauer · 15 min … 2 h · Eigene …“. */
export function DurationChip({ item, theme }: { item: Item; theme: Theme }) {
  const { ref, shown, open, close } = useOpened(item.id);
  const id = item.id;
  const current = estimateShown(item);
  const own = current !== undefined && !DURATION_CHOICES.includes(current);
  const entries = useMemo<ContextMenuEntry[]>(() => {
    if (!shown) return [];
    return [
      { key: 'none', Icon: TimerOff, label: 'Ohne Dauer', checked: current === undefined, onPress: () => void setItemDuration(id, undefined) },
      ...DURATION_CHOICES.map((m) => ({ key: `d-${m}`, Icon: Timer, label: durationAmount(m), checked: current === m, onPress: () => void setItemDuration(id, m) })),
      {
        key: 'own',
        Icon: Timer,
        label: 'Eigene …',
        hint: own && current !== undefined ? durationAmount(current) : undefined,
        checked: own,
        ruleBefore: true,
        onPress: () => {
          wantDetailsPanel();
          openDurationField(id);
        },
      },
    ];
  }, [shown, current, own, id]);
  const label = durationLabelOf(item);
  return (
    <>
      <Chip
        ref={ref}
        label={label}
        theme={theme}
        height={CARD_CHIP_H}
        glyph={(c) => <Timer size={14} color={c} />}
        glyphSize={14}
        chevron
        popup={{ open: !!shown }}
        accessibilityLabel={current === undefined ? 'Dauer: keine' : `Dauer: etwa ${durationAmount(current)}`}
        onPress={open}
      />
      <ContextMenu open={!!shown} anchor={shown ? { button: shown.rect } : undefined} onClose={close} label="Dauer" entries={entries} returnTo={ref} />
    </>
  );
}

export function DayChip({ item, theme }: { item: Item; theme: Theme }) {
  const { ref, shown, open, close } = useOpened(item.id);
  const today = useAppStore((s) => s.today);
  const id = item.id;
  const pick = useCallback(
    (v: PickValue) => {
      close();
      haptics.tick();
      const cur = useAppStore.getState().items[id];
      if (cur) applyPick(id, weekOrDayPatch(cur, v));
    },
    [id, close],
  );
  // read once per opening (and per month inside it), never subscribed
  const marks = useMemo(() => (shown ? busyDays(shown.itemId) : undefined), [shown]);
  const label = dayLabelOf(item);
  return (
    <>
      <Chip
        ref={ref}
        label={label}
        theme={theme}
        height={CARD_CHIP_H}
        glyph={(c) => <CalendarDays size={14} color={c} />}
        glyphSize={14}
        chevron
        popup={{ open: !!shown, kind: 'dialog' }}
        accessibilityLabel={`Tag oder Woche: ${label}`}
        onPress={open}
      />
      {shown ? (
        <DatePickerLayer anchor={shown.rect} title="Wann" label="Tag oder Woche wählen" onClose={close} returnTo={shown.el} quick={quickChoicesOf('weekOrDay', { today }).map((c) => c.label)}>
          <DatePicker mode="weekOrDay" today={today} value={item.date} week={item.week} quick="weekOrDay" marks={marks} onPick={pick} onClose={close} />
        </DatePickerLayer>
      ) : null}
    </>
  );
}

/**
 * r13-kd7 (KV-09, KD7 requirement 6): the load of the item's range on its day, as its section counts it (rangeLoads) – the same
 * items: the visible columns, done ones hidden where the calendar hides them, the routine days of the week. Per store change, a
 * text: the card renders only when the words change.
 */
function rangeLoadText(s: AppState, item: Pick<Item, 'date' | 'week' | 'timeRangeId' | 'start'>, spoken: boolean): string {
  if (!item.date || !item.timeRangeId || item.start) return '';
  const range = s.timeRanges.find((r) => r.id === item.timeRangeId);
  if (!range) return '';
  const visible = new Set(selectVisibleColumns(s).map((c) => c.id));
  const day: Item[] = [];
  const add = (it: Item) => void (it.date === item.date && visible.has(it.columnId) && !(s.settings.hideDone && hiddenAsDone(it)) && day.push(it));
  for (const it of Object.values(s.items)) add(it);
  for (const it of routineDaysOf(s, [item.week]).byDate.get(item.date) ?? []) add(it);
  const load = rangeLoads(day, [{ id: range.id, fromMin: minutesOf(range.from), toMin: minutesOf(range.to) }])[0];
  if (!loadShown(load)) return '';
  if (spoken) return `${range.name}, ${loadSentence(load, true)}`;
  // the sentence where it fits the chip beside the name column whole, else the section's short form („Nachmittagsschicht · 2 h 30 /
  // 4 h“) – never cut (core cardLoadLabel, 160 px)
  return cardLoadLabel(range.name, load, TYPE.chip);
}

/**
 * R14-KW-G4: the menu „Zeit“ of the card 25 px wider than a menu's default – the check's column (r14-kw) took that from every name;
 * never wider than the window less its edges.
 */
const WANN_MENU_WIDTH = CONTEXT_MENU_WIDTH + 25;

export function StageChip({ item, theme, timeRanges }: { item: Item; theme: Theme; timeRanges: readonly TimeRange[] }) {
  const { ref, shown, open, close } = useOpened(item.id);
  const { width: vw } = useWindowDimensions();
  const id = item.id;
  const precision = precisionOf(item);
  // r13-kd7: a range with something planned says how full it is („Nachmittag · 2 h 30 von 4 h geplant“), else its bounds
  const load = useAppStore((s) => rangeLoadText(s, item, false));
  const spokenLoad = useAppStore((s) => rangeLoadText(s, item, true));
  const label = load || stageLabel(item, timeRanges);
  // r14-gf8: the name gives way, its bounds or its load stay whole
  const parts = stageParts(item, timeRanges, load);
  const entries = useMemo<ContextMenuEntry[]>(() => {
    if (!shown) return [];
    const ranges = [...timeRanges].sort(byOrderThenId);
    return [
      { key: 'allday', Icon: CalendarDays, label: 'Ganztägig', checked: precision === 1, onPress: () => applyPlanOf(id) },
      ...ranges.map((tr) => ({
        key: `range-${tr.id}`,
        Icon: Clock,
        label: tr.name,
        // R13-KD3-B6: the span as short as the chip says it („13–17“) – „13:00–17:00“ cut the name („Nachmittagssch…“);
        // R14-SCHLUSS-N1: it stands whole (`trail`), a name too long for the rest gives way
        trail: `${shortHour(tr.from)}–${shortHour(tr.to)}`,
        checked: precision === 2 && item.timeRangeId === tr.id,
        onPress: () => void useAppStore.getState().moveItem(id, { kind: 'timeRange', timeRangeId: tr.id }),
      })),
      // „Uhrzeit …“ (once in the item menu, since r14-mw only here): a clock time where it has none, the panel open at „Von“ (the card closes with it)
      {
        key: 'time',
        Icon: Clock,
        label: 'Uhrzeit …',
        hint: precision === 3 && item.start && item.end ? `${item.start}–${item.end}` : undefined,
        checked: precision === 3,
        ruleBefore: true,
        onPress: () => {
          wantDetailsPanel();
          void openTimeField(id);
        },
      },
    ];
  }, [shown, timeRanges, precision, id, item.timeRangeId, item.start, item.end]);
  return (
    <>
      <Chip
        ref={ref}
        label={parts.name}
        trail={parts.trail}
        theme={theme}
        height={CARD_CHIP_H}
        // r14-ko: in a box of its own – only the name gives way, never the symbol (a long name shrank it in the web)
        glyph={(c) => (
          <View style={styles.symbol}>
            <Clock size={14} color={c} />
          </View>
        )}
        glyphSize={14}
        chevron
        popup={{ open: !!shown }}
        accessibilityLabel={`Zeit: ${spokenLoad || label}`}
        onPress={open}
      />
      <ContextMenu open={!!shown} anchor={shown ? { button: shown.rect } : undefined} onClose={close} label="Zeit" entries={entries} returnTo={ref} width={Math.min(WANN_MENU_WIDTH, vw - 2 * MENU_EDGE)} />
    </>
  );
}

function applyPlanOf(id: Id): void {
  const item = useAppStore.getState().items[id];
  const plan = item ? allDayPlan(item) : undefined;
  if (plan) applyPick(id, { label: plan.label, after: plan.patch, toast: false });
}

/**
 * „Spalte“: the column with its swatch; its menu (the list of today) changes the column and the compartment. r14-kg2 (ME14): where the
 * compartment has a row of its own („Stufe“, „Fach“: slotChoiceShown) the chip names the column only, else „Spalte · Fach“ as before.
 */
export function PlaceChip({ item, column, theme }: { item: Item; column: Column; theme: Theme }) {
  const { ref, shown, open, close } = useOpened(item.id);
  const id = item.id;
  const columns = useAppStore((s) => (shown ? s.columns : undefined));
  const hidden = useAppStore((s) => (shown ? s.settings.hiddenColumnIds : undefined));
  const pointsLocked = useAppStore((s) => !!shown && isStageSource(column) && weekLocked(s, item));
  const slots = slotsOf(column);
  const mode = slotModeOf(column);
  // r13-g22 (G22-E3): in „Heute“ only the column – the day says it (no compartment in the label, none in the menu)
  const slotId = mode === 'today' ? undefined : effectiveSlotId(item, column);
  const slot = slotId ? slots.find((s) => s.id === slotId) : undefined;
  const choice = slotChoiceShown(column);
  const label = slot && !choice ? `${column.name} · ${slotShownLabel(slot, mode)}` : column.name;
  const entries = useMemo<ContextMenuEntry[]>(() => {
    if (!shown || !columns) return [];
    const off = new Set(hidden ?? []);
    const rows: ContextMenuEntry[] = [...columns]
      .sort(byOrderThenId)
      .filter((c) => !off.has(c.id) || c.id === item.columnId)
      .map((c) => ({
        key: `col-${c.id}`,
        Icon: swatchIcon(theme.cat(c.colorKey)),
        label: c.name,
        checked: c.id === item.columnId,
        onPress: () => {
          const cur = useAppStore.getState().items[id];
          // r13-kd4 (KD4-E2): the next new item of the calendar goes into this column
          rememberCreateColumn(c.id);
          if (cur) applyPick(id, columnPatch(cur, c.id));
        },
      }));
    // the compartments of the column (the details' „Fach“ / „Stufe“): not in „Wochentage“ and „Heute“, there the day says it
    // (r13-u7, r13-g22)
    if (choice) {
      const stages = isStageSource(column);
      const [lo, hi] = stages ? stageRange(slots.length, stageLockOf(item, pointsLocked)) : [0, slots.length];
      const current = slotId ?? null;
      const put = (to: Id | null) => () => {
        if (to !== current) void useAppStore.getState().placeInSlot(id, to);
      };
      rows.push({ key: 'slots-title', block: <ContextMenuTitle text={stages ? 'Stufe' : 'Fach'} />, height: MENU_TITLE_H, ruleBefore: true });
      if (!stages) rows.push({ key: 'slot-none', Icon: SquareDashed, label: 'Allgemein', checked: current === null, onPress: put(null) });
      slots.forEach((sl, i) => rows.push({ key: `slot-${sl.id}`, Icon: Square, label: sl.label, checked: current === sl.id, onPress: stages && (i < lo || i > hi) ? undefined : put(sl.id) }));
    }
    return rows;
  }, [shown, columns, hidden, item, id, theme, slots, choice, column, slotId, pointsLocked]);
  return (
    // a row: the chip as wide as its label (in the card's column it would stretch), at most the row's width – Nacharbeit Los 1.1-M
    // (waechter-voll „Interessen, Projekte und Weiterbildung“): beside the name column a long column's name ends in „…“ instead of
    // reaching 61 px over the card's edge; the menu and the screen reader say it whole
    <View style={styles.place}>
      <Chip ref={ref} label={label} theme={theme} height={CARD_CHIP_H} color={theme.cat(column.colorKey)} chevron popup={{ open: !!shown }} accessibilityLabel={`Spalte: ${label}`} onPress={open} />
      <ContextMenu open={!!shown} anchor={shown ? { button: shown.rect } : undefined} onClose={close} label="Spalte und Fach" entries={entries} returnTo={ref} />
    </View>
  );
}

const styles = StyleSheet.create({
  place: { flexDirection: 'row', maxWidth: '100%' },
  // r14-ko: the time chip with its „+“ – together at most the row's width, the chip's name gives way first
  stage: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', maxWidth: '100%' },
  stageChip: { flexShrink: 1, minWidth: 0 },
  symbol: { flexShrink: 0 },
  plus: { width: CARD_CHIP_H, marginLeft: PLUS_GAP, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
});
