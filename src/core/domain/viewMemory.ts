// Memory per view (r12fs/fs5, Robin N056 point 2, V284: „bei switch zwischen wochenboard, kalender etc wird der zustand nicht
// gespeichert, natürlich soll die seitenliste in wochenboard etc nicht geschließen wenn im menü hin und her“). Every view is a
// place: leaving it parks its state – the selected item, the columns edit mode „Bearbeiten“ (board only) and „nur Griffe“ (only
// together with its selection) – and coming back restores exactly that, in the same synchronous step. V061 holds because each
// view has its OWN selection: the calendar never shows the board's details. A jump to an item (goToItem) replaces the target's
// memory. Pure TypeScript (Plan §4.3 rule 4); the UI side (one zustand store, enterView, useOwnItemId) is src/ui/app/viewMemory.ts.
// r14-wo (Robin N224 question 10): one thing all views share – the week in view, carried in the same step (handOver `week`; what
// each view counts as its week: core/layout/weekInView).
// Also here: draftChanges – what a details draft changed against its own base (Z8: two details of the same item, one of them in
// a frozen hidden scene, must not write an old title back) – and followDrafts, how a draft follows a change of its item (r14-gf14).

import type { Id, IsoWeek, ViewKey } from './types';

/** What a view remembers while another one is shown. */
export interface ViewState {
  /** The selected item (board, calendar; undefined in the pinboard and the library, whose selection lives elsewhere). */
  itemId?: Id;
  /** The columns edit mode „Bearbeiten“ – the board only. */
  columnsEdit?: boolean;
  /** „nur Griffe“ (touch, calendar): the selected block shows only its handles – only together with that selection. */
  handlesOnly?: Id;
}

/** The view shown now (null before the first scene) and the parked state of every other view. */
export interface ViewMemory {
  shown: ViewKey | null;
  parked: Partial<Record<ViewKey, ViewState>>;
  /**
   * r14-wo (Robin N224 question 10, E5): the „Woche im Blick“ the views share – the week in view of the last view with weeks that
   * was left. Undefined until one was left: at the start every view shows the current week as before. Memory only, never stored.
   */
  week?: IsoWeek;
}

export const EMPTY_VIEW_MEMORY: ViewMemory = { shown: null, parked: {} };

/** r14-wo (requirement 3): the views with a week – the week board (the phone's board too) and the calendar; the others have none. */
export function hasWeek(view: ViewKey | null): boolean {
  return view === 'board' || view === 'calendar';
}

/** r14-wo: the weeks in view at a hand-over – of the view shown so far and of the target, as each shows it now (if it can tell). */
export interface WeeksAtSwitch {
  shown?: IsoWeek;
  target?: IsoWeek;
}

/** The state as a view may keep it: the columns edit mode only on the board, „nur Griffe“ only with its selection. */
export function viewStateFor(view: ViewKey, state: ViewState): ViewState {
  const out: ViewState = {};
  if (state.itemId !== undefined) out.itemId = state.itemId;
  if (view === 'board' && state.columnsEdit) out.columnsEdit = true;
  if (state.handlesOnly !== undefined && state.handlesOnly === state.itemId) out.handlesOnly = state.handlesOnly;
  return out;
}

/** True when nothing is remembered (no entry needed). */
function isEmpty(state: ViewState): boolean {
  return state.itemId === undefined && !state.columnsEdit && state.handlesOnly === undefined;
}

/**
 * Hand the live state over from the shown view to `to`: parks `live` under `mem.shown` and takes the target's parked state as
 * the state to restore – or, with `select` (a jump to an item), only that selection (the jump replaces the target's memory).
 * `to` equal to the shown view parks nothing and restores `live` (or the jump). The target's parked entry is taken out: while a
 * view is shown, its state lives in the stores alone.
 *
 * r14-wo (Robin N224 question 10, E5, K12): the week goes along in the same step. Leaving a view with weeks carries its week in
 * view (`weeks.shown`) as the shared week; a view without one (pinboard, editor, day plan) carries the last week on (requirement
 * 3). `week` is what the target must show: the carried week when the target has weeks and shows another one now (`weeks.target`,
 * undefined while it is not mounted) – the same week moves nothing, the view stays exactly where it was (GF4). A jump to an item
 * (`select`) shows no week: the item brings its own place.
 */
export function handOver(mem: ViewMemory, to: ViewKey, live: ViewState, select?: Id, weeks: WeeksAtSwitch = {}): { mem: ViewMemory; restore: ViewState; week?: IsoWeek } {
  const parked: Partial<Record<ViewKey, ViewState>> = { ...mem.parked };
  const from = mem.shown;
  if (from !== null && from !== to) {
    const keep = viewStateFor(from, live);
    if (isEmpty(keep)) delete parked[from];
    else parked[from] = keep;
  }
  const own = from === to ? live : (parked[to] ?? {});
  delete parked[to];
  const restore = viewStateFor(to, select !== undefined ? { itemId: select } : own);
  const carried = hasWeek(from) && from !== to && weeks.shown !== undefined ? weeks.shown : mem.week;
  const next: ViewMemory = { shown: to, parked };
  if (carried !== undefined) next.week = carried;
  const show = from !== to && select === undefined && hasWeek(to) && carried !== undefined && carried !== weeks.target ? carried : undefined;
  return show === undefined ? { mem: next, restore } : { mem: next, restore, week: show };
}

/** Drops parked selections that no longer exist (deleted here, removed by a sync); „nur Griffe“ goes with its selection. */
export function dropMissing(mem: ViewMemory, exists: (id: Id) => boolean): ViewMemory {
  let changed = false;
  const parked: Partial<Record<ViewKey, ViewState>> = {};
  for (const [view, state] of Object.entries(mem.parked) as [ViewKey, ViewState][]) {
    if (state.itemId === undefined || exists(state.itemId)) {
      parked[view] = state;
      continue;
    }
    changed = true;
    const rest = viewStateFor(view, { columnsEdit: state.columnsEdit });
    if (!isEmpty(rest)) parked[view] = rest;
  }
  return changed ? { ...mem, parked } : mem;
}

// ── Drafts of the details (Z8) ──

/** The editable fields of a details draft, as typed (Inspector: title, short note, start and end time). */
export interface DraftFields {
  title: string;
  note: string;
  start: string;
  end: string;
}

/**
 * What the user changed in a draft against its base – the item's fields as the draft last took them over – not against the item
 * as it is now. Two details of the same item can exist (a hidden view keeps its panel open); natively the hidden one is frozen
 * and its draft does not follow a change made in the visible one. Compared with the item, that stale draft would write the old
 * title back on leaving; compared with its base, it changed nothing. Start and end belong together (one time edit): a change of
 * either returns both.
 */
export function draftChanges(base: DraftFields, draft: DraftFields): Partial<DraftFields> {
  const out: Partial<DraftFields> = {};
  if (draft.title !== base.title) out.title = draft.title;
  if (draft.note !== base.note) out.note = draft.note;
  if (draft.start !== base.start || draft.end !== base.end) {
    out.start = draft.start;
    out.end = draft.end;
  }
  return out;
}

/** A title as it is saved (white space collapsed, as core/layout/titleDraft normalizeTitle) – two drafts the same save are equal. */
const titleText = (t: string) => t.replace(/\s+/g, ' ').trim();

/**
 * r14-gf14 (Auftrag runde14-1.0.1 Paket GF14 requirement 2, Systemanalyse Z-4): the draft after its item changed in the store –
 * a sync, an undo, the details of the other view. A field the user changed keeps what was typed, never overwritten silently; only
 * an untouched field follows the stock. Untouched: as the draft took it over (its base), or already what the store holds now (the
 * draft's own save came back; the title compared as it is saved, the note trimmed as setItemNote stores it). Start and end are one
 * edit (draftChanges): a change of either keeps both. The clock time came back when each of its two fields is untouched or what
 * the store holds now – R14-GF14-B1: saving only „Von“ lets the app set the end itself (Von past Bis keeps the duration, Von on a
 * day without a clock time takes the item's duration), and that own save is no change from elsewhere. `base` is the stock now –
 * what the kept fields change against it is what leaving the details saves (commitOnLeave); `kept` names the kept fields.
 */
export function followDrafts(base: DraftFields, draft: DraftFields, next: DraftFields): { draft: DraftFields; base: DraftFields; kept: (keyof DraftFields)[] } {
  const kept: (keyof DraftFields)[] = [];
  const title = titleText(draft.title) !== titleText(base.title) && titleText(draft.title) !== titleText(next.title);
  const note = draft.note.trim() !== base.note.trim() && draft.note.trim() !== next.note.trim();
  const timeBack = (draft.start === base.start || draft.start === next.start) && (draft.end === base.end || draft.end === next.end);
  const time = (draft.start !== base.start || draft.end !== base.end) && !timeBack;
  if (title) kept.push('title');
  if (note) kept.push('note');
  if (time) kept.push('start', 'end');
  return {
    draft: { title: title ? draft.title : next.title, note: note ? draft.note : next.note, start: time ? draft.start : next.start, end: time ? draft.end : next.end },
    base: next,
    kept,
  };
}
