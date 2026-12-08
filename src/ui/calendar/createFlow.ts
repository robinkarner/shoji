// Creating in the calendar (r13-kd4, Auftrag runde13-los-m Paket KD4; Durchsicht KV-01, KV-02, KV-15, KV-19; Robin N098 „auch das
// hinzufügen erstellen direkt im kalender ist kompletter müll noch. titel muss auch dort wachsen.“, N022 „ein klick muss reichen
// um neues zu erstellen“, N111 „Vorschau, dann anlegen“). Every way in ends in the state after a click (KD-E6 A, KD3): the new
// item stands at its place in the colour of its column, selected, its title open and marked (typing replaces it, the sheet grows)
// and the detail card below shows kind, when, column · compartment and category – what it starts as comes from one pure rule
// (core/domain/calendarCreate createDefaults). Below 768 px the details page opens with the title marked, as on the board.
// - Free area (Body, AllDay), r14-al2 (Auftrag runde14-1.0.2-teil-d Paket AL2, E40 (1) and (4), E51; Robin N283 „Immer wenn ich es
//   ausgewählt habe, habe ich eben Aufgaben und Termin angezeigt. Und ein weiterer Klick macht dann das, was es ist“, N214 „dieses
//   Feld, das muss viel deutlicher sein“): with the mouse and at the touch alike the first press chooses the place – a clear ghost
//   (r14-ak, E62: a ring in the day and one bar at it) with the place in words, „Aufgabe“, „Termin“ (the one that fits the place
//   first) and the column's chip (CreateSpotPreview.tsx, the layout core/layout/createSpot); a press on „Aufgabe“ or „Termin“
//   creates that kind in the chip's column, a press anywhere else, Esc, a scroll, another window size, page, view or grid only
//   discards it (D6: 0 items). The chip opens the columns as a menu of one level (E23);
//   the choice holds for the ghost at once and is remembered (calendarMemory.lastColumnId). A hold-and-drag span creates at once
//   as before (a deliberate gesture), in the remembered column. Überholt durch E51 (E40 (4)): „with the mouse a click creates
//   (V091)“ and the touch preview „+ Termin 14:00“ / „+ Aufgabe · Nachmittag“ in the column's colour, the kind silently by the
//   place (KD4-E3, KV-19).
// - Column (E51, N214-16 „Aber es ergibt keinen Sinn, die Ablage damit zu verknüpfen“, SA-K5): the column chosen last where one
//   sees it – the ghost's chip, the sheet „Neu“, a calendar item's card or details (rememberCreateColumn) –, else the first visible
//   one; the tray's filter no longer counts. A new item in the tray that its filter would hide shows it all (revealInTray).
// - D6 stays: a click beside a running title or a selection ends that and creates nothing; Enter, Esc and a click away end the
//   new item's title, the item stays (V244); Strg+Z or the toast take the creation back in one step (createItem's entry).
// - „+ Aufgabe“ (the head with the mouse, a tray group): in the tray of the shown week; a closed or folded tray opens on the
//   tray toggle's own way first (toggleTray: no second mechanism, no new row above the grid, L-34). „+ Termin“ (the head,
//   Umschalt+N): on the chosen item's day, else today, else the page's first day, from the next full hour (plusEventSpan). N: in
//   „Ganztägig“ of that day, as before. r14-al2 (E48, E51 „ein Anlege-Weg je Bedienung“, SA-K4): at the touch and below 768 px
//   the one „+“ in the corner opens the sheet „Neu“ (column and kind) – the same day: a task in „Ganztägig“ as N, an appointment as
//   Umschalt+N (newSheet).
// The calendar hands its live state through `ctx` (a ref filled every render): the callbacks read it when they run, so they keep
// their identity and the drag controller, the day columns and the key subscription are not rebuilt.

import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Platform } from 'react-native';
import { create } from 'zustand';

import { createColumnId, createDay, createDefaults, type CreateFields, createKindAt, createPlaceText, type CreateSpot, plusEventSpan } from '@/core/domain/calendarCreate';
import type { KindChoice } from '@/core/domain/itemKind';
import { isoWeekOf, nowMinutesLocal } from '@/core/domain/isoWeek';
import type { NewItemSpot } from '@/core/domain/moveRules';
import type { Id, IsoDate, IsoWeek, Item } from '@/core/domain/types';
import type { SpotSpan } from '@/core/layout/createSpot';
import { newId } from '@/platform/ids';
import { registerTransientLayer } from '@/ui/app/transientLayers';
import { useViewMemory } from '@/ui/app/viewMemory';
import { consumeDismissTap, detailsAsRoute } from '@/ui/board/cardTap';
import type { NewSheetSource } from '@/ui/common/CreateFab';
import { InvalidItemError, useAppStore } from '@/ui/state/appStore';
import { subscribeCreateCommand } from '@/ui/state/createCommand';
import { useTitleEdit } from '@/ui/state/itemUi';
import { onColumnPicked } from '@/ui/state/pickedColumn';

import { closeDetailCard, closeRoutineCard, useRoutineCard } from './detailCardState';
import type { CalendarCreateIntent } from './useCalendarDrag';

type ViewMode = 'week' | '3day' | 'day';

/**
 * The calendar's state across view switches (board ↔ calendar): date, view, filter – until a reload or a new day. r13-kd4 (KD4-E2):
 * `lastColumnId`, the column chosen last where one sees it – r14-al2 (E51): the ghost's chip, the sheet „Neu“, a calendar item's
 * card (CardChips PlaceChip) or its details (pickedColumn) – where the next new item goes. r14-ka1 (E14): `chosen` – the view (Tag,
 * 3 Tage, Woche) a person chose in this session; it holds over view switches, turning the device and the phone's limit. Without it
 * the calendar starts by the day width (calendarStartView) and follows the format when it turns. Überholt durch E14: `mode` und
 * `modeFor` (die Ansicht je Breakpoint gemerkt, beim Wechsel Handy Tag, sonst Woche).
 */
export const calendarMemory: { today?: IsoDate; anchor?: IsoDate; chosen?: ViewMode; filter?: Id | 'all'; lastColumnId?: Id } = {};

/** KD4-E2, E51: a column chosen where one sees it (the ghost's chip, the sheet „Neu“, a calendar item's card or details). */
export function rememberCreateColumn(id: Id): void {
  calendarMemory.lastColumnId = id;
}

// r14-al2 (requirement 2, SA-K5): a column chosen in the details (or the sheet „Verschieben nach“) while the calendar is the shown
// view counts as well – the details know nothing of the calendar, they announce the choice (ui/state/pickedColumn)
onColumnPicked((id) => {
  if (useViewMemory.getState().shown === 'calendar') rememberCreateColumn(id);
});

// ── the chosen place (E51; before: the touch preview, KV-19) ──

interface CreateSpotState {
  /** The place a press chose, undefined: none. */
  spot?: NewItemSpot;
  /** In a range and in „Ganztägig“: the press's height in the day body or the cell (the ring stands there). */
  y?: number;
  /** In a range: what of the day body was in sight at the press (the ring stands in it, R14-AK-B2). */
  seen?: SpotSpan;
  /** The place in words („Nachmittag“, „14:00“, „Ganztägig“; createPlaceText). */
  place: string;
  /** The kind that fits the place (createKindAt; the bar shows both in a fixed order, CREATE_KINDS – tests find it by its mark). */
  fit: KindChoice;
  /** The chip's column: where a press on a kind creates. */
  columnId?: Id;
  /** The columns the chip's menu offers (the calendar's shown ones, in order). */
  columnIds: readonly Id[];
  /** The chip's menu is open (a press in it is no press beside the ghost). */
  menu: boolean;
}

const NO_IDS: readonly Id[] = [];
const NO_SPOT: Omit<CreateSpotState, 'fit'> = { spot: undefined, y: undefined, seen: undefined, place: '', columnId: undefined, columnIds: NO_IDS, menu: false };

/** The one chosen place (the day whose date it names draws it; a change renders only that small component, never a day). */
export const useCreateSpot = create<CreateSpotState>(() => ({ ...NO_SPOT, fit: 'task' }));

/** A web press that discarded the ghost: the free area's click of that same press chooses nothing (D6). */
let pressDismissed = false;
/** Creates at the ghost's place (the calendar's createAt). */
let confirmSpot: ((spot: NewItemSpot, kind: KindChoice, columnId: Id | undefined) => void) | null = null;

export function dismissCreateSpot(): void {
  if (useCreateSpot.getState().spot) useCreateSpot.setState(NO_SPOT);
}

/**
 * r14-gf6 (Auftrag runde14-1.0.1 GF6 requirement 5, Robin's picture 5: „+ Aufgabe · Nachmittagsschicht“ stood on while an item was
 * dragged to Friday): an item is lifted – the ghost goes and no press chooses a place (or creates anything) until it has landed.
 * The lift already discarded it (picture 5 shows the ghost, so it ran): what stood there came after it, through the only way in, a
 * press on the free area during the drag. Set by the calendar's lift and its release (onGestureStart, onRelease – every end of a
 * drag passes the controller's finish).
 */
let liftRuns = false;
export function holdCreateSpot(lifted: boolean): void {
  liftRuns = lifted;
  if (lifted) dismissCreateSpot();
}

/** The user scrolls the calendar (natively the only way to see it, the web discards at the press): the card and the ghost go. */
export function closeCardAndSpot(): void {
  closeDetailCard();
  dismissCreateSpot();
}

/** A press on „Aufgabe“ or „Termin“ of the ghost: it creates that kind at its place in the chip's column. */
export function confirmCreateSpot(kind: KindChoice): void {
  const { spot, columnId } = useCreateSpot.getState();
  dismissCreateSpot();
  if (spot) confirmSpot?.(spot, kind, columnId);
}

/** The chip's choice (E51): it holds for the ghost at once and is remembered – one sees it. */
export function chooseSpotColumn(id: Id): void {
  rememberCreateColumn(id);
  if (useCreateSpot.getState().spot) useCreateSpot.setState({ columnId: id });
}

/** The chip's menu opens or closes (while open, a press in the menu keeps the ghost). */
export function setSpotMenu(open: boolean): void {
  if (useCreateSpot.getState().menu !== open) useCreateSpot.setState({ menu: open });
}

/** Web marks of the place (a press on them keeps it; tests find them): the bar with the kinds and the column, the ring in the day. */
export const CREATE_SPOT_MARK = 'createspot';
export const CREATE_RING_MARK = 'createring';

// web: every press outside ring and bar discards the place – also on a block (the ring's edge over one lets the press through), a
// chip, the head or a scroll's first touch; not while its column menu is open (the menu's rows lie outside it, the menu's scrim
// closes only the menu)
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  document.addEventListener(
    'pointerdown',
    (e) => {
      const { spot, menu } = useCreateSpot.getState();
      const inside = menu || !!(e.target as Element | null)?.closest?.(`[data-${CREATE_SPOT_MARK}], [data-${CREATE_RING_MARK}]`);
      pressDismissed = !!spot && !inside;
      if (pressDismissed) dismissCreateSpot();
    },
    true,
  );
}
// a selection (a tap on an item, a key) discards it too
useAppStore.subscribe((s, prev) => {
  if (s.selectedItemId !== prev.selectedItemId && s.selectedItemId) dismissCreateSpot();
});

// ── the calendar's ways in ──

/** What the calendar hands over, read when a callback runs (filled every render). */
export interface CalendarCreateContext {
  /** The columns the calendar shows (tray columns, hidden ones while shown), in order, and the first visible one. */
  columnIds: readonly Id[];
  firstId?: Id;
  /** The tray is open as bar or row. */
  trayShown: boolean;
  /** Open the tray on the toggle's own way (only called while it is closed or folded). */
  openTray: () => void;
  /** A new item in the tray goes into `columnId`: a filter on another column shows all (the new item never lost to sight). */
  revealInTray: (columnId: Id) => void;
  /** The shown days and the tray's week. */
  days: readonly IsoDate[];
  trayWeek: IsoWeek;
  today: IsoDate;
  /** The device works by touch. */
  touch: boolean;
}

/** The column a new item would go into now (the chip's first choice, the sheet's, a drawn span's colour). */
export function createColumnNow(c: Pick<CalendarCreateContext, 'columnIds' | 'firstId'> | null): Id | undefined {
  return c ? createColumnId({ lastColumnId: calendarMemory.lastColumnId, columnIds: c.columnIds, firstId: c.firstId }) : undefined;
}

/** The new item's fields at `spot` (createDefaults with the calendar's state); undefined without a column. */
export function defaultsAt(c: CalendarCreateContext | null, spot: CreateSpot, fixedColumnId?: Id, kind?: KindChoice): CreateFields | undefined {
  if (!c) return undefined;
  const s = useAppStore.getState();
  return createDefaults({
    spot,
    columns: s.columns,
    lastColumnId: calendarMemory.lastColumnId,
    columnIds: c.columnIds,
    firstId: c.firstId,
    fixedColumnId,
    kind,
    snapMinutes: s.settings.snapMinutes,
    defaultDurationMin: s.settings.defaultDurationMin,
  });
}

export interface CalendarCreate {
  /**
   * Click or tap on the free area (Body, AllDay); `y` = height in the day body or the all-day cell (the ring of a range, of
   * „Ganztägig“), `seen` = what of the day body is in sight.
   */
  onCreate: (spot: NewItemSpot, y?: number, seen?: SpotSpan) => void;
  /** The end of a create gesture (a span, or a short pull that counts as a click). */
  onCreateDrag: (intent: CalendarCreateIntent) => void;
  /** „+ Aufgabe“ (the head with the mouse, a tray group with its column) and „+ Termin“ (the head). */
  createTask: (columnId?: Id) => void;
  createEvent: () => void;
  /** r14-al2 (E48, E51): the one „+“'s sheet „Neu“ (the touch and below 768 px). */
  newSheet: NewSheetSource;
}

const NO_TOAST_COLUMN = 'Keine sichtbare Spalte – zuerst eine Spalte einblenden';

/**
 * The calendar's ways to create (see the head). `onSelect` selects in the calendar (card, panel or the details route); the
 * caller fills `ctx.current` in every render (a ref of its own: the callbacks read it when they run).
 */
export function useCalendarCreate(onSelect: (id?: Id) => void, ctx: RefObject<CalendarCreateContext | null>): CalendarCreate {
  const selectRef = useRef(onSelect);
  useLayoutEffect(() => {
    selectRef.current = onSelect;
  });

  const createAt = useCallback(
    async (spot: CreateSpot, fixedColumnId?: Id, kind?: KindChoice): Promise<Item | undefined> => {
      dismissCreateSpot();
      const s = useAppStore.getState();
      const fields = defaultsAt(ctx.current, spot, fixedColumnId, kind);
      if (!fields) {
        s.showToast(NO_TOAST_COLUMN);
        return undefined;
      }
      if (spot.kind === 'tray') ctx.current?.revealInTray(fields.columnId);
      // the id first: the item mounts with its title open and marked (no frame without), as on the board (addFreshItem)
      const id = newId();
      const edit = useTitleEdit.getState();
      const route = detailsAsRoute();
      if (route) edit.markFresh(id);
      else edit.start(id, true);
      const pending = s.createItem({ id, ...fields });
      // createItem puts the item into memory at once (unless writes are queued): selecting in the same task mounts the card in the
      // commit of the item and its open title – the title field takes the focus after the card (the KD3 click's order)
      let selected = false;
      if (useAppStore.getState().items[id]) {
        selectRef.current(id);
        selected = true;
      }
      try {
        const item = await pending;
        if (!selected) selectRef.current(id);
        return item;
      } catch (e) {
        const t = useTitleEdit.getState();
        if (t.editingId === id) t.stop();
        else t.endPanelEdit(id);
        // invalid (I1–I8): the store has shown the reason as a toast
        if (e instanceof InvalidItemError) return undefined;
        throw e;
      }
    },
    [ctx],
  );

  useEffect(() => {
    confirmSpot = (spot, kind, columnId) => {
      // E51: the column one saw in the chip is the one chosen
      if (columnId) rememberCreateColumn(columnId);
      void createAt(spot, columnId, kind);
    };
    return () => {
      confirmSpot = null;
    };
  }, [createAt]);
  // r14-gf6: a calendar that goes away during a drag leaves no hold behind
  useEffect(() => () => holdCreateSpot(false), []);

  // the click's rules – a tap and a hold released without a pull alike. Sammelrunde Los 1.0.1 (R14-GF5-B5; Leitung 2026-11-18 after
  // N215-3 „nichts Ungewolltes nach Halten und Loslassen“ and N222, as the week board): a hold at the touch released without a pull
  // chooses the place as a tap does and creates nothing; a pull after the hold draws its span and creates as before (onCreateDrag
  // `span`). r14-al2 (E51, E40 (4)): the mouse's click chooses the place as well – it no longer creates at once
  const pressAt = useCallback(
    (spot: NewItemSpot, y?: number, seen?: SpotSpan) => {
      // r14-gf6: a press while an item is lifted chooses nothing and creates nothing (holdCreateSpot)
      if (liftRuns) return;
      // r13-kd3: a click selects an item AND opens its title – a click beside ends both, nothing is chosen (D6)
      const ended = consumeDismissTap();
      // the press that discarded the ghost (web), or a tap beside an open ghost (native): it only discards (0 items)
      if (pressDismissed) {
        pressDismissed = false;
        return;
      }
      if (useCreateSpot.getState().spot) return dismissCreateSpot();
      if (useAppStore.getState().selectedItemId) return selectRef.current(undefined);
      if (ended) return;
      // r13-w5: an open routine day's card closes like the selection
      if (useRoutineCard.getState().id !== undefined) return closeRoutineCard();
      const c = ctx.current;
      const columnId = createColumnNow(c);
      const s = useAppStore.getState();
      if (!columnId) return s.showToast(NO_TOAST_COLUMN);
      const name = spot.kind === 'range' ? s.timeRanges.find((r) => r.id === spot.timeRangeId)?.name : undefined;
      useCreateSpot.setState({
        spot,
        y,
        seen,
        columnId,
        columnIds: c?.columnIds ?? NO_IDS,
        menu: false,
        fit: createKindAt(spot),
        place: createPlaceText(spot, s.settings.snapMinutes, s.settings.defaultDurationMin, name),
      });
    },
    [ctx],
  );
  const onCreate = useCallback((spot: NewItemSpot, y?: number, seen?: SpotSpan) => pressAt(spot, y, seen), [pressAt]);

  // KAL-06: shorter than a raster step the pull counts as a click (the rules above: the ghost); a drawn span always creates – a
  // running title edit ends (its field saves), a selection goes; its column the remembered one (E51 requirement 4)
  const onCreateDrag = useCallback(
    (intent: CalendarCreateIntent) => {
      const date = ctx.current?.days[intent.day];
      if (!date) return;
      if (intent.kind === 'time') return pressAt({ kind: 'time', date, minute: intent.minute });
      if (intent.kind === 'range') return pressAt({ kind: 'range', date, timeRangeId: intent.timeRangeId });
      consumeDismissTap();
      dismissCreateSpot();
      if (useAppStore.getState().selectedItemId) selectRef.current(undefined);
      closeRoutineCard();
      void createAt({ kind: 'span', date, startMin: intent.startMin, endMin: intent.endMin });
    },
    [pressAt, createAt, ctx],
  );

  // the day of „+ Termin“ and N: the chosen item's day, else today when shown, else the page's first
  const dayFor = useCallback(
    (anchorId?: Id): IsoDate | undefined => {
      const c = ctx.current;
      if (!c) return undefined;
      const s = useAppStore.getState();
      const chosen = anchorId ?? s.selectedItemId;
      return createDay(chosen ? s.items[chosen]?.date : undefined, c.days, c.today);
    },
    [ctx],
  );

  const createTask = useCallback(
    (columnId?: Id) => {
      const c = ctx.current;
      if (!c) return;
      // a running title edit is saved and the press acts (as the board's buttons, r12s/p10)
      consumeDismissTap(true);
      if (!c.trayShown) c.openTray();
      void createAt({ kind: 'tray', week: c.trayWeek }, columnId);
    },
    [createAt, ctx],
  );

  const createEventAt = useCallback(
    (anchorId?: Id, columnId?: Id) => {
      const date = dayFor(anchorId);
      if (!date) return;
      const s = useAppStore.getState();
      const { startMin, endMin } = plusEventSpan(nowMinutesLocal(new Date()), s.settings.defaultDurationMin);
      void createAt({ kind: 'span', date, startMin, endMin }, columnId);
    },
    [createAt, dayFor],
  );
  const createEvent = useCallback(() => {
    consumeDismissTap(true);
    createEventAt();
  }, [createEventAt]);

  // The keys (r12c/p18 Anf. 3b; r13-kd4 requirement 5): N a task in „Ganztägig“ of the chosen item's day, else today, else the
  // page's first day; Umschalt+N an appointment as „+ Termin“ – each in the state after a click (selected, card, title marked)
  useEffect(
    () =>
      subscribeCreateCommand('calendar', (anchorId, kind: KindChoice = 'task') => {
        if (kind === 'event') return createEventAt(anchorId);
        const date = dayFor(anchorId);
        if (date) void createAt({ kind: 'allDay', date });
      }),
    [createAt, createEventAt, dayFor],
  );

  // r14-al2 (E48, E51): the one „+“ – its sheet offers the remembered column (else the first visible) in the week of the day N
  // would take; „Aufgabe“ creates as N (in „Ganztägig“ of that day), „Termin“ as Umschalt+N, both in the sheet's column
  const newSheet = useMemo<NewSheetSource>(
    () => ({
      open: () => {
        const c = ctx.current;
        if (!c) return undefined;
        // a running title edit is saved and the press acts (as the pair did)
        consumeDismissTap(true);
        dismissCreateSpot();
        const date = dayFor();
        return { week: date ? isoWeekOf(date) : c.trayWeek, columnId: createColumnNow(c) };
      },
      create: (kind, columnId) => {
        rememberCreateColumn(columnId);
        if (kind === 'event') return createEventAt(undefined, columnId);
        const date = dayFor();
        if (date) void createAt({ kind: 'allDay', date }, columnId, 'task');
      },
    }),
    [createAt, createEventAt, dayFor, ctx],
  );

  // the ghost closes on a view switch (Esc, another window size and the scroll: the bar, CreateSpotPreview – the calendar never renders
  // for it; paging, a swipe's or pinch's begin, another view or grid: Calendar)
  useEffect(() => registerTransientLayer(dismissCreateSpot), []);

  return { onCreate, onCreateDrag, createTask, createEvent, newSheet };
}
