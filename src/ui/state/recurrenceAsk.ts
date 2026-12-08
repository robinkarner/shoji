// The one question of a change to a routine (r13-w3, W3 requirement 4; W-E6 „Rückfrage nur wo nötig“, Robin N071 Frage 10): two or
// three ways – „Nur <Tag> · Ab hier · Ganze Routine“ or „Ab hier · Ganze Routine“ – with „Ab hier“ chosen, Esc cancels. What asks
// puts its request here; the window (RecurrenceAskHost at the app's root) shows it and runs the chosen way. No store imports, so
// the app store can hand its own requests over (the key K, the menus' „Als Termin“ on a week item) without a cycle.

import { create } from 'zustand';

import type { AnchorRect } from '@/core/layout/menuPlacement';
import type { EditWay } from '@/core/recurrence/editSeries';
import type { ContextMenuItem } from '@/ui/common/ContextMenu';

export interface RecurrenceAskChoice {
  key: EditWay;
  label: string;
  hint?: string;
}

export interface RecurrenceAskRequest {
  /** „Wiederholung ändern?“, „Uhrzeit ändern?“ … */
  title: string;
  /** One sentence: what stays (notes, documents, checks) and what changes. */
  text: string;
  choices: readonly RecurrenceAskChoice[];
  /** The chosen way at the opening (W-E6: „Ab hier“). */
  initial: EditWay;
  /** Runs the way chosen with „Übernehmen“. */
  run: (way: EditWay) => void;
  /** Esc, „Abbrechen“, a tap beside it (the field that asked goes back to the rule's value). */
  onCancel?: () => void;
  /** Web: the element the focus goes back to. */
  returnTo?: HTMLElement | null;
  /** r13-w5: a question that deletes (a routine day's „Löschen …“): its button's word and tone, under the button that asked, Entf confirms. */
  confirmLabel?: string;
  confirmTone?: 'danger' | 'accent';
  anchor?: { x: number; y: number; width: number; height: number };
  keyConfirms?: boolean;
  webData?: Record<string, string>;
}

interface RecurrenceAskState {
  request?: RecurrenceAskRequest;
  /** Increases with every question (tests count the windows). */
  seq: number;
  ask(request: RecurrenceAskRequest): void;
  close(): void;
}

export const useRecurrenceAsk = create<RecurrenceAskState>((set, get) => ({
  request: undefined,
  seq: 0,
  ask: (request) => set({ request, seq: get().seq + 1 }),
  close: () => set({ request: undefined }),
}));

/**
 * „Wiederholen …“ / „Wiederholung bearbeiten …“ of the item menus (W3 requirement 7): the details open at the section with the
 * template list (`list`) or the editor (`edit`) – once the panel stands open (requirement 8). Per item, cleared once taken.
 * r13-w4: `pause` – the item menu's „Pausieren …“ opens the section with its pause row open. r14-kl: `custom` – the detail card's
 * „Benutzerdefiniert …“ opens the editor of a new recurrence.
 */
export type RepeatRequestMode = 'list' | 'edit' | 'pause' | 'custom';

interface RepeatRequestState {
  itemId?: string;
  mode?: RepeatRequestMode;
  request(itemId: string, mode: RepeatRequestMode): void;
  clear(itemId: string): void;
}

export const useRepeatRequest = create<RepeatRequestState>((set, get) => ({
  itemId: undefined,
  mode: undefined,
  request: (itemId, mode) => set({ itemId, mode }),
  clear: (itemId) => {
    if (get().itemId === itemId) set({ itemId: undefined, mode: undefined });
  },
}));

type KindHandler = (itemId: string, choice: 'task' | 'event') => void;
let kindHandler: KindHandler | undefined;

/** The question for the kind of a week item (recurrenceCommands registers it when the window's host loads). */
export function setRecurringKindHandler(fn: KindHandler | undefined): void {
  kindHandler = fn;
}

export function recurringKindHandler(): KindHandler | undefined {
  return kindHandler;
}

/**
 * r13-w4 (W4 requirements 2 and 3): the small menu of one day of a routine – a long press or right click on a cell of the details'
 * grid, a right click on a point of the card. Its rows: the day's check (where a tap switches it) and „Diesen Tag auslassen“ /
 * „Diese Woche auslassen“ / „Zurücknehmen“. One at the app's root (RoutineDayMenuHost).
 */
export interface RoutineDayMenuRequest {
  seriesId: string;
  /** The day it acts on (where the occurrence lies now). */
  date: string;
  /** r13-w5: the occurrence's original date when it was moved (a point of the card, a routine day of the calendar). */
  pick?: string;
  /** Where it opens: the pointer, or the cell a finger held. */
  point: { x: number; y: number };
  /** r14-mt (E26, E24): a routine day of the calendar held and let go – its block's window rectangle; the menu stands at it. */
  rect?: AnchorRect;
  /** What a tap on the day does (a cell of the grid, a past point): its done ↔ open. */
  toggle?: { kind: 'day' } | { kind: 'item'; itemId: string };
  /** The day is checked (the toggle reads „Wieder offen“). */
  done?: boolean;
  /** Web: the element the focus goes back to. */
  returnTo?: HTMLElement | null;
  /**
   * R13-W5-B6: a routine day of the calendar (right click; `pick` is then the day's key): the head names the day and the routine,
   * and the rows of its card follow the day's own – „Als Termin …“ / „Als Aufgabe …“, „Details“, „Löschen …“ (routineDayMenuRows).
   */
  calendar?: { title: string; rows: readonly ContextMenuItem[] };
}

interface RoutineDayMenuState {
  request?: RoutineDayMenuRequest;
  show(request: RoutineDayMenuRequest): void;
  hide(): void;
}

export const useRoutineDayMenu = create<RoutineDayMenuState>((set) => ({
  request: undefined,
  show: (request) => set({ request }),
  hide: () => set({ request: undefined }),
}));
