// Paging the calendar with the sideways wheel (web; r14-kr1, E55; docs/runde13/n195/SPEZ-N195.md §9.4): a sideways swipe on the
// trackpad, a tilted wheel or Umschalt + wheel over the date bar, the all-day row and the day body is one step, the same way as ‹ ›
// (their spring). The rules – how far, one step per swipe – are pure: src/core/layout/calendarWheel.ts.
// - The listener hangs on the grid and is not passive: a sideways event is used up, so the browser does not go back in its history
//   (where it no longer lets an event be used up, NO_HISTORY_SWIPE on the scroll areas holds it).
// - Untouched, as before: the wheel up and down (the body scrolls), Strg + wheel (useHourZoom), the wheel over the tray (it lies
//   beside the grid, not in it) and over every menu and card above the calendar.
// - Nothing pages while an item is dragged, created, resized or the page is dragged, nor under an open menu. A title open in the
//   grid is left first (it saves, like a press on ‹ ›) – its field must not be out of view with the focus in it.
// - No React render per event: the state is a ref, only a step calls `onStep`.
// Native counterpart: useWeekWheel.ts (nothing).

import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import type { View } from 'react-native';
import type { StoreApi } from 'zustand';

import { CALENDAR_WHEEL_REST, calendarWheelStep, sidewaysWheelWay } from '@/core/layout/calendarWheel';
import { wheelDeltaPx } from '@/core/layout/hourZoom';
import { blockingLayerOpen } from '@/ui/common/useKeyboardShortcuts';
import { isDragBusy, useDragShared } from '@/ui/drag/DragContext';

import type { CalendarGestureUi } from './useCalendarDrag';

export interface WeekWheelOptions {
  /** The calendar's grid: date bar, all-day row and day body (never the tray). */
  targetRef: RefObject<View | null>;
  /** The calendar's running gestures (creating, an edge, the page under the mouse): meanwhile the wheel pages nothing. */
  gestures: StoreApi<CalendarGestureUi>;
  /** One step back or forward – the way of ‹ ›. */
  onStep: (dir: -1 | 1) => void;
}

/** The text field inside `el` that is being written in, else null. */
function writingIn(el: HTMLElement): HTMLElement | null {
  const a = document.activeElement as HTMLElement | null;
  return a && el.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable) ? a : null;
}

export function useWeekWheel({ targetRef, gestures, onStep }: WeekWheelOptions): void {
  const { phase } = useDragShared();
  const onStepRef = useRef(onStep);
  useLayoutEffect(() => {
    onStepRef.current = onStep;
  });
  useEffect(() => {
    const el = targetRef.current as unknown as HTMLElement | null;
    if (!el || typeof el.addEventListener !== 'function') return;
    let run = CALENDAR_WHEEL_REST;
    let later: ReturnType<typeof setTimeout> | undefined;
    const step = (dir: -1 | 1) => {
      const field = writingIn(el);
      if (!field) return onStepRef.current(dir);
      // the title saves on leaving; one that keeps the focus (just opened, or its question stands) keeps the page too – it answers
      // within the same task's timers, so the step asks after them
      field.blur();
      clearTimeout(later);
      later = setTimeout(() => {
        if (!writingIn(el)) onStepRef.current(dir);
      }, 0);
    };
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return; // the hours' zoom (useHourZoom), else the browser's
      const way = sidewaysWheelWay(wheelDeltaPx(e.deltaX, e.deltaMode, el.clientWidth), wheelDeltaPx(e.deltaY, e.deltaMode, el.clientHeight), e.shiftKey);
      if (way !== 0 && e.cancelable) e.preventDefault();
      // the event's own time, not now: a busy page hands a swipe's events over late and in one go
      const next = calendarWheelStep(run, way, e.timeStamp);
      run = next.run;
      if (next.dir === 0) return;
      const g = gestures.getState();
      if (isDragBusy(phase.value) || g.creating || g.resizing || g.swiping || blockingLayerOpen()) return;
      step(next.dir);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      clearTimeout(later);
    };
  }, [targetRef, gestures, phase]);
}
