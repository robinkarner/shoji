// The board's way to any week (Paket r14-hw, Auftrag runde14-1.0.2-teil-d E43; Systemanalyse N2 „Den Wähler des Kalenders auch
// im Board anbieten, an der Ecke „WOCHE“ bzw. am Wochentitel des Handys“; Robin N215-7 „Das ist ja logisch oben im Menü“): the
// calendar's window „Springen zu“ (r14-kw: JumpPicker, one part for both – the weeks' quick choices, the shown week in words and as
// its band, busy days dotted; from 768 px docked under its trigger, on the phone a sheet) for the phone's week title and
// the board's corner „WOCHE“. A pick leads to its week (core/domain/calendarJump pickedWeek: a day to its week).
// Pattern CalendarTitle: the open window is the trigger's own state (useWeekJump) – opening, paging the month and the keys inside it
// render neither the board nor the phone's pager; the busy days are read once per month while it is open, only of the columns the
// board shows. Keys (G27-E1, as the calendar's title): Enter and Space press the trigger, ↓ and a typed character open the window
// (the character in its field); Esc closes it and the focus goes back to the trigger (DatePickerLayer).

import { type ReactNode, type RefObject, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, type View } from 'react-native';

import { pickedWeek } from '@/core/domain/calendarJump';
import type { PickValue } from '@/core/domain/datePick';
import type { IsoDate, IsoWeek } from '@/core/domain/types';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { haptics } from '@/platform/haptics';
import { anchorOf } from '@/ui/board/popupFocus';
import { typedCharacter } from '@/ui/common/DateButton';
import { JumpPicker } from '@/ui/common/JumpPicker';
import { busyDays } from '@/ui/state/itemPicks';
import { selectVisibleColumns, useAppStore } from '@/ui/state/appStore';

/** What the trigger does: its accessible name starts with it, the tooltip and the window's name say it. */
export const WEEK_PICK_ACTION = 'Woche wählen';

/** R14-HW-B5: the most frames the picked week waits for the focus to be back at the trigger (it comes in the first or second). */
const HAND_OVER_FRAMES = 6;

/** Web: the trigger opens a dialog (the date picker) for assistive technology. */
export const HAS_POPUP_DIALOG = (Platform.OS === 'web' ? { 'aria-haspopup': 'dialog' } : {}) as object;

interface Open {
  rect: AnchorRect;
  el: HTMLElement | null;
  /** Opened by the trigger itself, not under another control. */
  here: boolean;
  seed?: string;
  /** The week the board shows when it opened: the window's band. */
  week: IsoWeek;
  /** Today when it opened (the quick choices, the grid's today). */
  today: IsoDate;
}

/** Where the window docks and whom the focus goes back to, when another control opens it (the board's menu „Ansicht“). */
export interface WeekJumpAt {
  rect: AnchorRect;
  el: HTMLElement | null;
}

/**
 * Nachbesserung r14-hw (R14-HW-B2; Robin N222 „Funktionen überall gleich“): the board's menu „Ansicht“ › „Woche wählen …“ opens the
 * corner's window from 768 px – also while „Aktuelle KW“ stands in the place of „WOCHE“ (after every jump). The corner's button
 * listens while it is mounted (one board from 768 px at a time); the window docks under the menu's button and gives the focus
 * back to it.
 */
let boardWeekPick: ((at: WeekJumpAt | undefined) => void) | null = null;

/** The board's corner listens (returns the end of listening). */
export function listenBoardWeekPick(fn: (at: WeekJumpAt | undefined) => void): () => void {
  boardWeekPick = fn;
  return () => {
    if (boardWeekPick === fn) boardWeekPick = null;
  };
}

/** Opens the board's week picker (from 768 px); false: no board listens. */
export function requestBoardWeekPick(at?: WeekJumpAt): boolean {
  if (!boardWeekPick) return false;
  boardWeekPick(at);
  return true;
}

export interface WeekJump {
  /** Opens the window under `ref`'s view (or as a sheet), with a typed character in its field; `at`: under another control. */
  show: (seed?: string, at?: WeekJumpAt) => void;
  /**
   * The window is open and this trigger opened it (Sammelrunde Los 1.0.2-D, R14-HW-B6): its face and aria-expanded follow it. Opened
   * under another control (`at`), it is not this trigger's window.
   */
  openHere: boolean;
  /** Web: ↓ and a typed character open the window (G27-E1); pass as the trigger's onKeyDown. */
  keys: object;
  /** The window while it is open – render it beside the trigger. */
  layer: ReactNode;
}

/**
 * The window of a trigger `ref`: `weekNow` – the week the board shows (read when it opens), `onPick` – the picked week (after the
 * window closed, with a tick). `touch`: the day takes the first focus instead of the field (no on-screen keyboard over the month).
 */
export function useWeekJump(ref: RefObject<View | null>, weekNow: () => IsoWeek, onPick: (week: IsoWeek) => void, touch: boolean): WeekJump {
  const [open, setOpen] = useState<Open | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const latest = useRef(onPick);
  const openRef = useRef<Open | null>(null);
  useLayoutEffect(() => {
    latest.current = onPick;
    openRef.current = open;
  });
  const pick = useCallback((v: PickValue) => {
    const back = openRef.current?.el ?? null;
    setOpen(null);
    const week = pickedWeek(v);
    if (week === undefined) return;
    haptics.tick();
    // Nachbesserung r14-hw (R14-HW-B5): web – the week is handed over once the focus went back to the trigger (the window's
    // returnFocus, a frame after it closed): that focus() without preventScroll ended the board's smooth scroll in its first frame
    // (probe: „In 2 Wochen“ stood still, KW 6 2027 stopped one screen early; with preventScroll it glided to the end). At most a few
    // frames; natively at once (no DOM focus).
    if (Platform.OS !== 'web' || typeof requestAnimationFrame !== 'function') {
      latest.current(week);
      return;
    }
    const handOver = (frames: number) => {
      const done = !back || !back.isConnected || document.activeElement === back || frames >= HAND_OVER_FRAMES;
      if (done) latest.current(week);
      else requestAnimationFrame(() => handOver(frames + 1));
    };
    requestAnimationFrame(() => handOver(0));
  }, []);
  const show = useCallback(
    (seed?: string, at?: WeekJumpAt) => {
      const week = weekNow();
      const today = useAppStore.getState().today;
      if (at) setOpen({ rect: at.rect, el: at.el, here: false, seed, week, today });
      else anchorOf(ref.current, (rect, el) => setOpen({ rect, el, here: true, seed, week, today }));
    },
    [ref, weekNow],
  );
  const onKeyDown = (e: { key?: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; preventDefault: () => void }) => {
    if (open) return;
    const ch = typedCharacter(e);
    if (e.key !== 'ArrowDown' && ch === undefined) return;
    e.preventDefault();
    show(ch);
  };
  // read once per opening (and per month inside it), not subscribed: the board's shown columns dot a day
  const marks = useMemo(() => (open ? busyDays(undefined, new Set(selectVisibleColumns(useAppStore.getState()).map((c) => c.id))) : undefined), [open]);
  const layer = open ? (
    <JumpPicker anchor={open.rect} label={WEEK_PICK_ACTION} mode="week" today={open.today} week={open.week} marks={marks} touch={touch} seed={open.seed} returnTo={open.el} onPick={pick} onClose={close} />
  ) : null;
  return { show, openHere: open !== null && open.here, keys: Platform.OS === 'web' ? { onKeyDown } : {}, layer };
}
