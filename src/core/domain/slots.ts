// Compartments („Fächer“) of a column (r12s/p13; Robin N038 point 6: „in kategorie spalte anlegbar ordung: im extremfall will er
// seine 5 arbeitstage (mo, di,...) anlegen also dann je in einer woche 5 kästcehn“; N042 „einfach so machen wie ich beschrieben
// habe“). A column holds an ordered list of compartments; every cell of the column shows them as frames, in every week, and
// cards without a compartment stand below them. A label that names a weekday („Mo“, „Dienstag“ …) binds the compartment to
// that day: dropping a card there sets its date to that day of the week, and a dated card stands in the compartment of its
// weekday by itself.
//
// Model (decision of the build, documented in docs/nachweise/runde12/p13/README.md): WHERE a card stands is derived, not
// stored twice – `effectiveSlotId` reads the explicit `Item.slotId` (kept only where the date does not already say it) and
// the date. So creating „Mo–Fr“ needs no write to any item (dated cards move in by themselves), a calendar drop to another day
// moves the card into that day's compartment or out of a bound one without a second rule, and a reference to a compartment the
// column no longer has (sync, undo of a removal) simply means „none“. The patches below keep the stored form canonical and
// make every change land where the user put the card: after `slotDropPatch`, `effectiveSlotId` is exactly the target.
// Pure TypeScript, deterministic (Plan §4.3 rules 4–5).
//
// Kinds of compartments (r13-u5w1, U5 requirement 2; FT §9; ADR 0011 „wo ein Kasterl steht, wird abgeleitet“): a column carries
// `slotMode` 'weekdays' or 'stages', absent = „Eigene“. slotModeOf reads an old column without the field whose compartments all
// hang on days as 'weekdays' (no data rebuild; mixed ones stay „Eigene“ with their old bindings). „Eigene“ and 'weekdays' share
// the rule above. In 'stages' the compartments are the stages of a project: a done task stands in the last stage, any other item
// in its stored stage, else in the first – an appointment never in the last (U-E12, ADR 0011). Every caller hands the column
// (SlotSource), so the kind and the item's `doneAt` and `kind` take part in the one derivation; a plain list of compartments
// stands for a column without `slotMode` (tests and old callers).
//
// The kind „Wochentage“ (r13-u7; Robin N061 V334 „Wochentage mit eindeutigem Datum“, FT §2.2): the days are switched on (Mo to So,
// fixed order), each compartment is bound to its day and named by it (daySlot); the frame shows the row's date („Mi 28.“,
// slotFrameLabel). „Eigene“ (FT §2.1): a new or renamed compartment never binds a day, whatever its name says (plainSlot); old
// compartments keep their binding (slotModeOf). A change of the kind keeps every date and time (slotKindPatches): a card stays in
// its compartment where the new kind allows it, else it stands where its date puts it. A column without compartments carries no
// kind (storedSlotMode). r13-g2: a change of the kind never ends without compartments – „Wochentage“ without a day that comes along
// begin with Mo–Fr (planSlotKind); only removing the last compartment leaves a column without kind.
//
// The kind „Heute“ (r13-g17, G17-E2; Robin N083 V390 „hat ein fach dass heute hat aber als echten tag“): `slotMode` 'today' with
// exactly one compartment „Heute“ without a weekday (columnSlotErrors). r13-g18 (G18-E1 to E3; N085 „ergibt nur in akuteller woche
// sinn“, N096 V414/V415): which cards stand in it is derived like the stages from `doneAt` – from the date and `today`, a view field
// of the source (SlotColumn.today, never stored): a card of today's week stands in „Heute“ when it carries today's date or is an
// open task (no appointment, no `doneAt`) dated earlier that week (todaySince: „seit Mo“); everything else in „Allgemein“. Only the
// cell of today's week has the compartment (cellSlotSource); on Monday „Heute“ starts empty, open cards of last week stay in their
// week (G18-E1a). No `slotId` is ever stored for it and no date changes by itself – a new day only reads anew. Without `today` a
// „Heute“ column has no compartment anywhere (safe, without „Heute“). Dropping into „Heute“ sets today's date (time stays), out of
// it into „Allgemein“ of the same cell takes date and time (G18-E2); a change of the kind keeps every date and time (G18-E3).

import { keptDuration } from './duration';
import { isoWeekday, isoWeekOf, WEEKDAYS_SHORT, weekDays } from './isoWeek';
import { SLOT_LABEL_MAX_CHARS, SLOTS_MAX, STAGES_MAX, STAGES_MIN } from './limits';
import { applyPatch, beforeOf, moveToCell } from './moveRules';
import { TODAY_NAME } from './nearDay';
import { compareBySortKey, keysBelow } from './sortKeys';
import { type Column, type ColumnSlot, COLUMN_SLOT_MODES, type ColumnSlotMode, type Id, type IsoDate, type IsoWeek, type Item, type Millis, type Patch, type Weekday } from './types';

/** How a column's compartments work: „Eigene“ ('free', as before), weekdays or the stages of a project. */
export type SlotModeView = 'free' | ColumnSlotMode;

/**
 * A column as the derivation reads it. r13-g18 (G18-E1): `today` – the local day the view shows – travels along as a view field,
 * never stored; only a „Heute“ column reads it (without it that column has no compartment anywhere).
 */
export type SlotColumn = Pick<Column, 'slots' | 'slotMode'> & { today?: IsoDate };

/** A column with its id, as the plans over its cards read it (kind change, removal, rename). */
export type SlotColumnWithId = Pick<Column, 'id'> & SlotColumn;

/**
 * Where the compartments come from: the column (with its kind – every caller of the app hands it, U5 requirement 2), a plain list
 * (a column without `slotMode`), or nothing (no column: no compartments).
 */
export type SlotSource = SlotColumn | readonly ColumnSlot[] | undefined;

/**
 * The item fields the derivation reads: compartment, date, and since r13-u5w1 done and kind (stages); r13-g18 the week where it is
 * known („Heute“ holds only cards of today's week).
 */
export type SlotItem = Pick<Item, 'slotId' | 'date' | 'doneAt' | 'kind'> & Partial<Pick<Item, 'week'>>;

function isSlotList(source: SlotSource): source is readonly ColumnSlot[] {
  return Array.isArray(source);
}

/**
 * The name of the one compartment of a „Heute“ column (G17-E2) – stored with the column, so it never changes; r14-gf9 (K17): the
 * same word as the meta line's „heute“ (core/domain/nearDay TODAY_NAME), one spelling.
 */
export const TODAY_SLOT_LABEL = TODAY_NAME;

/** The one compartment of a „Heute“ column: no weekday, the name „Heute“ (G17-E2). */
export function todaySlot(id: Id): ColumnSlot {
  return { id, label: TODAY_SLOT_LABEL };
}

/** Name of a new compartment of „Eigene“ (G2-E1; the editor focuses and selects it: typing replaces it). */
export const NEW_SLOT_LABEL = 'Neues Fach';

/**
 * Does the card stand in „Heute“ (G18-E1)? Only in today's week (its week where known, and its date): with today's date, or as an
 * open task – no appointment, no `doneAt` – with an earlier date of that week. On Monday nothing earlier counts (G18-E1a).
 */
function inToday(item: SlotItem, today: IsoDate | undefined): boolean {
  if (today === undefined || item.date === undefined) return false;
  if (item.week !== undefined && item.week !== isoWeekOf(today)) return false;
  if (item.date === today) return true;
  return item.date < today && item.kind !== 'event' && item.doneAt === undefined && isoWeekOf(item.date) === isoWeekOf(today);
}

/**
 * „seit Mo“ (G18-E1, G21-E2): the weekday of an open task's earlier date that keeps it in „Heute“; undefined for every other card
 * (today's own, done, an appointment, another week, no date).
 */
export function todaySince(item: SlotItem, today: IsoDate | undefined): Weekday | undefined {
  if (today === undefined || item.date === undefined || item.date >= today) return undefined;
  return inToday(item, today) ? (isoWeekday(item.date) as Weekday) : undefined;
}

/**
 * The frame name of „Heute“ (G21-E1): „Heute · Mi 4.“ – today's short weekday and day of the month; without `today` the widest
 * such name („Heute · Mi 00.“, a least height counts on it).
 */
export function todayFrameLabel(today?: IsoDate): string {
  if (today === undefined) return `${TODAY_NAME} · Mi 00.`;
  return `${TODAY_NAME} · ${WEEKDAYS_SHORT[isoWeekday(today) - 1]} ${Number(today.slice(8, 10))}.`;
}

/** Cell source of the cells without compartments (another week of a „Heute“ column). */
const NO_SLOTS: readonly ColumnSlot[] = [];

/**
 * The source of the cell of `week` (G18-E1, G21-E1): a „Heute“ column has its compartment only in the cell of today's week – every
 * other cell, and every cell without `today`, is a cell without compartments; every other kind has its compartments in every week.
 */
export function cellSlotSource(source: SlotSource, week: IsoWeek): SlotSource {
  if (source === undefined || isSlotList(source) || slotModeOf(source) !== 'today') return source;
  return source.today !== undefined && isoWeekOf(source.today) === week ? source : NO_SLOTS;
}

/**
 * A whole column with the view field `today` (G18-E1) where it reads it – a „Heute“ column (a new object only there); every other
 * column, and every column without `today`, is itself. For views that hand whole columns along (the phone's pages, r13-g22); the
 * field is never stored.
 */
export function withTodayView<C extends SlotColumn>(column: C, today: IsoDate | undefined): C {
  return today === undefined || column.slotMode !== 'today' || column.today === today ? column : { ...column, today };
}

/**
 * Do the details and the detail card offer the column's compartments as a choice (chips „Fach“, the menu of „Spalte · Fach“)? Only
 * where it has some and its kind is neither „Wochentage“ (r13-u7) nor „Heute“ (r13-g22, G22-E3): there the day says it.
 */
export function slotChoiceShown(column: SlotColumn | undefined): boolean {
  if (column === undefined || slotsOf(column).length === 0) return false;
  const mode = slotModeOf(column);
  return mode !== 'weekdays' && mode !== 'today';
}

/**
 * The kind of a column's compartments (U5 requirement 2): its `slotMode`; without it 'weekdays' when it has compartments and all
 * hang on a day, else 'free' („Eigene“ – also a mixed column, until it is edited).
 */
export function slotModeOf(column: SlotColumn | undefined): SlotModeView {
  if (!column) return 'free';
  if (column.slotMode !== undefined && (COLUMN_SLOT_MODES as readonly unknown[]).includes(column.slotMode)) return column.slotMode;
  const slots = column.slots ?? [];
  return slots.length > 0 && slots.every((s) => s.weekday !== undefined) ? 'weekdays' : 'free';
}

/** Compartments and kind of a source; for „Heute“ also `today`. */
function contextOf(source: SlotSource): { slots: readonly ColumnSlot[]; mode: SlotModeView; today?: IsoDate } {
  if (source === undefined) return { slots: [], mode: 'free' };
  // a plain list reads as a column without slotMode (no copy: this runs for every card of every cell)
  if (isSlotList(source)) return { slots: source, mode: slotModeOf({ slots: source as ColumnSlot[] }) };
  const mode = slotModeOf(source);
  // r13-g18 (G18-E1): without today a „Heute“ column has no compartment anywhere – its kind stays (nothing is stored for it)
  if (mode === 'today') return { slots: source.today === undefined ? NO_SLOTS : (source.slots ?? NO_SLOTS), mode, today: source.today };
  return { slots: source.slots ?? [], mode };
}

/** The compartments of a source (none = empty list). */
export function slotListOf(source: SlotSource): readonly ColumnSlot[] {
  return contextOf(source).slots;
}

/** Is a done task in a project column (the last stage)? An appointment is never done (U-E10). */
const isDoneTask = (item: Pick<Item, 'doneAt' | 'kind'>) => item.doneAt !== undefined && item.kind !== 'event';

/**
 * The stage an item stands in (U-E12, ADR 0011): a done task in the last; any other item in its stored stage when that is not
 * the last, else in the first. So a task that is checked again goes back to where it was, and an appointment never stands in
 * „erledigt“.
 */
function stageOf(item: SlotItem, slots: readonly ColumnSlot[]): Id {
  const last = slots[slots.length - 1];
  if (isDoneTask(item)) return last.id;
  const own = item.slotId === undefined ? undefined : slots.find((s) => s.id === item.slotId);
  return own && own.id !== last.id ? own.id : slots[0].id;
}

/**
 * The stored stage that gives `target` (canonical): a stage between the first and the last; with `done` (the task is done) also the
 * first – its way back (r13-u8, Frühprüfung R13-U8-B1: a task checked in „Plan“ goes back to „Plan“ when it is opened again). The
 * last is never stored (it comes from `doneAt`), the first never while the task is open (it is the default).
 */
export function storedStage(slots: readonly ColumnSlot[], target: Id | undefined, done = false): Id | undefined {
  const i = target === undefined ? -1 : slots.findIndex((s) => s.id === target);
  return (i > 0 || (done && i === 0)) && i < slots.length - 1 ? target : undefined;
}

/** The stage a card stands in now in a project column (the derivation); undefined for any other column. */
export function stageIdOf(item: SlotItem, source: SlotSource): Id | undefined {
  const { slots, mode } = contextOf(source);
  return mode === 'stages' && slots.length > 0 ? stageOf(item, slots) : undefined;
}

/** Longest label (characters); the frame shows it small on its left side. */
export const SLOT_LABEL_MAX = SLOT_LABEL_MAX_CHARS; // single source: limits.ts
/** Most compartments of one column (Mo–So is 7; a few more for own ones). */
export const MAX_SLOTS = SLOTS_MAX;

const WEEKDAY_NAMES: readonly (readonly string[])[] = [
  ['mo', 'montag'],
  ['di', 'dienstag'],
  ['mi', 'mittwoch'],
  ['do', 'donnerstag'],
  ['fr', 'freitag'],
  ['sa', 'samstag', 'sonnabend'],
  ['so', 'sonntag'],
];

const WEEKDAY_LONG: readonly string[] = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

/** Full name of a weekday („Montag“ … „Sonntag“): the rename question names the new day with it (requirement 9b). */
export function weekdayName(wd: Weekday): string {
  return WEEKDAY_LONG[wd - 1];
}

/**
 * Weekday a label names, or undefined: the German short form or the full name (as the app writes them, WEEKDAYS_SHORT), any
 * case, surrounding blanks and one trailing dot ignored – „Mo“, „mo.“, „Montag“, „ DIENSTAG “. Nothing else counts („Montag 2“,
 * „Mon“, „Monday“ are ordinary compartments): a compartment only binds a date when its name says the day plainly.
 */
export function weekdayFromLabel(label: string): Weekday | undefined {
  const key = label.trim().replace(/\.$/, '').trim().toLowerCase();
  for (let i = 0; i < WEEKDAY_NAMES.length; i++) if (WEEKDAY_NAMES[i].includes(key)) return (i + 1) as Weekday;
  return undefined;
}

/**
 * A compartment with this label; its weekday comes from the label (and is kept as data from then on). The rule before r13-u7 – the
 * editor no longer takes it (U7 requirement 4: „Eigene“ takes plainSlot, „Wochentage“ daySlot); old data and tests build with it.
 */
export function makeSlot(id: Id, label: string): ColumnSlot {
  const text = label.trim();
  const weekday = weekdayFromLabel(text);
  return weekday === undefined ? { id, label: text } : { id, label: text, weekday };
}

/** A compartment of the kind „Eigene“ (U7 requirement 4): its name binds no day, also „Mo“ or „Dienstag“. */
export function plainSlot(id: Id, label: string): ColumnSlot {
  return { id, label: label.trim() };
}

/** A compartment of the kind „Wochentage“ (U7 requirement 2): bound to its day, named by it („Mi“ – the name comes by itself). */
export function daySlot(id: Id, weekday: Weekday): ColumnSlot {
  return { id, label: WEEKDAYS_SHORT[weekday - 1], weekday };
}

/** Every weekday in the fixed order Mo–So (the switches of „Wochentage“). */
export const ALL_WEEKDAYS: readonly Weekday[] = [1, 2, 3, 4, 5, 6, 7];

/** The days a template names, in order („Mo–Fr“ = 1–5, „Mo–So“ = 1–7). */
export function templateDays(template: SlotTemplate): Weekday[] {
  return SLOT_TEMPLATES[template].map((label) => weekdayFromLabel(label) as Weekday);
}

/** The days the compartments are bound to, distinct, in Mo–So order (which switches of „Wochentage“ are on). */
export function slotWeekdays(slots: readonly ColumnSlot[]): Weekday[] {
  return ALL_WEEKDAYS.filter((wd) => slots.some((s) => s.weekday === wd));
}

/**
 * The compartments of a „Wochentage“ column with exactly `days` (U7 requirement 2): one per day in the fixed order Mo–So, each
 * named by its day; a day that has a compartment keeps it (its id – and with it its cards), a new day takes `newId()`. Compartments
 * without a day go (only an old mixed column has them; the caller asks when they hold cards).
 */
export function weekdaySlotsFor(existing: readonly ColumnSlot[], days: readonly Weekday[], newId: () => Id): ColumnSlot[] {
  const want = new Set(days);
  return ALL_WEEKDAYS.filter((wd) => want.has(wd)).map((wd) => daySlot(slotForWeekday(existing, wd)?.id ?? newId(), wd));
}

/**
 * The name a compartment shows (U7 requirement 2): in „Wochentage“ its day's short name – an old compartment may be called
 * „Montag“, the kind names it anew without a rebuild –, else its own name.
 */
export function slotShownLabel(slot: ColumnSlot, mode: SlotModeView): string {
  // r13-g18: „Heute“ is named by its kind (an app before G17 may have renamed it as „Eigene“)
  if (mode === 'today') return TODAY_SLOT_LABEL;
  return mode === 'weekdays' && slot.weekday !== undefined ? WEEKDAYS_SHORT[slot.weekday - 1] : slot.label;
}

/** The date of a compartment's day in `week`: only in „Wochentage“ (today is marked by it, U7 requirement 2). */
export function slotDateIn(slot: ColumnSlot, mode: SlotModeView, week: IsoWeek): IsoDate | undefined {
  return mode === 'weekdays' && slot.weekday !== undefined ? weekDays(week)[slot.weekday - 1] : undefined;
}

/**
 * The name on a compartment's frame (U7 requirement 2 „im Board steht das Datum der Zeile dabei („Mi 28.“)“; the phone's sections
 * the same): in „Wochentage“ the day's short name with its day of the month in the row's `week`; without `week` the widest such
 * name („Mi 00.“, the frame's least height counts on it in every week); else the compartment's own name.
 */
export function slotFrameLabel(slot: ColumnSlot, mode: SlotModeView, week?: IsoWeek): string {
  const name = slotShownLabel(slot, mode);
  if (mode !== 'weekdays' || slot.weekday === undefined) return name;
  const date = week === undefined ? undefined : weekDays(week)[slot.weekday - 1];
  return `${name} ${date === undefined ? '00' : Number(date.slice(8, 10))}.`;
}

/** The kind as stored (U5: absent = „Eigene“; U7: a column without compartments carries no kind – the choice starts afresh). */
export function storedSlotMode(mode: SlotModeView | ColumnSlotMode | undefined, slots: readonly ColumnSlot[]): ColumnSlotMode | undefined {
  return slots.length === 0 || mode === undefined || mode === 'free' ? undefined : mode;
}

/**
 * The compartments after the kind of a column becomes `mode` (U7 requirement 1, „Art wechseln“): „Eigene“ – the same compartments
 * with their names, bound to no day; „Wochentage“ – the compartments that carry a day or name one (an „Eigene“ one called „Mo“),
 * one per day in Mo–So order, named by their day; the others go. Ids stay, so cards keep their compartment where they can.
 * `from` = the kind before: nothing comes along from „Heute“ (G18-E3: its compartment goes), and a project's stages never become
 * days (r13-u8: „Do“ is a stage, not Thursday) – an empty list, the kind begins with its start (planSlotKind).
 */
export function slotsForKind(slots: readonly ColumnSlot[], mode: 'free' | 'weekdays', from: SlotModeView = 'free'): ColumnSlot[] {
  if (from === 'today' || (from === 'stages' && mode === 'weekdays')) return [];
  if (mode === 'free') return slots.map((s) => plainSlot(s.id, s.label));
  const byDay = new Map<Weekday, Id>();
  for (const s of slots) {
    const wd = s.weekday ?? weekdayFromLabel(s.label);
    if (wd !== undefined && !byDay.has(wd)) byDay.set(wd, s.id);
  }
  return ALL_WEEKDAYS.filter((wd) => byDay.has(wd)).map((wd) => daySlot(byDay.get(wd) as Id, wd));
}

/** The compartments of a column (none = empty list). */
export function slotsOf(column: Pick<Column, 'slots'> | undefined): readonly ColumnSlot[] {
  return column?.slots ?? [];
}

/** The column with these compartments; none = the field is dropped (canonical form, the same as a column that never had any). */
export function withSlots<C extends Pick<Column, 'slots'>>(column: C, slots: readonly ColumnSlot[]): C {
  const { slots: _old, ...rest } = column;
  return (slots.length > 0 ? { ...rest, slots: slots.map((s) => ({ ...s })) } : rest) as C;
}

/** Templates of the edit mode („Mo–Fr“, „Mo–So“). */
export const SLOT_TEMPLATES = {
  workweek: ['Mo', 'Di', 'Mi', 'Do', 'Fr'],
  week: ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'],
} as const;

export type SlotTemplate = keyof typeof SLOT_TEMPLATES;

/** First compartment bound to weekday `wd` (the one a dated card stands in by itself). */
export function slotForWeekday(slots: readonly ColumnSlot[], wd: number): ColumnSlot | undefined {
  return slots.find((s) => s.weekday === wd);
}

/** „Fach aus Datum“: the compartment a card with this date stands in by itself, if any. */
export function slotForDate(slots: readonly ColumnSlot[], date: string | undefined): ColumnSlot | undefined {
  return date === undefined ? undefined : slotForWeekday(slots, isoWeekday(date));
}

/**
 * The compartment the card stands in (undefined = none, below the compartments) – the one derivation (ADR 0011, U5 requirement 2):
 * - stages ('stages'): a done task in the last stage, else its stored stage when that is not the last, else the first;
 * - otherwise 1. its explicit compartment, if the column has it – a weekday-bound one only while the date is that weekday;
 *   2. otherwise, with a date, the first compartment of the date's weekday; 3. otherwise none;
 * - „Heute“ ('today', r13-g18 G18-E1): its one compartment for a card of today's week with today's date or an open task dated
 *   earlier that week, else none – from the date and `today` alone, a stored `slotId` never counts.
 */
export function effectiveSlotId(item: SlotItem, source: SlotSource): Id | undefined {
  const { slots, mode, today } = contextOf(source);
  if (slots.length === 0) return undefined;
  if (mode === 'stages') return stageOf(item, slots);
  if (mode === 'today') return inToday(item, today) ? slots[0].id : undefined;
  if (item.slotId !== undefined) {
    const own = slots.find((s) => s.id === item.slotId);
    if (own && (own.weekday === undefined || (item.date !== undefined && isoWeekday(item.date) === own.weekday))) return own.id;
  }
  return slotForDate(slots, item.date)?.id;
}

/** Index of the card's section in its cell: 0 … slots.length − 1 for a compartment, slots.length for „none“. */
export function sectionOf(item: SlotItem, source: SlotSource): number {
  const slots = slotListOf(source);
  const id = effectiveSlotId(item, source);
  if (id === undefined) return slots.length;
  return slots.findIndex((s) => s.id === id);
}

/**
 * The cards of one cell (already in board order, sortKey) grouped by section: compartments in their order, then the cards
 * without one. `counts` has slots.length + 1 entries; `ordered` lists the cards section by section, each section in board order.
 * In a project column the section follows `doneAt` too: a check moves the card (its cell is grouped anew).
 */
export function cellSections<T extends SlotItem>(cards: readonly T[], source: SlotSource): { ordered: T[]; counts: number[] } {
  const slots = slotListOf(source);
  const groups: T[][] = [];
  for (let s = 0; s <= slots.length; s++) groups.push([]);
  for (const c of cards) groups[sectionOf(c, source)].push(c);
  return { ordered: groups.flat(), counts: groups.map((g) => g.length) };
}

/**
 * Index in the whole cell (board order, without the moved card) at which a card dropped at `index` of section `section` goes,
 * so that one sortKey between its neighbours in the cell keeps it at that place in its section and unique in the cell (I8).
 * `sections` = section of each card of the cell in board order. An empty section takes the end of the cell.
 */
export function cellIndexForSectionInsert(sections: readonly number[], section: number, index: number): number {
  const members: number[] = [];
  for (let i = 0; i < sections.length; i++) if (sections[i] === section) members.push(i);
  if (members.length === 0) return sections.length;
  const k = Math.max(0, Math.min(members.length, index));
  return k < members.length ? members[k] : members[members.length - 1] + 1;
}

/**
 * Where „Fach“ in the details puts a card (r12fs/fs8 Anf. 7, Robin N056 point 7 „bzw (neu) in der seitenleiste definierbar“, W25):
 * the section of `target` (`null` = „Allgemein“, below the compartments; an id the column does not have counts as „Allgemein“) and
 * its end. `sections` = the section of each OTHER card of the cell in board order (without the card itself, as a drop spot counts),
 * so `index` is the number of those cards in that section – the card goes below the last of them (cellIndexForSectionInsert).
 */
export function sectionEndSpot(sections: readonly number[], slots: readonly ColumnSlot[], target: Id | null): { section: number; index: number } {
  const found = target === null ? -1 : slots.findIndex((s) => s.id === target);
  const section = found < 0 ? slots.length : found;
  return { section, index: sections.filter((s) => s === section).length };
}

/**
 * The `slotId` to store so that the card stands in `target` (undefined = none), given its date: only where the date does not say
 * it already. For a weekday-bound target the date must be that weekday (slotDropPatch sets it).
 */
export function canonicalSlotId(date: string | undefined, source: SlotSource, target: Id | undefined): Id | undefined {
  if (target === undefined) return undefined;
  const { slots, mode } = contextOf(source);
  // stages: only a stage between the first and the last is stored (the first is the default, the last comes from doneAt)
  if (mode === 'stages') return storedStage(slots, target);
  // „Heute“: the date says it, never a stored reference (G18-E1)
  if (mode === 'today') return undefined;
  const slot = slots.find((s) => s.id === target);
  if (!slot) return undefined;
  if (slot.weekday === undefined) return target;
  return slotForWeekday(slots, slot.weekday)?.id === target ? undefined : target;
}

const CLEAR_TIME: Partial<Item> = { timeRangeId: undefined, start: undefined, end: undefined };

/** Only the fields that change (an empty patch = nothing to do). */
function changes(item: Item, after: Partial<Item>): Partial<Item> {
  const out: Partial<Item> = {};
  const target = out as Record<string, unknown>;
  for (const key of Object.keys(after) as (keyof Item)[]) if (item[key] !== after[key]) target[key] = after[key];
  return out;
}

/**
 * „Element in Fach“: the fields to change so that `item` – already in its target cell (week and column) – stands in `target`
 * (`null` = below the compartments). A weekday-bound target sets the date to that day of the item's week („Wochentag passend
 * zum Datum, sonst Datum setzen“; time range and clock time stay). Below the compartments of a column whose compartments would
 * take the card by its date, the date goes (with time range and clock time, I3) – the card stands where it was dropped, not
 * in the compartment of its day. Afterwards effectiveSlotId(item + patch) === target (tests/unit/slots.test.ts).
 * Stages (r13-u5w1, U-E12): the last stage is „erledigt“ – a task dropped there is done (`doneAt` = `now`, its stored stage stays
 * for the way back), a done task dropped into another stage is open again; an appointment never goes into the last stage (the
 * patch is empty: the caller says so). `null` in a project column means the first stage. Dates never change there.
 * „Heute“ (r13-g18, G18-E2): into it the date becomes `today` (time range and clock time stay, as in a day's compartment); below it
 * a card that stands in it by its date loses date, time range and clock time (slotDropLabel says so); a reference is never stored.
 * Only the cell of today's week has the compartment: in any other cell the drop changes no date.
 */
export function slotDropPatch(item: Item, source: SlotSource, target: Id | null, now?: Millis): Partial<Item> {
  const { slots, mode, today } = contextOf(source);
  if (mode === 'stages' && slots.length > 0) return stageDropPatch(item, slots, target ?? slots[0].id, now);
  if (mode === 'today') return todayDropPatch(item, slots, today, target);
  const slot = target === null ? undefined : slots.find((s) => s.id === target);
  if (!slot) {
    const after: Partial<Item> = { slotId: undefined };
    // r13-kd7: the clock time's duration stays as the estimate (keptDuration, as unplace)
    if (slotForDate(slots, item.date)) Object.assign(after, { date: undefined }, CLEAR_TIME, keptDuration(item));
    return changes(item, after);
  }
  const date = slot.weekday === undefined ? item.date : weekDays(item.week)[slot.weekday - 1];
  return changes(item, { date, slotId: canonicalSlotId(date, source, slot.id) });
}

/**
 * slotDropPatch in a project column (see there). Without `now` a task cannot become done: then it is not moved. A task that becomes
 * done keeps the stage it stood in as its way back (r13-u8, B1; also the first – a card from another column stands in the first).
 */
function stageDropPatch(item: Item, slots: readonly ColumnSlot[], target: Id, now: Millis | undefined): Partial<Item> {
  const i = slots.findIndex((s) => s.id === target);
  const stage = i < 0 ? 0 : i;
  if (stage === slots.length - 1) {
    if (item.kind === 'event' || item.doneAt !== undefined || now === undefined) return {};
    return changes(item, { doneAt: now, slotId: storedStage(slots, stageOf(item, slots), true) });
  }
  const after: Partial<Item> = { slotId: storedStage(slots, slots[stage].id) };
  if (item.doneAt !== undefined) after.doneAt = undefined;
  return changes(item, after);
}

/** slotDropPatch in a „Heute“ column (see there); `item` already in its target cell. */
function todayDropPatch(item: Item, slots: readonly ColumnSlot[], today: IsoDate | undefined, target: Id | null): Partial<Item> {
  // the compartment exists only in the cell of today's week (cellSlotSource)
  const here = today !== undefined && slots.length > 0 && item.week === isoWeekOf(today);
  if (here && target === slots[0].id) return changes(item, { date: today, slotId: undefined });
  const after: Partial<Item> = { slotId: undefined };
  if (here && inToday(item, today)) Object.assign(after, { date: undefined }, CLEAR_TIME, keptDuration(item));
  return changes(item, after);
}

/**
 * The card as it will stand after a drop into `target` (a compartment id; `null` = below the compartments, or a column without
 * any) of column `columnId` in `week`: the drop commit's rules (appStore.boardPlacement – moveToCell, then slotDropPatch)
 * without its sort key. Everything the card shows comes out as after the drop: a weekday compartment gives an undated card its
 * date (its date line), below the compartments a card can lose its date, another week moves its date along. The phone draws
 * the gap of a section with this card and measures it (r12s/p13 P13-B6), so the gap already has the height the card lands with.
 * „Heute“ (r13-g18): with the source's `today` – from another week the week moves first, then the date becomes today (G21-E3).
 */
export function droppedItem(item: Item, week: IsoWeek, columnId: Id, source: SlotSource, target: Id | null, now?: Millis): Item {
  const moved = applyPatch(item, moveToCell(item, week, columnId, item.sortKey));
  return applyPatch(moved, slotDropPatch(moved, source, target, now));
}

/**
 * Canonical `slotId` after any other change (a calendar drop to another day, a new date in the details, a column change): a
 * reference to a compartment the column does not have, to a weekday-bound one the date no longer matches, or to the one the
 * date already gives goes. Never moves the card: effectiveSlotId stays the same (requirement 7: a calendar drop to another day
 * takes the card out of a bound compartment that does not fit, or into the compartment of the new day – by the date alone).
 * Stages: the stored stage stays even while the task is done (the way back, also the first – r13-u8 B1); the last is never stored,
 * the first never while the task is open. „Heute“ (r13-g18): every reference goes – its place comes from the date alone.
 */
export function normalizeSlotPatch(item: Item, source: SlotSource): Partial<Item> {
  if (item.slotId === undefined) return {};
  const { slots, mode } = contextOf(source);
  if (mode === 'stages') return changes(item, { slotId: storedStage(slots, item.slotId, isDoneTask(item)) });
  if (mode === 'today') return { slotId: undefined };
  return changes(item, { slotId: canonicalSlotId(item.date, source, effectiveSlotId(item, source)) });
}

/**
 * Patches for changing the compartments of `column` to `next` (create, rename, reorder, remove – setColumnSlots), over the
 * cards of that column (`items`, any order; other columns are ignored):
 * - a card whose compartment stays (same id) stays in it – after a rename to another weekday its date moves to that day, after
 *   a rename to a plain name it keeps its date and gets the explicit reference;
 * - a card in a removed compartment comes to „Allgemein“ (below the compartments; date and time stay) or – when it has a date –
 *   stands in another compartment of that weekday, if the column has one; its reference goes;
 * - a card without a compartment moves into a new compartment of its date's weekday by itself (no patch).
 * Order (r12fs/fs4 Anf. 6; Robin N056 point 7 „dann darf aber nicht verloren gehen was in den einezlenn fächern drin war hald nur
 * ins allgemeine“, FS-E7): the cards that come to „Allgemein“ stand at its top, per cell in the order they had on the board
 * (compartment by compartment, each in board order) – before, they fell in among the cards there by their old keys. They get new
 * keys right below the first card of „Allgemein“ (keysBelow, unique in the cell, I8) unless their keys already give exactly that
 * order. One patch per changed card (before/after for undo); cards that do not move get none.
 */
export function slotChangePatches(items: readonly Item[], column: SlotColumnWithId, next: readonly ColumnSlot[], nextMode: ColumnSlotMode | undefined = column.slotMode): Patch[] {
  // the kind stays (a change of the kind is slotKindPatches'); the new list is read with the stored kind it will have (r13-u7: a
  // column without compartments carries none – storedSlotMode)
  const nextSource: SlotColumn = { slots: [...next], slotMode: nextMode, ...todayOf(column) };
  const kept = new Set(next.map((s) => s.id));
  // a card outside every kept compartment stands where its date puts it now; an old reference (stale before, or to the removed
  // compartment) must not come alive again – e.g. when its compartment is renamed into a plain one. „Heute“ (r13-g18): its card
  // stands there by its date – an edit of the list never sets one (a drop would: today's date)
  return placementPatches(items, column, nextSource, (item, was) =>
    nextMode !== 'today' && was !== undefined && kept.has(was) ? slotDropPatch(item, nextSource, was) : changes(item, { slotId: undefined }),
  );
}

/** The view field `today` of a column, to carry along into the source after a change (never stored). */
function todayOf(column: SlotColumn): { today?: IsoDate } {
  return column.today === undefined ? {} : { today: column.today };
}

/**
 * Patches for changing the KIND of `column` to `next` (its compartments and stored kind – r13-u7, U7 requirement 1 „Art wechseln“),
 * over the cards of that column: every date and time stays (the derivation leads, FT §2.2 „Das Fach folgt dem Datum“). A card keeps
 * its compartment where the new kind allows it – „Eigene“: every kept compartment, by an explicit reference; „Wochentage“: a kept
 * compartment of its date's day –, else it stands where its date puts it (a day's compartment, or „Allgemein“). Cards that come to
 * „Allgemein“ stand at its top in their board order, as in slotChangePatches. One patch per changed card.
 */
export function slotKindPatches(items: readonly Item[], column: SlotColumnWithId, next: SlotColumn): Patch[] {
  const nextSlots = slotListOf(next);
  return placementPatches(items, column, next, (item, was) => changes(item, { slotId: canonicalSlotId(item.date, next, kindTarget(item, was, nextSlots)) }));
}

/** Where a card stands after a change of the kind (slotKindPatches): its compartment if the new one takes it, else its date's. */
function kindTarget(item: SlotItem, was: Id | undefined, nextSlots: readonly ColumnSlot[]): Id | undefined {
  const keep = was === undefined ? undefined : nextSlots.find((s) => s.id === was);
  if (keep && (keep.weekday === undefined || (item.date !== undefined && isoWeekday(item.date) === keep.weekday))) return keep.id;
  return slotForDate(nextSlots, item.date)?.id;
}

/** What a change of the kind does (U7 requirement 1: the question names what happens with the cards). */
export interface SlotKindPlan {
  /** The compartments afterwards (slotsForKind) and the kind to store with them. */
  slots: ColumnSlot[];
  slotMode: ColumnSlotMode | undefined;
  /** Compartments that go (by name, for the question). */
  dropped: ColumnSlot[];
  /**
   * r13-g2 (G2-E2): none of the compartments comes along – a project's stages, or „Wochentage“ that start with Mo–Fr because no
   * compartment of before carries or names a day (the question says „neu sind …“); r13-g18 (G18-E3) also „Heute“ (its one
   * compartment), and any kind after „Heute“ (it begins with its start: „Eigene“ one „Neues Fach“).
   */
  fresh: boolean;
  /** r13-g2: the column's cards (any week) – the question names what happens with them only when there are some. */
  cards: number;
  /** Cards that stood in a compartment and come to „Allgemein“; cards that come into another compartment (by their date). */
  toGeneral: number;
  toOther: number;
  /** r13-u8, to a project: the open cards that start in the first stage and the done tasks that stand in the last. */
  toFirst?: number;
  toLast?: number;
  patches: Patch[];
}

/**
 * Plan of changing the kind of `column` to `mode` over the column's cards (`items`, any order) – the store does the same. To a
 * project (r13-u8, U8 requirement 1): the stages „Plan · Do · Done“ with new ids (`newStages`) in place of the compartments; every
 * card loses its compartment – an open one starts in the first stage, a done task stands in the last; dates and times stay. From a
 * project to „Eigene“ the stages keep their names as compartments and every card its place (slotsForKind); to „Wochentage“ they go.
 * r13-g2 (G2-E2; Robin N091 V400 „wenn eigene gewählt dann auf projekt wochentage das verhält sich noch komisch“): „Wochentage“ never
 * ends without a day – when no compartment of before carries or names one (own names, a project's stages), the days begin with
 * Mo–Fr (templateDays('workweek'), Robin N038 „seine 5 arbeitstage“; ids from `newId`), so a change of the kind never leaves an
 * empty list (before: the list was stored empty, without a kind, while the window still showed „Wochentage“).
 * r13-g18 (G18-E3): to „Heute“ every compartment goes and the one compartment „Heute“ comes (`newId`); every card loses its
 * reference, dates and times stay – which cards stand in it the date says. From „Heute“ its compartment goes and the new kind
 * begins with its start (G2-E1): „Eigene“ one „Neues Fach“, „Wochentage“ Mo–Fr, „Projekt“ Plan · Do · Done. The column's view
 * field `today` (if handed) only counts where the cards stand before and after; it is never part of the plan's stored form.
 */
export function planSlotKind(
  items: readonly Item[],
  column: SlotColumnWithId,
  mode: 'free' | 'weekdays' | 'stages' | 'today',
  newStages?: () => ColumnSlot[],
  newId: () => Id = counterIds(`${column.id}-tag`),
): SlotKindPlan {
  const cards = items.filter((i) => i.columnId === column.id).length;
  if (mode === 'stages') {
    const slots = newStages ? newStages() : [];
    const next: SlotColumn = { slots, slotMode: 'stages' };
    const patches = slotKindPatches(items, column, next);
    // no compartment of before is a stage: a done task stands in the last, any other card in the first
    let toFirst = 0;
    let toLast = 0;
    for (const item of items) {
      if (item.columnId !== column.id) continue;
      if (isDoneTask(item)) toLast++;
      else toFirst++;
    }
    return { slots, slotMode: 'stages', dropped: slotsOf(column).map((s) => ({ ...s })), fresh: true, cards, toGeneral: 0, toOther: 0, toFirst, toLast, patches };
  }
  // a project's stages never become days (r13-u8: „Do“ is a stage, not Thursday); from „Heute“ nothing comes along (G18-E3)
  const kept = mode === 'today' ? [] : slotsForKind(slotsOf(column), mode, slotModeOf(column));
  // r13-g2: no day comes along – „Wochentage“ begin with Mo–Fr; r13-g18: „Heute“ its one compartment, „Eigene“ one „Neues Fach“
  const fresh = kept.length === 0;
  const slots = !fresh ? kept : mode === 'today' ? [todaySlot(newId())] : mode === 'weekdays' ? weekdaySlotsFor([], templateDays('workweek'), newId) : [plainSlot(newId(), NEW_SLOT_LABEL)];
  const next: SlotColumn = { slots, slotMode: storedSlotMode(mode, slots), ...todayOf(column) };
  const patches = slotKindPatches(items, column, next);
  const keptIds = new Set(slots.map((s) => s.id));
  const byId = new Map(patches.map((p) => [p.itemId, p.after] as const));
  let toGeneral = 0;
  let toOther = 0;
  for (const item of items) {
    if (item.columnId !== column.id) continue;
    const was = effectiveSlotId(item, column);
    const now = effectiveSlotId(applyPatch(item, byId.get(item.id) ?? {}), next);
    if (was === now) continue;
    if (now === undefined) toGeneral++;
    else toOther++;
  }
  // fresh days: no compartment of before stays, even one whose id a new day happened to take
  const dropped = fresh ? slotsOf(column).map((s) => ({ ...s })) : slotsOf(column).filter((s) => !keptIds.has(s.id));
  return { slots, slotMode: next.slotMode, dropped, fresh, cards, toGeneral, toOther, patches };
}

/** Ids `<prefix>-1`, `<prefix>-2` … (planSlotKind without the app's id source: tests and other callers of the core). */
function counterIds(prefix: string): () => Id {
  let n = 0;
  return () => `${prefix}-${++n}`;
}

/**
 * The patches of a new placement of the column's cards: `afterFor` says each card's change (given where it stands now, `was`);
 * the cards that stood in a compartment and stand in none afterwards come to the top of „Allgemein“ per cell, in their board
 * order (see slotChangePatches).
 */
function placementPatches(items: readonly Item[], column: SlotColumnWithId, nextSource: SlotColumn, afterFor: (item: Item, was: Id | undefined) => Partial<Item>): Patch[] {
  const prev = slotsOf(column);
  const own = items.filter((i) => i.columnId === column.id);
  const afterOf = new Map<Id, Partial<Item>>();
  // cards that stood in a compartment and stand in none afterwards, by cell (week)
  const leaving = new Map<IsoWeek, Item[]>();
  for (const item of own) {
    const was = effectiveSlotId(item, column);
    const after = afterFor(item, was);
    if (Object.keys(after).length > 0) afterOf.set(item.id, after);
    if (was !== undefined && effectiveSlotId(applyPatch(item, after), nextSource) === undefined) {
      const list = leaving.get(item.week);
      if (list) list.push(item);
      else leaving.set(item.week, [item]);
    }
  }
  const prevIndex = new Map(prev.map((s, i) => [s.id, i] as const));
  for (const [week, out] of leaving) {
    // board order before the change: compartment by compartment, each in board order
    out.sort((a, b) => (prevIndex.get(effectiveSlotId(a, column) as Id) ?? 0) - (prevIndex.get(effectiveSlotId(b, column) as Id) ?? 0) || compareBySortKey(a, b));
    const outIds = new Set(out.map((i) => i.id));
    const stay = own.filter((i) => i.week === week && !outIds.has(i.id));
    // the first card of „Allgemein“ afterwards (the cards that were there, and dated ones a template takes out of none)
    let first: string | null = null;
    for (const i of stay) if (effectiveSlotId(applyPatch(i, afterOf.get(i.id) ?? {}), nextSource) === undefined && (first === null || i.sortKey < first)) first = i.sortKey;
    if (keysInPlace(out, stay, first)) continue;
    const keys = keysBelow(stay, first, out.length);
    out.forEach((item, k) => afterOf.set(item.id, { ...afterOf.get(item.id), sortKey: keys[k] }));
  }
  const patches: Patch[] = [];
  for (const item of own) {
    const after = afterOf.get(item.id);
    if (after) patches.push({ itemId: item.id, before: beforeOf(item, after), after });
  }
  return patches;
}

/**
 * The leaving cards' keys give their order at the top of „Allgemein“ already: strictly ascending in `out`'s order, below `first`
 * (the first key of „Allgemein“; null = it is empty) and none shared with a card that stays in the cell (I8).
 */
function keysInPlace(out: readonly Item[], stay: readonly Item[], first: string | null): boolean {
  for (let k = 1; k < out.length; k++) if (!(out[k - 1].sortKey < out[k].sortKey)) return false;
  if (first !== null && out.length > 0 && !(out[out.length - 1].sortKey < first)) return false;
  const taken = new Set(stay.map((i) => i.sortKey));
  return out.every((i) => !taken.has(i.sortKey));
}

/**
 * The cards of `column` (any week) that stand in compartment `slotId` now – what removing it would take out (requirement 6). For
 * „Heute“ (r13-g18) the derivation with the column's `today`: the cards of today's week in it; without `today` none.
 */
export function cardsInSlot(items: readonly Item[], column: SlotColumnWithId, slotId: Id): Item[] {
  return items.filter((i) => i.columnId === column.id && effectiveSlotId(i, column) === slotId);
}

/** The compartment list with `slotId` renamed to `label`; `bind` false = the new name binds no weekday. */
export function renamedSlots(slots: readonly ColumnSlot[], slotId: Id, label: string, bind = true): ColumnSlot[] {
  return slots.map((s) => (s.id !== slotId ? { ...s } : bind ? makeSlot(s.id, label) : { id: s.id, label: label.trim() }));
}

/** What renaming a compartment does (requirement 9b, Leitung 2026-10-20 after P13-B3). */
export interface SlotRenamePlan {
  /** The list with the compartment renamed, its weekday from the new name. */
  next: ColumnSlot[];
  /** The same name, but bound to no weekday („Fach vom Wochentag lösen“: its cards keep their dates and stay in it). */
  unbound: ColumnSlot[];
  /** Cards (any week) whose date the rename with `next` sets to the new weekday; 0 = rename without asking. */
  moving: number;
  /** The weekday of the new name (set when `moving` > 0). */
  weekday?: Weekday;
}

/**
 * Plan of renaming compartment `slotId` of `column` to `label` over the column's cards (`items`, any order): a rename that moves
 * dates – the new name names another weekday and the compartment holds cards whose date is not that day – is never done
 * silently; the board asks „n Elemente auf <Tag> verschieben?“ with „Mitverschieben“ (`next`) and „Fach vom Wochentag lösen“
 * (`unbound`). Without such cards it renames at once. undefined = the column has no such compartment.
 */
export function planSlotRename(items: readonly Item[], column: SlotColumnWithId, slotId: Id, label: string): SlotRenamePlan | undefined {
  const slots = slotsOf(column);
  if (!slots.some((s) => s.id === slotId)) return undefined;
  const next = renamedSlots(slots, slotId, label, true);
  const unbound = renamedSlots(slots, slotId, label, false);
  const byId = new Map(items.map((i) => [i.id, i] as const));
  let moving = 0;
  for (const p of slotChangePatches(items, column, next)) {
    if ('date' in p.after && p.after.date !== byId.get(p.itemId)?.date) moving++;
  }
  const weekday = next.find((s) => s.id === slotId)?.weekday;
  return moving > 0 && weekday !== undefined ? { next, unbound, moving, weekday } : { next, unbound, moving: 0 };
}

/**
 * The compartments after a template („Mo–Fr“, „Mo–So“): the template's days in order; a compartment of the same weekday keeps its
 * id (and with it its cards and its own name), every other day is new (`newId`). Compartments the template does not name go – the
 * board asks first when they hold cards (they stay in the cell).
 */
export function applySlotTemplate(existing: readonly ColumnSlot[], template: SlotTemplate, newId: () => Id): ColumnSlot[] {
  const used = new Set<Id>();
  return SLOT_TEMPLATES[template].map((label) => {
    const wd = weekdayFromLabel(label);
    const keep = existing.find((s) => s.weekday === wd && !used.has(s.id));
    if (keep) {
      used.add(keep.id);
      return { ...keep };
    }
    return makeSlot(newId(), label);
  });
}

/**
 * Fields of a card created in compartment `slotId` of a cell in `week` („+“ in an empty frame, the N key beside a chosen card): the
 * day's date for a weekday one. In a project column a new card starts in the first stage, whichever stage was chosen (r13-u8, U8
 * requirement 5, N072 question 14 „Neues landet in „Plan““) – no field. In „Heute“ (r13-g18, G18-E2) today's date, never a
 * reference – only in the cell of today's week (elsewhere the cell has no compartment).
 */
export function slotCreateFields(source: SlotSource, week: IsoWeek, slotId: Id): Pick<Item, 'date' | 'slotId'> {
  const { slots, mode, today } = contextOf(source);
  const slot = slots.find((s) => s.id === slotId);
  if (mode === 'today') return slot && today !== undefined && isoWeekOf(today) === week ? { date: today } : {};
  if (!slot || mode === 'stages') return {};
  const date = slot.weekday === undefined ? undefined : weekDays(week)[slot.weekday - 1];
  const ref = canonicalSlotId(date, source, slot.id);
  const out: Pick<Item, 'date' | 'slotId'> = {};
  if (date !== undefined) out.date = date;
  if (ref !== undefined) out.slotId = ref;
  return out;
}

/**
 * Toast of a board drop below the compartments that took the card's date away (requirement 9a): „Aus Fach „Di“ genommen · Datum
 * entfernt“ – never silent. `moved` = the card already in its target cell, `patch` = slotDropPatch of it; undefined otherwise.
 */
export function slotDropLabel(moved: Item, source: SlotSource, patch: Partial<Item>): string | undefined {
  if (!('date' in patch) || patch.date !== undefined || moved.date === undefined) return undefined;
  const { slots, mode, today } = contextOf(source);
  if (mode === 'stages') return undefined;
  // r13-g18 (G18-E2): out of „Heute“ – „Aus Fach „Heute“ genommen · Datum entfernt“
  if (mode === 'today') return slots.length > 0 && inToday(moved, today) ? `Aus Fach „${slotShownLabel(slots[0], mode)}“ genommen · Datum entfernt` : undefined;
  const slot = slotForDate(slots, moved.date);
  // the name the board shows (an old „Montag“ of a „Wochentage“ column reads „Mo“ there – R13-U7-B2)
  return slot ? `Aus Fach „${slotShownLabel(slot, mode)}“ genommen · Datum entfernt` : undefined;
}

/**
 * Every card the patches change, with its compartment reference made canonical afterwards (requirement 1 „Fach gehört zur Spalte
 * des Elements; Wochentag passend zum Datum“, requirement 7 „Ablegen im Kalender auf einen anderen Tag löst das Fach“): one store
 * rule for every action – a calendar drop to another day, a date set in the details, a move to another column. The reference
 * never moves a card (normalizeSlotPatch): it goes where the date already says it, or where the card's column has no such
 * compartment. Folded into each card's last patch (one before/after per card, undo restores it); patches without a card in
 * `items` and existence patches stay as they are. Pure; `slotsOfColumn` = the column now (or its compartments).
 */
export function withCanonicalSlots(items: Readonly<Record<Id, Item>>, patches: readonly Patch[], slotsOfColumn: (columnId: Id) => SlotSource): Patch[] {
  const state = new Map<Id, Item>();
  const lastOf = new Map<Id, number>();
  const beforeLast = new Map<Id, Item>();
  patches.forEach((p, i) => {
    if ('id' in p.after) return; // existence patch (create/delete): its card is whole already
    const cur = state.get(p.itemId) ?? items[p.itemId];
    if (!cur) return;
    beforeLast.set(p.itemId, cur);
    state.set(p.itemId, applyPatch(cur, p.after));
    lastOf.set(p.itemId, i);
  });
  const out = patches.map((p) => ({ ...p }));
  for (const [id, index] of lastOf) {
    const final = state.get(id) as Item;
    const fix = normalizeSlotPatch(final, slotsOfColumn(final.columnId));
    if (!('slotId' in fix)) continue;
    const p = out[index];
    const prior = beforeLast.get(id) as Item;
    out[index] = { itemId: p.itemId, before: { ...p.before, slotId: prior.slotId }, after: { ...p.after, slotId: fix.slotId } };
  }
  return out;
}

/** Problems of a compartment list (empty = valid): ids unique and non-empty, labels 1–SLOT_LABEL_MAX characters, weekday 1–7. */
export function slotListErrors(slots: unknown): string[] {
  if (slots === undefined) return [];
  if (!Array.isArray(slots)) return ['Fächer sind keine Liste'];
  const errors: string[] = [];
  if (slots.length > MAX_SLOTS) errors.push(`Höchstens ${MAX_SLOTS} Fächer je Spalte`);
  const ids = new Set<string>();
  for (const s of slots as unknown[]) {
    const slot = s as Partial<ColumnSlot> | null;
    if (!slot || typeof slot !== 'object' || typeof slot.id !== 'string' || slot.id.length === 0) {
      errors.push('Fach ohne Id');
      continue;
    }
    if (ids.has(slot.id)) errors.push(`Fach-Id „${slot.id}“ doppelt`);
    ids.add(slot.id);
    const length = typeof slot.label === 'string' ? Array.from(slot.label.trim()).length : 0;
    if (length < 1 || length > SLOT_LABEL_MAX) errors.push(`Fach „${String(slot.label ?? slot.id)}“: Name muss 1–${SLOT_LABEL_MAX} Zeichen haben`);
    if (slot.weekday !== undefined && !(Number.isInteger(slot.weekday) && slot.weekday >= 1 && slot.weekday <= 7)) {
      errors.push(`Fach „${String(slot.label)}“: Wochentag ungültig`);
    }
  }
  return errors;
}

/**
 * Problems of a column's compartments together with their kind (r13-u5w1, U5 requirement 4 „parseExportBundle prüft Art und
 * Fächer gemeinsam“): the list (slotListErrors), a known kind; 'weekdays' – every compartment a distinct weekday; 'stages' – 2 to
 * 6 stages without weekdays. Empty = valid.
 */
export function columnSlotErrors(column: { slots?: unknown; slotMode?: unknown }): string[] {
  const errors = slotListErrors(column.slots);
  if (column.slotMode === undefined) return errors;
  if (!(COLUMN_SLOT_MODES as readonly unknown[]).includes(column.slotMode)) return [...errors, 'Art der Fächer ist unbekannt'];
  if (errors.length) return errors; // also a value that is no list
  const slots = (column.slots ?? []) as ColumnSlot[];
  if (column.slotMode === 'weekdays') {
    const days = slots.map((s) => s.weekday);
    if (days.some((d) => d === undefined) || new Set(days).size !== days.length) errors.push('Fächer „Wochentage“: jedes Fach trägt einen eigenen Wochentag');
  } else if (column.slotMode === 'today') {
    // r13-g17 (G17-E2): one kind per column – „Heute“ never mixes with compartments of its own
    if (slots.length !== 1 || slots[0].weekday !== undefined) errors.push('Heute: genau ein Fach ohne Wochentag');
  } else {
    if (slots.length < STAGES_MIN || slots.length > STAGES_MAX) errors.push(`Projekt: ${STAGES_MIN} bis ${STAGES_MAX} Stufen`);
    if (slots.some((s) => s.weekday !== undefined)) errors.push('Projekt: Stufen tragen keinen Wochentag');
  }
  return errors;
}
